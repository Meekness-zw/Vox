import type { ConversationController, Utterance } from "./conversation-controller";
import { isEndCommand } from "./conversation-controller";
import { aside, guestName, invitesGuest } from "./voice-conversation";
import { quickInterjection, unfinished, fillerOnly, turnDelay } from "../voice/turn-taking";

export type VoiceHooks = {
  flow?: ConversationController;
  outputMeter?: (node: AnalyserNode | null) => void;
  interrupted?: () => void;
  ready: (protocol: "Live" | "Realtime") => void;
  fallback: () => void;
  guest?: (state: "pending" | "reject" | "accept", text: string) => void;
  idle: () => void;
  state: (s: "listening" | "thinking" | "speaking") => void;
  cut: () => void;
  turn: (role: "ai" | "you", text: string, id: string, partial?: boolean) => void;
  workspace: (request: string) => Promise<string>;
};
type Fragment = { id: string; text: string; end: number };
type LiveEvent = {
  type: string; delta?: string; start_ms?: number; end_ms?: number;
  delegation?: { id: string; target: string };
};

function level(stream: MediaStream, ctx: AudioContext) {
  const analyser = ctx.createAnalyser();
  analyser.fftSize = 1024;
  ctx.createMediaStreamSource(stream).connect(analyser);
  const samples = new Float32Array(analyser.fftSize);
  return { analyser, samples, rms() {
    analyser.getFloatTimeDomainData(samples);
    let power = 0;
    for (const sample of samples) power += sample * sample;
    return Math.sqrt(power / samples.length);
  } };
}

/** Measure the two tracks independently. No microphone audio is routed to
 * speakers. A short local gate gives the floor back before a network trip. */
export class Floor {
  private loud = 0;
  private leak = 0.12;
  private lastOutput = 0;
  private quiet = 0.003;
  private duckUntil = 0;
  private outputUntil = 0;

  sample(now: number, mic: number, output: number, correlated = false) {
    if (output > 0.008) this.outputUntil = now + 280;
    const talking = now < this.outputUntil;
    // Allow a frame of output latency. Adapt leakage only during likely
    // echo, otherwise a real interruption would train itself away.
    const reference = Math.max(output, this.lastOutput);
    this.lastOutput = output;
    const echo = reference > 0.008 ? reference * this.leak * 1.7 : 0;
    const threshold = Math.max(0.0075, this.quiet * 3, echo);
    const strong = !correlated && mic > threshold * (this.loud === 3 ? 0.74 : 1);
    if (!strong && !talking) this.quiet += (Math.min(mic, threshold) - this.quiet) * 0.04;
    if (!strong && reference > 0.008) {
      this.leak += (Math.min(0.55, mic / reference) - this.leak) * 0.08;
    }
    this.loud = strong ? Math.min(3, this.loud + 1) : 0;
    const speech = this.loud === 3;
    if (speech && (talking || now < this.duckUntil)) this.duckUntil = now + 350;
    return { talking, duck: now < this.duckUntil, active: speech || talking, speech };
  }
}

/** The same local gate protects both native WebRTC transports. Measure
 * microphone and playback separately. Quiet/non-correlated audio is never
 * forwarded to any additional service by the meter. */
export function watchFloor(stream: MediaStream, speaker: HTMLAudioElement, context: AudioContext | undefined,
  flow: ConversationController | undefined, update: (sample: ReturnType<Floor["sample"]>) => void, outputMeter?: VoiceHooks["outputMeter"]) {
  const floor = new Floor();
  let mic: ReturnType<typeof level> | undefined, remote: typeof mic;
  let speech = false, muted = false, lastVoice = -Infinity, talking = false;
  try { if (context) mic = level(stream, context); } catch { /* Some browsers lack media source support. */ }
  return setInterval(() => {
    if (!remote && context && speaker.srcObject instanceof MediaStream) {
      try { remote = level(speaker.srcObject, context); outputMeter?.(remote.analyser); } catch { context = undefined; }
    }
    const input = mic?.rms() ?? 0, output = remote?.rms() ?? 0;
    let cross = 0;
    if (mic && remote && input > 0.004 && output > 0.008) {
      for (let i = 0; i < mic.samples.length; i++) cross += mic.samples[i] * remote.samples[i];
    }
    const now = performance.now();
    const sample = floor.sample(now, input, output, Math.abs(cross) > 0.87 * input * output * 1024);
    if (sample.speech) {
      if (!speech) flow?.mark(now - lastVoice < 1600 ? "resumed" : "speech_start");
      lastVoice = now;
    } else if (speech) flow?.mark("pause");
    if (sample.talking && !talking) flow?.mark("audio_received");
    if (sample.duck && !muted) flow?.mark("overlap");
    update(sample);
    if (sample.duck && !muted && speaker.muted) flow?.mark("suppressed");
    if (sample.talking && !speaker.muted && (!talking || muted)) flow?.mark("play_estimate");
    if (!sample.talking && talking) flow?.mark("playback_end");
    muted = sample.duck;
    speech = sample.speech;
    talking = sample.talking;
  }, 30);
}

