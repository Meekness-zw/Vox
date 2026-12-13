import { speechSpeed, type ConversationStyle } from "../conversation-style";

/**
 * The orb's live voice. Text is streamed into ElevenLabs over one WebSocket
 * while the AI is still writing, and the audio is played the moment it
 * arrives, so the reply is spoken as one continuous, natural take instead
 * of clips stitched together. Browser only.
 */
export type VoiceSession = { token: string; voiceId: string; model: string; pace?: ConversationStyle["pace"] };

const SAMPLE_RATE = 24_000;

/** Markdown never reaches the voice. */
const clean = (text: string) =>
  text.replace(/\[([^\]]+)\]\([^)]+\)/g, "$1").replace(/[*_#>`|]+/g, "").replace(/^\s*[-•]\s+/gm, "");

export class LiveVoice {
  readonly done: Promise<void>;
  /** True once any audio has played; before that a failure can fall back. */
  started = false;
  private ws: WebSocket;
  private outbox: string[] = [];
  private unsent = "";
  private sources = new Set<AudioBufferSourceNode>();
  private nextAt = 0;
  private leftover: Uint8Array | null = null;
  private generated = false;
  private settled = false;
  private resolve!: () => void;

  constructor(
    private ctx: AudioContext,
    private out: AudioNode,
    session: VoiceSession,
    private on: { start: () => void; fail: () => void },
  ) {
    this.done = new Promise((resolve) => { this.resolve = resolve; });
    const params = new URLSearchParams({
      model_id: session.model,
      output_format: `pcm_${SAMPLE_RATE}`,
      single_use_token: session.token,
      inactivity_timeout: "60",
    });
    this.ws = new WebSocket(
      `wss://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(session.voiceId)}/stream-input?${params}`,
    );
    this.ws.onopen = () => {
      this.ws.send(JSON.stringify({
        text: " ",
        voice_settings: { stability: 0.45, similarity_boost: 0.8, style: 0.1, use_speaker_boost: true, speed: speechSpeed(session.pace) },
        generation_config: { chunk_length_schedule: [120, 160, 250, 290] },
      }));
      for (const message of this.outbox) this.ws.send(message);
      this.outbox = [];
    };
    this.ws.onmessage = (event) => this.receive(event.data);
    this.ws.onerror = () => this.fail();
    this.ws.onclose = () => {
      if (!this.generated) this.fail();
      else this.check();
    };
  }

  /**
   * Words as the AI writes them. Voiced a whole sentence at a time, so each
   * sentence comes out in one natural breath instead of word by word.
   */
  write(delta: string) {
    this.unsent += delta;
    let cut = -1;
    for (const match of this.unsent.matchAll(/[.!?…]["')\]]*\s|\n/g)) cut = match.index + match[0].length;
    // A long run without a full stop is voiced at a natural pause instead.
    if (cut < 0 && this.unsent.length > 140) {
      const pause = Math.max(this.unsent.lastIndexOf(", "), this.unsent.lastIndexOf("; "), this.unsent.lastIndexOf(": "));
      if (pause > 40) cut = pause + 2;
    }
    if (cut < 0) return;
    const ready = clean(this.unsent.slice(0, cut)).trim();
    this.unsent = this.unsent.slice(cut);
    if (ready) this.post({ text: `${ready} `, flush: true });
  }

  /** Something already complete, such as a greeting. */
  say(text: string) {
    this.write(text.endsWith(" ") ? text : `${text} `);
  }

  /** The AI has finished: say whatever is left, then close. */
  end() {
    const rest = clean(this.unsent).trim();
    this.unsent = "";
    if (rest) this.post({ text: `${rest} ` });
    this.post({ text: " ", flush: true });
    this.post({ text: "" });
  }

  /** Speak what has been sent so far without waiting for more (e.g. "one moment"). */
  flush() {
    const rest = clean(this.unsent);
    this.unsent = "";
    this.post({ text: rest.trim() ? `${rest.trim()} ` : " ", flush: true });
  }

  /** Stop talking now (the user interrupted or moved on). */
  stop() {
    this.settled = true;
    try { this.ws.close(); } catch {}
    for (const source of this.sources) { try { source.stop(); } catch {} }
    this.sources.clear();
    this.resolve();
  }

  private post(message: Record<string, unknown>) {
    const json = JSON.stringify(message);
    if (this.ws.readyState === WebSocket.OPEN) this.ws.send(json);
    else if (this.ws.readyState === WebSocket.CONNECTING) this.outbox.push(json);
  }

  private fail() {
    if (this.settled) return;
    // Mid-reply: let what has arrived finish playing, then move on.
    if (this.started) { this.generated = true; return this.check(); }
    this.settled = true;
    try { this.ws.close(); } catch {}
    this.resolve();
    this.on.fail();
  }

  private receive(data: unknown) {
    if (this.settled || typeof data !== "string") return;
    let message: { audio?: string | null; isFinal?: boolean; error?: string; message?: string };
    try { message = JSON.parse(data); } catch { return; }
    if (message.audio) this.play(message.audio);
    if (message.isFinal) {
      this.generated = true;
      try { this.ws.close(); } catch {}
      this.check();
    } else if (message.error && !this.started) {
      this.fail();
    }
  }

  /** 16-bit little-endian PCM, scheduled back to back with no gaps. */
  private play(base64: string) {
    const binary = atob(base64);
    let bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
    if (this.leftover) {
      const joined = new Uint8Array(this.leftover.length + bytes.length);
      joined.set(this.leftover);
      joined.set(bytes, this.leftover.length);
      bytes = joined;
      this.leftover = null;
    }
    if (bytes.length % 2) {
      this.leftover = bytes.slice(-1);
      bytes = bytes.slice(0, -1);
    }
    if (!bytes.length) return;
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const buffer = this.ctx.createBuffer(1, bytes.length / 2, SAMPLE_RATE);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < channel.length; i++) channel[i] = view.getInt16(i * 2, true) / 32768;

    const source = this.ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(this.out);
    const lead = this.started ? 0.02 : 0.065;
    const startAt = Math.max(this.ctx.currentTime + lead, this.nextAt);
    source.start(startAt);
    this.nextAt = startAt + buffer.duration;
    if (!this.started) { this.started = true; this.on.start(); }
    this.sources.add(source);
    source.onended = () => {
      this.sources.delete(source);
      this.check();
    };
  }

  private check() {
    if (this.generated && this.sources.size === 0) {
      this.settled = true;
      this.resolve();
    }
  }
}
