"use client";

import { FormEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Loader2, Mic, MicOff, PhoneOff, Send, SkipForward, Video } from "lucide-react";
import { cn } from "@/lib/utils";

export type MeetingReport = {
  businessName: string;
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

  const live = status !== "idle" && status !== "ended";
  const generation = useRef(0); // bumps on end/interrupt so stale callbacks stop
  const audio = useRef<HTMLAudioElement | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const mutedRef = useRef(muted);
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
    try { recognition.current?.abort(); } catch {}
    recognition.current = null;
    if (recorder.current?.state === "recording") recorder.current.stop();
    audio.current?.pause();
    window.speechSynthesis?.cancel();
    setInterim("");
  }, []);

  // Listen for the owner's next turn.
  const listen = useCallback(() => {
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

  // Say a reply out loud, then hand the floor back.
  const speak = useCallback(async (text: string) => {
    const gen = generation.current;
    const words = speakable(text);
    setStatus("speaking");
    const done = () => { if (gen === generation.current) listen(); };
    try {
      const response = await fetch("/api/tts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: words.slice(0, 4000) }),
      });
      if (!response.ok) throw new Error("no neural voice");
      const url = URL.createObjectURL(await response.blob());
      if (gen !== generation.current) return;
      audio.current ??= new Audio();
      await playClip(audio.current, url, done);
    } catch {
      // The browser's own voice: robotic, but the meeting keeps going.
      if (!("speechSynthesis" in window)) return done();
      const utterance = new SpeechSynthesisUtterance(words);
      utterance.rate = 1.02;
      utterance.onend = done;
      utterance.onerror = done;
      window.speechSynthesis.speak(utterance);
    }
  }, [listen]);

  const callStrategist = useCallback(async (payload: Record<string, unknown>) => {
    const gen = generation.current;
    setStatus("thinking");
    setError("");
    try {
      const response = await fetch("/api/strategist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ mode: "meeting", ...payload }),
      });
      const data = (await response.json()) as { reply?: string; error?: string };
      if (!response.ok || !data.reply) throw new Error(data.error || "Your AI could not answer just now.");
      if (gen !== generation.current) return;
      addTurn("ai", data.reply);
      await speak(data.reply);
    } catch (caught) {
      if (gen !== generation.current) return;
      setError(caught instanceof Error ? caught.message : "Your AI could not answer just now.");
      listen();
    }
  }, [listen, speak]);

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
    if (next) { try { recognition.current?.abort(); } catch {} recognition.current = null; setInterim(""); }
    else if (status === "listening") listen();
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

  return (
    <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.35fr)]">
      {/* The report on the table */}
      <section aria-labelledby="report-heading" className="glass rounded-[1.75rem] p-6">
        <p className="font-mono text-xs uppercase tracking-[0.08em] text-muted-foreground">
          Report · last 14 days{report.demo ? " · demo figures" : ""}
        </p>
        <h2 id="report-heading" className="mt-2 text-2xl">{report.businessName}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {live ? "Tap a topic to talk it through." : "Start the meeting, then tap a topic to talk it through."}
        </p>
        <ol className="mt-6 space-y-3">
          {report.topics.map((t, index) => (
            <li key={t.id}>
              <button
                type="button"
                onClick={() => discuss(t.id, t.ask)}
                aria-disabled={!live}
                className={cn(
                  "w-full rounded-2xl border p-4 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                  topic === t.id ? "border-ink bg-ink text-white" : "border-white/70 bg-white/50 hover:bg-white/80",
                  !live && "cursor-default"
                )}
              >
                <div className="flex items-center gap-3">
                  <span className={cn("font-mono text-xs", topic === t.id ? "text-signal" : "text-muted-foreground")}>
                    0{index + 1}
                  </span>
                  <span className="font-heading text-base">{t.title}</span>
                </div>
                {t.figures.length > 0 && (
                  <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 sm:grid-cols-4 xl:grid-cols-2 2xl:grid-cols-4">
                    {t.figures.map((f) => (
                      <div key={f.label}>
                        <dt className={cn("text-xs", topic === t.id ? "text-white/60" : "text-muted-foreground")}>{f.label}</dt>
                        <dd className="text-lg font-semibold tracking-tight">{f.value}</dd>
                        {f.note && <dd className={cn("text-[11px] leading-4", topic === t.id ? "text-white/50" : "text-muted-foreground")}>{f.note}</dd>}
                      </div>
                    ))}
                  </dl>
                )}
              </button>
            </li>
          ))}
        </ol>
      </section>

      {/* The meeting */}
      <section aria-label="Meeting with your Business AI" className="glass-dark flex min-h-[38rem] flex-col overflow-hidden rounded-[1.75rem] text-white">
        <div className="relative flex flex-col items-center px-6 pb-6 pt-10">
          <div aria-hidden="true" className="absolute inset-x-0 top-0 h-64 bg-[radial-gradient(60%_60%_at_50%_30%,color-mix(in_srgb,var(--signal)_22%,transparent),transparent)]" />
          <div className="relative flex size-40 items-center justify-center">
            {(status === "speaking" || status === "listening" || status === "recording") && (
              <>
                <span className="motion-safe-anim absolute inset-0 rounded-full border border-signal/50 [animation:ring-out_1.8s_ease-out_infinite]" />
                <span className="motion-safe-anim absolute inset-0 rounded-full border border-signal/30 [animation:ring-out_1.8s_ease-out_0.9s_infinite]" />
              </>
            )}
            <div
              className={cn(
                "voice-orb motion-safe-anim size-32 rounded-full transition-transform duration-500",
                status === "speaking" && "scale-110",
                status === "thinking" && "[animation:orb-float_2.4s_ease-in-out_infinite]"
              )}
            />
          </div>
          <p className="relative mt-6 font-mono text-xs uppercase tracking-[0.08em] text-white/55" role="status" aria-live="polite">
            {status === "thinking" ? <span className="inline-flex items-center gap-2"><Loader2 className="size-3 animate-spin" /> Thinking</span> : STATUS_LABEL[status]}
          </p>

          <div className="relative mt-6 flex flex-wrap items-center justify-center gap-2">
            {!live ? (
              <button type="button" onClick={start} className="liquid-glass-lime inline-flex h-12 items-center gap-2 rounded-full px-7 text-sm font-semibold">
                <Video className="size-4" />
                {status === "ended" ? "Start a new meeting" : "Start meeting"}
              </button>
            ) : (
              <>
                {handsFree ? (
                  <button type="button" onClick={toggleMute} aria-pressed={muted} className="liquid-glass-dark inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold">
                    {muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
                    {muted ? "Unmute" : "Mute"}
                  </button>
                ) : (
                  <button type="button" onClick={toggleRecording} disabled={status === "thinking"} className="liquid-glass-lime inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold disabled:opacity-50">
                    <Mic className="size-4" />
                    {status === "recording" ? "Send" : "Talk"}
                  </button>
                )}
                {status === "speaking" && (
                  <button type="button" onClick={interrupt} className="liquid-glass-dark inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold">
                    <SkipForward className="size-4" /> Let me speak
                  </button>
                )}
                <button type="button" onClick={end} className="liquid-glass-dark inline-flex h-11 items-center gap-2 rounded-full px-5 text-sm font-semibold !bg-danger !bg-none">
                  <PhoneOff className="size-4" /> End
                </button>
              </>
            )}
          </div>
          {error && <p role="alert" className="relative mt-4 max-w-md text-center text-sm text-red-300">{error}</p>}
        </div>

        <div ref={scroller} className="flex-1 space-y-3 overflow-y-auto border-t border-white/10 px-6 py-5" aria-live="polite">
          {turns.length === 0 && !interim && (
            <p className="text-center text-sm text-white/45">
              Your AI opens with a briefing on the report, then you talk it through together.
            </p>
          )}
          {turns.map((turn) => (
            <div key={turn.id} className={cn("flex", turn.role === "you" ? "justify-end" : "justify-start")}>
              <p className={cn(
                "max-w-[85%] whitespace-pre-line rounded-2xl px-4 py-2.5 text-sm leading-6",
                turn.role === "you" ? "bg-signal text-signal-foreground" : "bg-white/[0.08] text-white/90"
              )}>
                {turn.role === "ai" ? speakable(turn.text) : turn.text}
              </p>
            </div>
          ))}
          {interim && (
            <div className="flex justify-end">
              <p className="max-w-[85%] rounded-2xl border border-dashed border-signal/50 px-4 py-2.5 text-sm text-white/70">{interim}</p>
            </div>
          )}
        </div>

        <form onSubmit={submitTyped} className="flex gap-2 border-t border-white/10 p-3">
          <label htmlFor="meeting-input" className="sr-only">Type to your AI</label>
          <input
            id="meeting-input"
            value={typed}
            onChange={(e) => setTyped(e.target.value)}
            disabled={!live}
            maxLength={4000}
            placeholder={live ? "Or type here…" : "Start the meeting to talk or type"}
            className="h-11 flex-1 rounded-full border border-white/10 bg-white/[0.06] px-5 text-sm text-white outline-none placeholder:text-white/35 focus-visible:ring-2 focus-visible:ring-signal disabled:opacity-50"
          />
          <button type="submit" disabled={!live || !typed.trim()} aria-label="Send" className="liquid-glass-lime flex size-11 items-center justify-center rounded-full disabled:opacity-40">
            <Send className="size-4" />
          </button>
        </form>
      </section>
    </div>
  );
}