/** Live hears continuous audio. Transcript fragments are captions, never
 * commands to start another generated response. */
export class LiveConversation {
  private hooks: VoiceHooks;
  private send: (event: object) => void;
  private speaker: HTMLAudioElement;
  private demo: boolean;
  private awaitingAudio = false;
  private voiceActive = false;
  private tick?: ReturnType<typeof setInterval>;
  private final?: ReturnType<typeof setTimeout>;
  private ctx?: AudioContext;
  private lastActive = performance.now();
  private speaking = false;
  private held = false;
  private assistant: string;
  private guest: string;
  private micAt = -Infinity;
  private introduction = "";
  private introRow = "";
  private introSince = 0;
  private introPrefix = "";
  private duck = false;
  private stopped = false;
  private rows: Partial<Record<"you" | "ai", Fragment>> = {};
  private previous = "";
  private handled = new Set<string>();
  private epoch = 0;
  private work = false;
  private requestId = "";
  private revision?: Utterance;
  private pendingWork?: { id: string; row: string };
  private workTimer?: ReturnType<typeof setTimeout>;
  private pauseUntil = 0;
  private requestText = "";
  private committedRow = "";
  private pendingInput = false;
  private muted = false;

  constructor(hooks: VoiceHooks, send: (event: object) => void, speaker: HTMLAudioElement, demo: boolean, assistant = "", introduction = "") {
    this.assistant = assistant;
    this.guest = guestName(introduction);
    this.hooks = hooks;
    this.send = send;
    this.speaker = speaker;
    this.demo = demo;
  }

  watch(stream: MediaStream, context?: AudioContext) {
    this.ctx = context;
    this.tick = watchFloor(stream, this.speaker, context, this.hooks.flow, ({ talking, speech, duck, active }) => {
      const now = performance.now();
      this.voiceActive = talking;
      if (speech) this.micAt = now;
      if (active) this.lastActive = now;
      if (duck && !this.duck) this.hooks.interrupted?.();
      this.duck = duck;
      if (!talking) this.awaitingAudio = false;
      this.syncSpeaker();
      this.setSpeaking((talking || now < this.captionUntil) && !this.speaker.muted);
      if (!this.work && now - this.lastActive > 120_000) this.hooks.idle();
    }, this.hooks.outputMeter);
  }

  private syncSpeaker() {
    const muted = performance.now() < this.pauseUntil || this.held || this.duck || !!this.introduction || this.awaitingAudio;
    if (this.speaker.muted !== muted) this.speaker.muted = muted;
  }

  private captionUntil = 0;
  private setSpeaking(value: boolean) {
    if (this.speaking === value) return;
    this.speaking = value;
    this.hooks.state(value ? "speaking" : "listening");
  }

  private append(kind: "instructions" | "thinking" | "commentary", content: string, id: string | null = null) {
    if (this.stopped) return;
    this.send({ type: "session." + kind + ".append", event_id: crypto.randomUUID(), delegation_id: id, content });
  }

  remember(history: string) {
    if (!this.demo && history) this.append("thinking", "Earlier conversation for context only. " + history.slice(-450));
  }

  say(text: string) {
    this.lastActive = performance.now();
    this.held = false;
    this.syncSpeaker();
    this.append("commentary", text.slice(0, 480));
  }

  mute(value: boolean) {
    this.muted = value;
    if (value) {
      clearTimeout(this.final);
      this.pendingInput = false;
      this.pauseUntil = 0;
      this.rows.you = undefined;
      if (this.introduction) {
        this.introduction = this.introRow = this.introPrefix = "";
        this.pendingWork = undefined;
        this.hooks.guest?.("reject", "");
        this.interrupt();
      }
    }
    this.send({ type: value ? "session.input_audio.mute" : "session.input_audio.unmute", event_id: crypto.randomUUID() });
  }

