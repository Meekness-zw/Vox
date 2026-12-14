"use client";

import type { ConversationController } from "./conversation-controller";
import { fillerOnly, turnDelay, unfinished } from "../voice/turn-taking";
import { apiFetch } from "./client-auth";

/**
 * The drop's ears: the microphone stays open the whole time the drop is,
 * with the browser's echo cancellation on so it doesn't hear its own voice.
 *
 * - Voice detection runs locally on the microphone level, so the drop knows
 *   the instant someone starts talking (no waiting for words).
 * - What they say is transcribed live by ElevenLabs Scribe, which is far
 *   more accurate than the browser's speech recognition. Words Scribe was
 *   unsure of are reported, so the AI can ask instead of guessing.
 */

export type Heard = { text: string; unclear: string[] };

export type EarsEvents = {
  /** Someone started talking (from the microphone level, before any words). */
  voice: () => void;
  /** Words so far in what they're saying. */
  partial: (text: string) => void;
  /** They finished a sentence and paused. */
  heard: (heard: Heard) => void;
  /** Live transcription isn't available: the caller falls back. */
  failed: (reason: string) => void;
};

const RATE = 16_000;
/** Commit clean sentences quickly. Hold unfinished thoughts locally. */
const SILENCE_SECS = 0.6;
/** Sound must last this long to count as someone talking, not a click or cough. */
const VOICE_MS = 80;
/** Words Scribe gave less confidence than this are flagged as unclear. */
const UNSURE_LOGPROB = -1.2;

function toBase64(samples: Int16Array) {
  const bytes = new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength);
  let binary = "";
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(binary);
}

/** Average down to 16 kHz mono 16-bit PCM, which Scribe expects. */
function downsample(input: Float32Array, fromRate: number): Int16Array {
  const ratio = fromRate / RATE;
  const length = Math.floor(input.length / ratio);
  const out = new Int16Array(length);
  for (let i = 0; i < length; i++) {
    const start = Math.floor(i * ratio);
    const end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j];
    const sample = Math.max(-1, Math.min(1, sum / Math.max(1, end - start)));
    out[i] = sample < 0 ? sample * 0x8000 : sample * 0x7fff;
  }
  return out;
}

export class Ears {
  private stream: MediaStream | null = null;
  private ctx: AudioContext | null = null;
  private processor: ScriptProcessorNode | null = null;
  private socket: WebSocket | null = null;
  private pending: Int16Array[] = [];
  private fragment: Heard | null = null;
  private fragmentTimer?: ReturnType<typeof setTimeout>;
  private closed = false;
  private paused = false;
  private connecting = false;
  /** Background noise level, learned while it's quiet. */
  private floor = 0.004;
  private loudSince = 0;
  private talking = false;
  private quietSince = 0;
  /** Connections that dropped straight after opening, to stop retrying a lost cause. */
  private quickDrops = 0;
  /**
   * How loud the AI's own voice is right now (0 to 1). Used to tell the
   * person apart from the AI's voice leaking back into the microphone.
   */
  outputLevel: () => number = () => 0;
  /** How much of the AI's voice reaches the microphone, learned as it talks. */
  private leak = 0.12;
  private readonly connection = new AbortController();
  private firstChunk = true;

  constructor(private on: EarsEvents, private flow?: ConversationController) {}

  get ready() {
    return this.socket?.readyState === WebSocket.OPEN;
  }

