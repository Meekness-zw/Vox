import { turnDelay, type Patience } from "../voice/turn-taking";

export type Protocol = "Live" | "Realtime" | "Scribe" | "Browser" | "Recorded";
export type VoiceEvent =
  | "requested" | "mic_ready" | "connected" | "fallback" | "speech_start" | "pause" | "resumed"
  | "turn_committed" | "overlap" | "suppressed" | "cancel_requested" | "cancel_ack" | "buffer_cleared"
  | "response_start" | "audio_received" | "scheduled" | "play_estimate" | "playback_end" | "partial"
  | "tool_start" | "tool_complete" | "termination" | "mic_released" | "connection_closed" | "collapsed";

// Only monotonic timings, local sequence numbers and a closed vocabulary leave
// the controller. Never send event payloads or content to the diagnostic sink.
export type VoiceMetric = Readonly<{
  event: VoiceEvent; at: number; session: number; turn: number; revision: number; response: number;
  protocol?: Protocol;
}>;

export function observeTiming(metric: VoiceMetric) {
  if (typeof window !== "undefined" && typeof window.dispatchEvent === "function") {
    window.dispatchEvent(new CustomEvent("vox:voice-timing", { detail: metric }));
  }
}

type Phase = "inactive" | "connecting" | "listening" | "user_speaking" | "hesitating" |
  "awaiting_completion" | "thinking" | "speaking" | "overlap" | "interrupted" | "ending" | "disconnected";
export type Utterance = Readonly<{ session: number; turn: number; id: string; revision: number; text: string }>;

export function isEndCommand(text: string, name = "") {
  if (/["“”‘«»\x60]|(?:^|\s)'|'\s|'\s*$/.test(text)) return false;
  const line = text.toLowerCase().replace(/’/g, "'").replace(/[,!.]+/g, " ").replace(/\s+/g, " ").trim();
  const me = name.trim().toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&") || "(?!)";
  const request = new RegExp(
    "^(?:(?:okay|ok|alright|right|great|perfect|cool|thanks|thank you|cheers) )*" +
    "(?:(?:hey )?" + me + " )?(?:(?:could|can|would) you |you can )?(?:please )?" +
    "(?:(?:end|close|stop|finish) (?:(?:the|this|our) )?(?:chat|call|conversation|meeting|session|drop)" +
    "|disconnect|that'?s (?:all|it)(?: for (?:now|today))?(?: good ?bye)?|we'?re done(?: here)?|good ?bye|bye(?:[ -]bye)?|stop listening|go to sleep|you can go)" +
    "(?: (?:now|for now|thanks|thank you|please|" + me + "))*$", "iu");
  if (line.endsWith("?") && !/\b(?:can|could|would) you\b/.test(line)) return false;
  return request.test(line.replace(/\?$/, "").trim());
}

// An imperative spoken back by the assistant, a model tool or an interim
// hypothesis has no authority to close the mic. Never infer caller identity.
export function voiceAction(input: {
  source: "user" | "assistant" | "tool"; final: boolean; text: string; name?: string;
  uncertain?: boolean; echo?: string;
}) {
  if (input.source !== "user" || !input.final || input.uncertain || !isEndCommand(input.text, input.name)) return;
  const words = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  if (input.echo && (" " + words(input.echo) + " ").includes(" " + words(input.text) + " ")) return;
  return "end_conversation";
}

export class ConversationController {
  private phase: Phase = "inactive";
  private number = 0;
  private turn = 0;
  private version = 0;
  private key = "";
  private committed = -1;
  private channel?: Protocol;
  private timers = new Set<ReturnType<typeof setTimeout>>();
  private requests = new AbortController();
  private serial = 0;
  private pauseAt = -Infinity;
  private extra = 0;
  patience: Patience = "natural";

  delay(text: string) { return turnDelay(text, this.patience, this.extra); }

  constructor(private emit: (event: VoiceMetric) => void = observeTiming) {}
  get active() { return !["inactive", "ending", "disconnected"].includes(this.phase); }
  get session() { return this.number; }
  get response() { return this.serial; }
  get state() { return this.phase; }
  get signal() { return this.requests.signal; }
  owns(id: number, response = this.serial) { return this.active && this.number === id && this.serial === response; }
  invalidate() { this.serial++; }

  start(mode: Patience = "natural") {
    if (this.phase !== "inactive") return false;
    this.number++;
    this.patience = mode;
    this.pauseAt = -Infinity;
    this.extra = 0;
    this.invalidate();
    this.requests = new AbortController();
    this.key = "";
    this.turn = this.version = 0;
    this.committed = -1;
    this.channel = undefined;
    this.phase = "connecting";
    this.mark("requested");
    return true;
  }

  mark(event: VoiceEvent, protocol?: Protocol) {
    if (!this.active && !["termination", "mic_released", "connection_closed", "collapsed"].includes(event)) return;
    if (protocol) this.channel = protocol;
    if (event === "pause") this.pauseAt = performance.now();
    if (event === "resumed") {
      const gap = performance.now() - this.pauseAt;
      if (gap > 250 && gap < 3000) this.extra = Math.round(this.extra * .65 + Math.max(0, gap - 450) * .35);
    }
    if (this.active) {
      switch (event) {
        case "connected": case "playback_end": this.phase = "listening"; break;
        case "speech_start": case "resumed": this.phase = "user_speaking"; break;
        case "pause": this.phase = "awaiting_completion"; break;
        case "suppressed": case "overlap": this.phase = "overlap"; break;
        case "cancel_requested": this.phase = "interrupted"; break;
        case "tool_start": case "response_start": this.phase = "thinking"; break;
        case "play_estimate": this.phase = "speaking"; break;
      }
    }
    this.emit(Object.freeze({ event, at: performance.now(), session: this.number, turn: this.turn,
      revision: this.version, response: this.serial, protocol: this.channel }));
  }

  revise(id: string, text: string, waiting = false): Utterance {
    if (!this.active) return Object.freeze({ session: -1, turn: -1, id, revision: -1, text: "" });
    if (this.key !== id) { this.key = id; this.turn++; }
    this.version++;
    this.phase = waiting ? "hesitating" : "awaiting_completion";
    return Object.freeze({ session: this.number, turn: this.turn, revision: this.version, id, text });
  }

  current(turn: Utterance) { return this.owns(turn.session) && this.version === turn.revision; }
  commit(turn: Utterance) {
    if (!this.current(turn) || this.committed === turn.revision) return false;
    this.committed = turn.revision;
    this.mark("turn_committed");
    return true;
  }

  cancel(timer?: ReturnType<typeof setTimeout>) {
    if (timer !== undefined) { clearTimeout(timer); this.timers.delete(timer); }
  }

  later(fn: () => void, ms: number, response?: number) {
    const id = this.session;
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      if (this.owns(id, response)) fn();
    }, ms);
    this.timers.add(timer);
    return timer;
  }

  // Invalidate before invoking any abort/close handlers. They may call back
  // synchronously, including during StrictMode cleanup and guest transitions.
  end(dispose: () => void) {
    if (!this.active) return false;
    this.phase = "ending";
    this.mark("termination");
    this.invalidate();
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
    this.requests.abort();
    try { dispose(); }
    finally {
      this.phase = "disconnected";
      this.key = "";
      this.phase = "inactive";
    }
    return true;
  }
}