  private cancel() {
    this.epoch++;
    this.work = false;
    clearTimeout(this.workTimer);
    this.pendingWork = undefined;
    this.hooks.cut();
    this.speaking = false;
    this.hooks.state("listening");
  }

  interrupt() {
    this.held = this.speaker.muted = true;
    if (this.voiceActive || this.speaking) this.hooks.interrupted?.();
    this.awaitingAudio = this.voiceActive;
    this.hooks.flow?.mark("suppressed");
    this.captionUntil = 0;
    this.cancel();
    this.append("instructions", "Stop speaking immediately. Stay completely silent until the next request. Then respond normally.");
  }

  receive(event: LiveEvent) {
    if (this.stopped) return;
    if (event.type === "session.delegation.created" && event.delegation?.target === "client") {
      this.delegate(event.delegation.id);
      return;
    }
    const role = event.type === "session.input_transcript.delta" ? "you"
      : event.type === "session.output_transcript.delta" ? "ai" : null;
    if (!role || !event.delta || (role === "you" && this.muted)) return;
    if (role === "ai" && (performance.now() < this.pauseUntil || this.held || this.awaitingAudio || this.duck || !!this.introduction)) return;
    this.lastActive = performance.now();
    const start = event.start_ms ?? this.lastActive;
    let row = this.rows[role];
    // Continue an unfinished request across a pause even when caption rows
    // would normally split. A new request cannot inherit a prior command.
    const continuing = role === "you" && row && this.pendingInput && !isEndCommand(event.delta, this.assistant)
      && !this.held && quickInterjection(event.delta) !== "stop";
    if (!row || (role === "you" && this.committedRow === row.id && start - row.end > 200) || (!continuing && start - row.end > (this.previous !== role ? 300 : role === "you" ? 850 : 1300))) {
      row = { id: crypto.randomUUID(), text: "", end: start };
      this.rows[role] = row;
    }
    this.previous = role;
    if (continuing && start - row.end > 850 && !/^\s/.test(event.delta)) row.text += " ";
    row.text += event.delta;
    row.end = event.end_ms ?? start;
    const text = row.text.trim();
    if (!text) return;
    if (role === "ai") {
      if (this.captionUntil < this.lastActive) this.hooks.flow?.mark("response_start");
      this.captionUntil = this.lastActive + 400;
      this.hooks.turn(role, text, row.id);
      return;
    }
    if (this.introduction && row.id !== this.introRow && (isEndCommand(text, this.assistant) || quickInterjection(text) === "stop")) {
      this.introduction = this.introRow = this.introPrefix = "";
      this.hooks.guest?.("reject", text);
    }
    if (this.demo && !this.guest && invitesGuest(text, this.assistant)) this.guest = guestName(text);
    if (!this.demo && (this.introduction || invitesGuest(text, this.assistant))) {
      if (!this.introduction) {
        this.introSince = performance.now();
        this.hooks.guest?.("pending", text);
        this.cancel();
      }
      if (row.id !== this.introRow) {
        this.introPrefix = this.introduction;
        this.introRow = row.id;
      }
      this.introduction = (this.introPrefix + " " + text).trim();
      this.speaker.muted = true;
    }
    const words = text.toLowerCase().replace(/[^\p{L}\p{N}']+/gu, " ").trim();
    const name = this.assistant.toLowerCase().trim();
    const command = name && words.startsWith(name + " ") ? words.slice(name.length + 1)
      : name && words.endsWith(" " + name) ? words.slice(0, -(name.length + 1)) : words;
    const cue = quickInterjection(command);
    const closing = isEndCommand(text, this.assistant);
    const side = aside(text, this.guest, this.assistant);
    this.pendingInput = unfinished(text) && !closing && !side;
    const budget = this.hooks.flow?.delay(text) ?? turnDelay(text);
    // GPT-Live still owns response creation. Only suppress local playback
    // while the latest caption contains evidence of a continuing thought.
    this.pauseUntil = this.pendingInput ? performance.now() + budget : 0;
    const revision = this.revision = this.hooks.flow?.revise(row.id, this.introduction || text, this.pendingInput);
    if (closing || side || cue === "stop") {
      if (!this.held) this.interrupt();
    } else if (!this.introduction) {
      this.held = false;
      this.syncSpeaker();
      if (this.work && cue !== "resume" && (this.requestId !== row.id || this.requestText !== text)) {
        this.cancel();
      }
      if (this.pendingWork) this.scheduleWork();
    }
    if (!this.introduction) this.hooks.turn("you", text, row.id, true);
    clearTimeout(this.final);
    const finish = () => {
      if (this.stopped || (revision && !this.hooks.flow?.current(revision))) return;
      // Live only supplies deltas. Require quiet as well as stable text.
      if (closing && performance.now() - this.micAt < 350) {
        this.final = setTimeout(finish, 120);
        return;
      }
      const elapsed = performance.now() - this.introSince;
      if (this.introduction && elapsed < 4000 && performance.now() - this.micAt < 680 && performance.now() - this.lastActive < 2400) {
        this.final = setTimeout(finish, 180);
        return;
      }
      const complete = this.introduction || text;
      this.pendingInput = false;
      this.committedRow = row.id;
      if (revision) this.hooks.flow?.commit(revision);
      if (this.introduction) {
        this.introduction = this.introRow = this.introPrefix = "";
        if (invitesGuest(complete, this.assistant) && this.hooks.guest) {
          this.hooks.guest("accept", complete);
          return;
        }
        this.hooks.guest?.("reject", complete);
        this.syncSpeaker();
        if (this.pendingWork) this.scheduleWork();
      }
      this.hooks.turn("you", complete, row.id);
    };
    this.final = setTimeout(finish, this.introduction
      ? Math.min(1900, Math.max(0, 4000 - (performance.now() - this.introSince)))
      : this.pendingInput ? budget : 650);
  }

  private delegate(id: string) {
    if (!id || this.handled.has(id)) return;
    this.handled.add(id);
    // Cancel automatic acknowledgements while actual work is verified.
    this.append("thinking", this.demo ? "Demo only. Use fictional examples. No access to private records." : "", id);
    if (this.demo || this.muted || this.held) return;
    this.pendingWork = { id, row: this.rows.you?.id ?? "" };
    this.scheduleWork();
  }

  private scheduleWork() {
    clearTimeout(this.workTimer);
    const ticket = this.pendingWork;
    if (!ticket || this.held || this.introduction || this.stopped) return;
    const row = this.rows.you;
    if (ticket.row && ticket.row !== row?.id) {
      this.pendingWork = undefined;
      return;
    }
    if (row) ticket.row = row.id;
    const revision = this.revision;
    const snapshot = row && Object.freeze({ id: row.id, text: row.text.trim() });
    const delay = Math.max(300, this.pauseUntil - performance.now());
    this.workTimer = setTimeout(() => {
      if (this.pendingWork !== ticket || this.stopped || this.held || this.introduction) return;
      this.pendingWork = undefined;
      if (!snapshot || (revision && !this.hooks.flow?.current(revision))) return;
      if (this.requestId === snapshot.id && this.requestText === snapshot.text) return;
      if (!snapshot.text || fillerOnly(snapshot.text) || unfinished(snapshot.text) || quickInterjection(snapshot.text) === "resume") return;
      void this.run(ticket.id, snapshot);
    }, delay);
  }

  private async run(id: string, row: Readonly<{ id: string; text: string }>) {
    const epoch = this.epoch;
    this.requestId = row.id;
    this.requestText = row.text;
    this.hooks.flow?.mark("tool_start");
    this.work = true;
    let result: string;
    try { result = await this.hooks.workspace(row.text.trim().slice(-3000)); }
    catch { result = "Dashboard unavailable. No result was verified."; }
    if (this.stopped || this.epoch !== epoch || this.introduction || this.held) return;
    this.work = false;
    this.hooks.flow?.mark("tool_complete");
    this.hooks.state("listening");
    this.append("commentary", result.slice(0, 480), id);
  }

  close() {
    if (this.stopped) return;
    this.stopped = true;
    this.speaker.muted = true;
    this.epoch++;
    clearTimeout(this.workTimer);
    this.pendingWork = undefined;
    clearInterval(this.tick);
    clearTimeout(this.final);
    void this.ctx?.close().catch(() => {});
  }
}