  /** Must be called from a tap, so the browser allows the microphone. */
  async start() {
    if (this.closed) return;
    if (!this.stream) {
      this.stream = await navigator.mediaDevices.getUserMedia({
        audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 },
      });
      if (this.closed) {
        this.stream.getTracks().forEach(track => track.stop());
        this.stream = null;
        return;
      }
      this.flow?.mark("mic_ready");
      const ctx = new AudioContext();
      this.ctx = ctx;
      const source = ctx.createMediaStreamSource(this.stream);
      // ScriptProcessor is old but works everywhere, and needs no extra file.
      const processor = ctx.createScriptProcessor(2048, 1, 1);
      processor.onaudioprocess = (event) => this.process(event.inputBuffer.getChannelData(0), ctx.sampleRate);
      source.connect(processor);
      // It has to reach an output to run; a silent gain keeps it inaudible.
      const mute = ctx.createGain();
      mute.gain.value = 0;
      processor.connect(mute);
      mute.connect(ctx.destination);
      this.processor = processor;
    }
    void this.ctx?.resume();
    await this.connect();
  }

  /** Muted: nothing is sent or detected, but the microphone stays ready. */
  setPaused(paused: boolean) {
    this.paused = paused;
    if (paused) {
      clearTimeout(this.fragmentTimer);
      this.fragment = null;
      this.pending = [];
    }
    this.loudSince = 0;
    this.talking = false;
  }

  stop() {
    this.setPaused(true);
    this.closed = true;
    this.connection.abort();
    if (this.socket) {
      this.socket.onclose = this.socket.onmessage = this.socket.onopen = null;
      this.socket.close();
      this.flow?.mark("connection_closed");
    }
    if (this.processor) this.processor.onaudioprocess = null;
    this.socket = null;
    this.processor?.disconnect();
    this.processor = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    if (this.stream) this.flow?.mark("mic_released");
    this.stream = null;
    void this.ctx?.close().catch(() => undefined);
    this.ctx = null;
    this.pending = [];
  }

  private async connect() {
    if (this.closed || this.connecting || this.socket) return;
    this.connecting = true;
    try {
      const response = await apiFetch("/api/assistant/listen", { method: "POST", signal: this.connection.signal });
      if (this.closed) return;
      if (!response.ok) {
        this.on.failed(response.status === 503 ? "unavailable" : "error");
        return;
      }
      const { token } = (await response.json()) as { token: string };
      if (this.closed) return;
      const params = new URLSearchParams({
        model_id: "scribe_v2_realtime",
        token,
        audio_format: "pcm_16000",
        commit_strategy: "vad",
        vad_silence_threshold_secs: String(SILENCE_SECS),
        include_timestamps: "true",
      });
      const socket = new WebSocket(`wss://api.elevenlabs.io/v1/speech-to-text/realtime?${params}`);
      this.socket = socket;
      socket.onopen = () => {
        if (this.closed || this.socket !== socket) return;
        this.firstChunk = true;
        this.flow?.mark("connected", "Scribe");
        const queued = this.pending.splice(0);
        for (const chunk of queued) this.send(chunk);
      };
      const opened = performance.now();
      socket.onmessage = (event) => { if (this.socket === socket) this.message(String(event.data)); };
      socket.onclose = () => {
        if (this.socket !== socket) return;
        this.socket = null;
        if (this.closed) return;
        this.quickDrops = performance.now() - opened < 3_000 ? this.quickDrops + 1 : 0;
        if (this.quickDrops >= 3) { this.closed = true; this.on.failed("error"); return; }
        // Sessions end (time limits, network): the next sound opens a new one.
      };
    } catch {
      if (!this.closed) this.on.failed("error");
    } finally {
      this.connecting = false;
    }
  }

  private waitForMore(ms: number) {
    clearTimeout(this.fragmentTimer);
    this.fragmentTimer = setTimeout(() => {
      if (this.talking && this.fragment) return this.waitForMore(300);
      const heard = this.fragment;
      this.fragment = null;
      if (heard && !this.paused && !this.closed && !fillerOnly(heard.text)) {
        this.on.heard(heard);
      }
    }, ms);
  }

  private message(raw: string) {
    if (this.closed || this.paused) return;
    let event: { message_type?: string; text?: string; error?: string; words?: { text: string; type?: string; logprob?: number }[] | null };
    try { event = JSON.parse(raw); } catch { return; }
    const type = event.message_type ?? "";
    if (type === "partial_transcript") {
      if (event.text?.trim()) {
        if (this.fragment) this.waitForMore(2400);
        this.on.partial([this.fragment?.text, event.text.trim()].filter(Boolean).join(" "));
      }
    } else if (type === "committed_transcript_with_timestamps") {
      const text = event.text?.trim() ?? "";
      if (!text) return;
      const unclear = (event.words ?? [])
        .filter((w) => w.type !== "spacing" && typeof w.logprob === "number" && w.logprob < UNSURE_LOGPROB)
        .map((w) => w.text.trim())
        .filter((w) => w.length > 1);
      const heard = this.fragment ? {
        text: `${this.fragment.text} ${text}`,
        unclear: [...this.fragment.unclear, ...unclear],
      } : { text, unclear };
      clearTimeout(this.fragmentTimer);
      this.fragment = null;
      if (unfinished(text) && heard.text.length < 3500) {
        this.fragment = heard;
        this.waitForMore(Math.max(0, (this.flow?.delay(text) ?? turnDelay(text)) - SILENCE_SECS * 1000));
      } else {
        this.on.heard(heard);
      }
    } else if (type === "auth_error" || type === "quota_exceeded" || type === "unaccepted_terms") {
      this.closed = true;
      this.on.failed(type);
    }
  }

  private send(chunk: Int16Array) {
    this.socket?.send(JSON.stringify({
      message_type: "input_audio_chunk",
      audio_base_64: toBase64(chunk),
      ...(this.firstChunk ? { previous_text: "Harare, Bulawayo, EcoCash, ZiG, ZIMRA, Shona." } : {}),
      commit: false,
      sample_rate: RATE,
    }));
    this.firstChunk = false;
  }

  private process(input: Float32Array, rate: number) {
    if (this.paused || this.closed) return;
    // Voice detection on the level: louder than the room for long enough.
    let sum = 0;
    for (let i = 0; i < input.length; i++) sum += input[i] * input[i];
    const level = Math.sqrt(sum / input.length);
    const now = performance.now();
    // While the AI talks, its voice leaks into the microphone. Learn how much
    // (only while nobody else is talking) and count as speech only sound well
    // above that leak: the person, not the speakers.
    const out = this.outputLevel();
    if (out > 0.01 && !this.talking && !this.loudSince) {
      const ratio = Math.min(4, level / out);
      this.leak += (ratio - this.leak) * 0.05;
    }
    const echo = out > 0.01 ? out * this.leak * 2.2 : 0;
    const loud = level > Math.max(0.008, this.floor * 2.8, echo);
    if (loud) {
      this.quietSince = 0;
      if (!this.loudSince) this.loudSince = now;
      if (!this.talking && now - this.loudSince >= VOICE_MS) {
        this.talking = true;
        this.flow?.mark(this.fragment ? "resumed" : "speech_start");
        if (this.fragment) this.waitForMore(2400);
        this.on.voice();
      }
    } else {
      this.loudSince = 0;
      if (!this.quietSince) this.quietSince = now;
      if (this.talking && now - this.quietSince > 320) { this.talking = false; this.flow?.mark("pause"); }
      if (out <= 0.01) this.floor += (level - this.floor) * 0.02; // learn the room while it's quiet
    }
    const chunk = downsample(input, rate);
    if (this.ready) this.send(chunk);
    else {
      this.pending.push(chunk);
      if (this.pending.length > 40) this.pending.shift(); // keep the last ~5 seconds
      void this.connect();
    }
  }
}
