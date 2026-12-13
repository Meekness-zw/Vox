"use client";

import { FormEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Loader2, MessageSquareText, Mic, MicOff, Palette, Phone, PhoneOff, Send, SkipForward } from "lucide-react";
import { watchForCutIn } from "@/lib/voice/browser-cut-in";
import { cn } from "@/lib/utils";
import { DropCustomizer, dropGlow, dropVars, useDropStyle, useSharedVoice } from "./drop-style";

export type MeetingReport = {
  businessName: string;
  /** What the AI is called, e.g. Charlie. */
  assistantName: string;
  demo: boolean;
  topics: {
    id: string;
    title: string;
    /** What the owner "says" when they tap the topic to discuss it. */
    ask: string;
    figures: { label: string; value: string; note?: string }[];
  }[];
};

type Turn = { id: number; role: "you" | "ai"; text: string };
type Status = "idle" | "thinking" | "speaking" | "listening" | "recording" | "ended";

/* ---- Minimal Web Speech API typings -------------------------------------- */
type RecognitionResult = { 0: { transcript: string }; isFinal: boolean };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  abort: () => void;
  onresult: ((e: { resultIndex: number; results: { length: number; [i: number]: RecognitionResult } }) => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
};
type RecognitionCtor = new () => Recognition;

const recognitionCtor = (): RecognitionCtor | undefined => {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
};
const noSubscribe = () => () => {};

/** Replies are read aloud: drop markdown so the voice does not say "asterisk". */
function speakable(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_#>`|]+/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .replace(/\s+\n/g, "\n")
    .trim();
}

/** Play a fetched voice clip, then free it. Outside the component so the
    audio element is mutated in plain code, not inside a hook. */
function playClip(player: HTMLAudioElement, url: string, onDone: () => void) {
  player.src = url;
  player.onended = () => { URL.revokeObjectURL(url); onDone(); };
  return player.play();
}

const STATUS_LABEL: Record<Status, string> = {
  idle: "Ready when you are",
  thinking: "Thinking",
  speaking: "Speaking",
  listening: "Listening, go ahead",
  recording: "Recording, tap send when done",
  ended: "Meeting ended",
};

/**
 * A meeting with the Business AI. It opens with a spoken briefing on the
 * report, then listens hands-free: talk, it answers out loud, and so on.
 * Browsers without speech recognition record a clip and send it to /api/stt;
 * typing works everywhere. The brain is the business strategist (/api/strategist
 * in meeting mode), which already sees the workspace's figures.
 */
