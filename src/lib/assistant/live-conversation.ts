import { aside, guestName, invitesGuest } from "./voice-conversation";
import { quickInterjection } from "../voice/turn-taking";

export type VoiceHooks = {
  ready: (protocol: "Live" | "Realtime") => void;
  fallback: () => void;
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
  return () => {
    analyser.getFloatTimeDomainData(samples);
    let power = 0;
    for (const sample of samples) power += sample * sample;
    return Math.sqrt(power / samples.length);
  };
}

/** Measure the two tracks independently. No microphone audio is routed to
 * speakers. A short local gate gives the floor back before a network trip. */
export class Floor {
  private loud = 0;
  private quiet = 0.003;
  private duckUntil = 0;
  private outputUntil = 0;

  sample(now: number, mic: number, output: number) {
    if (output > 0.008) this.outputUntil = now + 280;
    const talking = now < this.outputUntil;
    const strong = mic > Math.max(0.017, this.quiet * 3.5);
    if (!strong && !talking) this.quiet += (mic - this.quiet) * 0.04;
    this.loud = strong ? this.loud + 1 : Math.max(0, this.loud - 2);
    // Once the caller has the floor, keep it through the assistant's pauses.
    if (this.loud >= 3 && (talking || now < this.duckUntil)) this.duckUntil = now + 350;
    return { talking, duck: now < this.duckUntil, active: this.loud >= 3 || talking };
  }
}

/** Live hears continuous audio. Transcript fragments are captions, never
 * commands to start another generated response. */