export function MeetingRoom({ report }: { report: MeetingReport }) {
  const handsFree = useSyncExternalStore(noSubscribe, () => Boolean(recognitionCtor()), () => true);
  const [status, setStatus] = useState<Status>("idle");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [interim, setInterim] = useState("");
  const [typed, setTyped] = useState("");
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");
  const [topic, setTopic] = useState<string | null>(null);
  /** The same drop as everywhere else, in the look and voice they chose. */
  const [dropStyle, setDropStyle] = useDropStyle();
  /** The business's one voice: the same as the drop's, on every device. */
  const defaultVoiceId = useSharedVoice();
  const [customizing, setCustomizing] = useState(false);
  const [showTranscript, setShowTranscript] = useState(false);
  const drop = useRef<HTMLSpanElement>(null);
  const audioCtx = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const statusRef = useRef<Status>("idle");
  useEffect(() => { statusRef.current = status; }, [status]);

  const live = status !== "idle" && status !== "ended";
  const generation = useRef(0); // bumps on end/interrupt so stale callbacks stop
  const audio = useRef<HTMLAudioElement | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const mutedRef = useRef(muted);
  const speed = useRef(1);
  const saying = useRef("");
  const stopWatching = useRef<() => void>(() => {});
  const turnId = useRef(0);
  const scroller = useRef<HTMLDivElement>(null);
  const askRef = useRef<(text: string) => void>(() => {});
  const listenRef = useRef<() => void>(() => {});

  useEffect(() => { mutedRef.current = muted; }, [muted]);
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [turns, interim]);

  const addTurn = (role: Turn["role"], text: string) =>
    setTurns((current) => [...current, { id: (turnId.current += 1), role, text }]);

  const stopVoices = useCallback(() => {
    stopWatching.current();
    try { recognition.current?.abort(); } catch {}
    recognition.current = null;
    if (recorder.current?.state === "recording") recorder.current.stop();
    audio.current?.pause();
    window.speechSynthesis?.cancel();
    setInterim("");
  }, []);

  // Listen for the owner's next turn.
  const listen = useCallback(() => {
    stopWatching.current();
    const gen = generation.current;
    if (mutedRef.current) { setStatus("listening"); return; }
    const Ctor = recognitionCtor();
    if (!Ctor) { setStatus("listening"); return; } // push-to-talk or typing instead
    const rec = new Ctor();
    rec.lang = "en-US";
    rec.continuous = false;
    rec.interimResults = true;
    let heard = "";
    rec.onresult = (event) => {
      let partial = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) heard += result[0].transcript;
        else partial += result[0].transcript;
      }
      setInterim(heard + partial);
    };
    rec.onerror = (event) => {
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        setMuted(true);
        mutedRef.current = true;
        const note = "Microphone access is blocked. Allow it in the browser, or type below.";
        setError((current) => (current && current !== note ? `${current} ${note}` : note));
      }
    };
    rec.onend = () => {
      if (gen !== generation.current || recognition.current !== rec) return;
      recognition.current = null;
      setInterim("");
      if (heard.trim()) askRef.current(heard.trim());
      else if (!mutedRef.current) listenRef.current(); // silence: keep the floor open
    };
    recognition.current = rec;
    setStatus("listening");
    try { rec.start(); } catch { /* already started */ }
  }, []);

  useEffect(() => { listenRef.current = listen; }, [listen]);

  const watch = useCallback(() => {
    stopWatching.current();
    if (mutedRef.current) return;
    stopWatching.current = watchForCutIn({
      output: () => saying.current,
      interrupt: () => {
        generation.current++;
        audio.current?.pause();
        window.speechSynthesis?.cancel();
        setStatus("listening");
      },
      interim: setInterim,
      finish: text => text ? askRef.current(text) : listenRef.current(),
    });
  }, []);

  // Say a reply out loud, then hand the floor back.
  const speak = useCallback(async (text: string) => {
    const gen = generation.current;
    const words = speakable(text);
    saying.current = words;
    setStatus("speaking");
    const done = () => { if (gen === generation.current) listen(); };
    try {
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text: words.slice(0, 4000),
          speed: speed.current,
          voice: dropStyle.voiceId || defaultVoiceId ? `elevenlabs:${dropStyle.voiceId || defaultVoiceId}` : undefined,
        }),
      });
      if (!response.ok) throw new Error("no neural voice");
      const blob = await response.blob();
      if (gen !== generation.current) return;
      const url = URL.createObjectURL(blob);
      audio.current ??= new Audio();
      await playClip(audio.current, url, done);
    } catch {
      if (gen !== generation.current) return;
      // The browser's own voice: robotic, but the meeting keeps going.
      if (!("speechSynthesis" in window)) return done();
      const utterance = new SpeechSynthesisUtterance(words);
      utterance.rate = speed.current;
      utterance.onend = done;
      utterance.onerror = done;
      window.speechSynthesis.speak(utterance);
    }
  }, [defaultVoiceId, dropStyle.voiceId, listen]);

  const callStrategist = useCallback(async (payload: Record<string, unknown>) => {
    const gen = generation.current;
    setStatus("thinking");
    setError("");
    saying.current = "";
    watch();
    try {
      const response = await fetch("/api/strategist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "meeting", ...payload }),
      });
      const data = (await response.json()) as { reply?: string; error?: string; speed?: number };
      if (!response.ok || !data.reply) throw new Error(data.error || "Your AI could not answer just now.");
      if (gen !== generation.current) return;
      speed.current = data.speed ?? 1;
      addTurn("ai", data.reply);
      await speak(data.reply);
    } catch (caught) {
      if (gen !== generation.current) return;
      setError(caught instanceof Error ? caught.message : "Your AI could not answer just now.");
      listen();
    }
  }, [listen, speak, watch]);

  const ask = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean) return;
    generation.current += 1; // drop any answer still on its way
    stopVoices();
    addTurn("you", clean);
    void callStrategist({ messages: [{ role: "user", content: clean }] });
  }, [callStrategist, stopVoices]);
  useEffect(() => { askRef.current = ask; }, [ask]);

  function start() {
    generation.current += 1;
    // Created inside the click so browsers allow the AI's voice to play.
    audio.current ??= new Audio();
    // The drop moves with the voice: route it through an analyser.
    try {
      if (!audioCtx.current) {
        const ctx = new AudioContext();
        const node = ctx.createAnalyser();
        node.fftSize = 512;
        ctx.createMediaElementSource(audio.current).connect(node);
        node.connect(ctx.destination);
        audioCtx.current = ctx;
        analyser.current = node;
      }
      void audioCtx.current.resume();
    } catch {
      // No Web Audio: the voice still plays, the drop just doesn't pulse with it.
    }
    setTurns([]);
    setTopic(null);
    void callStrategist({ opening: true, messages: [] });
  }

  function end() {
    generation.current += 1;
    stopVoices();
    setStatus("ended");
  }

  function interrupt() {
    generation.current += 1;
    stopVoices();
    listen();
  }

  function toggleMute() {
    const next = !muted;
    setMuted(next);
    mutedRef.current = next;
    if (next) { stopWatching.current(); try { recognition.current?.abort(); } catch {} recognition.current = null; setInterim(""); }
    else if (status === "listening") listen();
    else if (status === "speaking" || status === "thinking") watch();
  }

  // Push-to-talk for browsers without speech recognition (e.g. Firefox).
  async function toggleRecording() {
    if (recorder.current?.state === "recording") { recorder.current.stop(); return; }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = async () => {
        stream.getTracks().forEach((track) => track.stop());
        setStatus("thinking");
        const form = new FormData();
        form.set("audio", new Blob(chunks, { type: rec.mimeType }));
        const response = await fetch("/api/stt", { method: "POST", body: form });
        const data = (await response.json()) as { text?: string; error?: string };
        if (data.text) ask(data.text);
        else { setError(data.error || "I did not catch that. Try again or type it."); setStatus("listening"); }
      };
      recorder.current = rec;
      rec.start();
      setStatus("recording");
    } catch {
      setError("Microphone access is blocked. Allow it in the browser, or type below.");
    }
  }

  function discuss(id: string, text: string) {
    setTopic(id);
    if (live) ask(text);
  }

  function submitTyped(event: FormEvent) {
    event.preventDefault();
    if (!live) return;
    ask(typed);
    setTyped("");
  }

  useEffect(() => () => { generation.current += 1; stopVoices(); }, [stopVoices]);

  // Louder speech, bigger ripple.
  useEffect(() => {
    if (!live) return;
    const samples = new Uint8Array(512);
    let level = 0;
    let frame = 0;
    const tick = (time: number) => {
      let target = 0;
      if (statusRef.current === "speaking") {
        const node = analyser.current;
        if (node) {
          node.getByteTimeDomainData(samples);
          let sum = 0;
          for (const sample of samples) sum += ((sample - 128) / 128) ** 2;
          target = Math.min(1, Math.sqrt(sum / samples.length) * 4.5);
        }
        if (target < 0.02) target = 0.25 + 0.2 * Math.sin(time / 110) * Math.sin(time / 47);
      }
      level += (target - level) * (target > level ? 0.45 : 0.12);
      drop.current?.style.setProperty("--level", level.toFixed(3));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [live]);

  const dropState = status === "recording" ? "listening" : status === "ended" ? "idle" : status;
  const pill = "inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
  const lightPill = cn(pill, "border border-black/10 bg-white/80 text-ink shadow-sm backdrop-blur hover:bg-white");

  return (
    <div className="space-y-4">
      {/* The room: the drop in the middle of a light glass stage */}
      <section
        aria-label={`Meeting with ${report.assistantName}`}
        style={dropVars(dropStyle)}
        className="glass relative overflow-hidden rounded-[2rem] px-6 pb-8 pt-6"
      >
        <div aria-hidden="true" className="pointer-events-none absolute inset-0 bg-[radial-gradient(55%_65%_at_50%_42%,color-mix(in_srgb,var(--drop-tint)_16%,transparent),transparent)]" />
        <div className="relative flex items-start justify-between gap-3">
          <div>
            <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">Meeting with {report.assistantName}</p>
            <h2 className="mt-1 text-xl">{report.businessName}</h2>
          </div>
          <div className="relative flex items-center gap-1">
            <button type="button" onClick={() => setShowTranscript((v) => !v)} aria-pressed={showTranscript} title="Show the conversation" className="rounded-full p-2.5 text-ink/60 hover:bg-white/70 hover:text-ink">
              <MessageSquareText className="size-4" />
            </button>
            <button type="button" onClick={() => setCustomizing((v) => !v)} aria-pressed={customizing} title="Customize the drop" className="rounded-full p-2.5 text-ink/60 hover:bg-white/70 hover:text-ink">
              <Palette className="size-4" />
            </button>
            {customizing && (
              <div className="absolute right-0 top-12 z-20">
                <DropCustomizer style={dropStyle} onChange={setDropStyle} onClose={() => setCustomizing(false)} />
              </div>
            )}
          </div>
        </div>

        <div className="relative flex flex-col items-center pt-4">
          <button
            type="button"
            onClick={!live ? start : status === "speaking" ? interrupt : undefined}
            aria-label={!live ? "Start a call" : status === "speaking" ? "Let me speak" : "Your AI"}
            className="relative flex items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring"
            style={{ width: 236, height: 236, ...dropGlow(dropStyle) }}
          >
            {(!live || status === "speaking" || status === "listening" || status === "recording") && (
              <>
                <span className="drop-ripple" />
                <span className="drop-ripple [animation-delay:1.2s]" />
              </>
            )}
            <span ref={drop} className="water-drop" style={{ width: 200, height: 200 }} data-state={dropState} />
          </button>

          <p className="mt-6 font-mono text-[11px] uppercase tracking-[0.08em] text-ink/55" role="status" aria-live="polite">
            {status === "thinking" ? <span className="inline-flex items-center gap-2"><Loader2 className="size-3 animate-spin" /> Thinking</span> : STATUS_LABEL[status]}
          </p>
          {interim && <p className="mt-2 max-w-lg text-center text-sm text-ink/60">{interim}</p>}

          <div className="mt-6 flex flex-wrap items-center justify-center gap-2">
            {!live ? (
              <button type="button" onClick={start} className={cn(pill, "bg-ink px-7 text-white hover:bg-ink/90")}>
                <Phone className="size-4" />
                {status === "ended" ? "Start a new call" : "Start a call"}
              </button>
            ) : (
              <>
                {handsFree ? (
                  <button type="button" onClick={toggleMute} aria-pressed={muted} className={lightPill}>
                    {muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
                    {muted ? "Unmute" : "Mute"}
                  </button>
                ) : (
                  <button type="button" onClick={toggleRecording} disabled={status === "thinking"} className={lightPill}>
                    <Mic className="size-4" />
                    {status === "recording" ? "Send" : "Talk"}
                  </button>
                )}
                {status === "speaking" && (
                  <button type="button" onClick={interrupt} className={lightPill}>
                    <SkipForward className="size-4" /> Let me speak
                  </button>
                )}
                <button type="button" onClick={end} className={cn(pill, "bg-danger text-white hover:bg-danger/90")}>
                  <PhoneOff className="size-4" /> End
                </button>
              </>
            )}
          </div>
          {error && <p role="alert" className="mt-4 max-w-md text-center text-sm text-danger">{error}</p>}
        </div>

        {/* The conversation, light, only when they want it */}
        {showTranscript && (
          <div className="relative mx-auto mt-8 max-w-2xl">
            <div ref={scroller} className="max-h-80 space-y-3 overflow-y-auto rounded-2xl border border-black/5 bg-white/70 p-4" aria-live="polite">
              {turns.length === 0 && !interim && (
                <p className="text-center text-sm text-muted-foreground">Your AI opens with a briefing on the report, then you talk it through together.</p>
              )}
              {turns.map((turn) => (
                <div key={turn.id} className={cn("flex", turn.role === "you" ? "justify-end" : "justify-start")}>
                  <p className={cn(
                    "max-w-[85%] whitespace-pre-line rounded-2xl px-4 py-2.5 text-sm leading-6",
                    turn.role === "you" ? "bg-[color-mix(in_srgb,var(--drop-tint)_22%,white)] text-ink" : "border border-black/5 bg-white text-ink/90"
                  )}>
                    {turn.role === "ai" ? speakable(turn.text) : turn.text}
                  </p>
                </div>
              ))}
            </div>
            <form onSubmit={submitTyped} className="mt-3 flex gap-2">
              <label htmlFor="meeting-input" className="sr-only">Type to your AI</label>
              <input
                id="meeting-input"
                value={typed}
                onChange={(e) => setTyped(e.target.value)}
                disabled={!live}
                maxLength={4000}
                placeholder={live ? "Or type here…" : "Start the call to talk or type"}
                className="h-11 flex-1 rounded-full border border-black/10 bg-white px-5 text-sm text-ink outline-none placeholder:text-ink/35 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
              />
              <button type="submit" disabled={!live || !typed.trim()} aria-label="Send" className="flex size-11 items-center justify-center rounded-full bg-ink text-white disabled:opacity-40">
                <Send className="size-4" />
              </button>
            </form>
          </div>
        )}
      </section>

      {/* The agenda: the report, one tap to talk each part through */}
      <section aria-labelledby="report-heading" className="glass rounded-[1.75rem] p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id="report-heading" className="text-base font-semibold">Agenda</h3>
          <p className="font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground">
            Last 14 days{report.demo ? " · demo figures" : ""} · {live ? "tap a topic to talk it through" : "start the call, then tap a topic"}
          </p>
        </div>
        <ol className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {report.topics.map((t, index) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => discuss(t.id, t.ask)}
                aria-disabled={!live}
                className={cn(
                  "flex h-full w-full flex-col items-stretch justify-start rounded-2xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  topic === t.id ? "border-[color-mix(in_srgb,var(--drop-tint,#7cc4ff)_60%,transparent)] bg-white shadow-sm" : "border-white/70 bg-white/50 hover:bg-white/80",
                  !live && "cursor-default"
                )}
              >
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">0{index + 1}</span>
                  <span className="font-heading text-sm">{t.title}</span>
                </div>
                {t.figures.length > 0 && (
                  <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
                    {t.figures.map((f) => (
                      <div key={f.label}>
                        <dt className="text-[11px] text-muted-foreground">{f.label}</dt>
                        <dd className="text-base font-semibold tracking-tight">{f.value}</dd>
                        {f.note && <dd className="text-[10px] leading-4 text-muted-foreground">{f.note}</dd>}
                      </div>
                    ))}
                  </dl>
                )}
              </button>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