export class LiveConversation {
  private hooks: VoiceHooks;
  private send: (event: object) => void;
  private speaker: HTMLAudioElement;
  private demo: boolean;
  private floor = new Floor();
  private tick?: ReturnType<typeof setInterval>;
  private final?: ReturnType<typeof setTimeout>;
  private ctx?: AudioContext;
  private lastActive = Date.now();
  private speaking = false;
  private held = false;
  private assistant: string;
  private guest: string;
  private micAt = 0;
  private introduction = "";
  private introRow = "";
  private duck = false;
  private stopped = false;
  private rows: Partial<Record<"you" | "ai", Fragment>> = {};
  private previous = "";
  private handled = new Set<string>();
  private epoch = 0;
  private work = false;
  private requestId = "";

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
    let mic: (() => number) | undefined;
    let remote: (() => number) | undefined;
    try { if (context) mic = level(stream, context); } catch { /* Native duplex still works. */ }
    this.tick = setInterval(() => {
      const now = Date.now();
      if (!remote && context && this.speaker.srcObject instanceof MediaStream) {
        try { remote = level(this.speaker.srcObject, context); } catch { context = undefined; }
      }
      const input = mic?.() ?? 0;
      if (input > 0.018) this.micAt = now;
      const { talking, duck, active } = this.floor.sample(now, input, remote?.() ?? 0);
      if (active) this.lastActive = now;
      this.duck = duck;
      const muted = this.held || duck || !!this.introduction;
      if (this.speaker.muted !== muted) this.speaker.muted = muted;
      this.setSpeaking((talking || now < this.captionUntil) && !this.speaker.muted);
      if (!this.work && now - this.lastActive > 120_000) this.hooks.idle();
    }, 30);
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
    this.lastActive = Date.now();
    this.held = false;
    this.speaker.muted = this.duck;
    this.append("commentary", text.slice(0, 480));
  }

  mute(value: boolean) {
    this.send({ type: value ? "session.input_audio.mute" : "session.input_audio.unmute", event_id: crypto.randomUUID() });
  }

  private cancel() {
    this.epoch++;
    this.work = false;
    this.hooks.cut();
    this.speaking = false;
    this.hooks.state("listening");
  }

  interrupt() {
    this.held = this.speaker.muted = true;
    this.captionUntil = 0;
    this.cancel();
    this.append("instructions", "Stop speaking immediately. Stay completely silent until the next request. Then respond normally.");
  }

  receive(event: LiveEvent) {
    if (this.stopped) return;
    if (event.type === "session.delegation.created" && event.delegation?.target === "client") {
      void this.delegate(event.delegation.id);
      return;
    }
    const role = event.type === "session.input_transcript.delta" ? "you"
      : event.type === "session.output_transcript.delta" ? "ai" : null;
    if (!role || !event.delta || (role === "ai" && this.held)) return;
    this.lastActive = Date.now();
    const start = event.start_ms ?? this.lastActive;
    let row = this.rows[role];
    if (!row || start - row.end > (this.previous !== role ? 300 : role === "you" ? 850 : 1300)) {
      row = { id: crypto.randomUUID(), text: "", end: start };
      this.rows[role] = row;
    }
    this.previous = role;
    row.end = event.end_ms ?? start;
    row.text += event.delta;
    const text = row.text.trim();
    if (!text) return;
    if (role === "ai") {
      this.captionUntil = this.lastActive + 400;
      this.hooks.turn(role, text, row.id);
      return;
    }
    if (this.demo && !this.guest && invitesGuest(text, this.assistant)) this.guest = guestName(text);
    if (!this.demo && (this.introduction || invitesGuest(text, this.assistant))) {
      // Keep listening through short pauses and delayed captions. Start the
      // fresh session only after the host has finished the introduction.
      if (row.id !== this.introRow) {
        this.introRow = row.id;
        this.introduction = (this.introduction + " " + text).trim();
      } else this.introduction += event.delta;
      this.speaker.muted = true;
    }
    const words = text.toLowerCase().replace(/[^\p{L}\p{N}']+/gu, " ").trim();
    const name = this.assistant.toLowerCase().trim();
    const command = name && words.startsWith(name + " ") ? words.slice(name.length + 1)
      : name && words.endsWith(" " + name) ? words.slice(0, -(name.length + 1)) : words;
    const cue = quickInterjection(command);
    const side = this.demo && aside(text, this.guest, this.assistant);
    if (side || cue === "stop") {
      if (!this.held) this.interrupt();
    } else if (!this.introduction) {
      this.held = false;
      this.speaker.muted = this.duck;
      if (this.work && this.requestId !== row.id && cue !== "resume") this.cancel();
    }
    this.hooks.turn("you", this.introduction || text, row.id, true);
    clearTimeout(this.final);
    const finish = () => {
      if (this.introduction && Date.now() - this.micAt < 680 && Date.now() - this.lastActive < 2400) {
        this.final = setTimeout(finish, 180);
        return;
      }
      this.hooks.turn("you", this.introduction || text, row.id);
    };
    this.final = setTimeout(finish, this.introduction ? 1150 : 650);
  }

  private async delegate(id: string) {
    if (!id || this.handled.has(id)) return;
    this.handled.add(id);
    // Cancel automatic acknowledgements while actual work is verified.
    this.append("thinking", this.demo ? "Demo only. Use fictional examples. No access to private records." : "", id);
    if (this.demo || this.held || this.introduction) return;
    const epoch = this.epoch;
    await new Promise(resolve => setTimeout(resolve, 300));
    if (this.stopped || this.epoch !== epoch || this.held || this.introduction) return;
    const row = this.rows.you;
    if (!row?.text.trim() || this.requestId === row.id) return;
    this.requestId = row.id;
    this.work = true;
    let result: string;
    try { result = await this.hooks.workspace(row.text.trim().slice(-3000)); }
    catch { result = "Dashboard unavailable. No result was verified."; }
    if (this.stopped || this.epoch !== epoch) return;
    this.work = false;
    this.hooks.state("listening");
    this.append("commentary", result.slice(0, 480), id);
  }

  close() {
    this.stopped = true;
    this.epoch++;
    clearInterval(this.tick);
    clearTimeout(this.final);
    void this.ctx?.close().catch(() => {});
  }
}
