"use client";

import Link from "next/link";
import { FormEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, FileText, Loader2, Mic, MicOff, RotateCcw, Send, SkipForward, Volume2, VolumeX, X } from "lucide-react";
import type { AssistantCard, AssistantMode, AssistantPending } from "@/lib/assistant/types";
import { cn } from "@/lib/utils";

type Turn = { id: number; role: "you" | "ai"; text: string; cards?: AssistantCard[] };
type Status = "idle" | "thinking" | "speaking" | "listening" | "recording";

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
    .trim();
}

function playClip(player: HTMLAudioElement, url: string, onDone: () => void) {
  player.src = url;
  player.onended = () => { URL.revokeObjectURL(url); onDone(); };
  return player.play();
}

const YES = /^(yes|yeah|yep|yup|sure|ok(ay)?|confirm(ed)?|go ahead|do it|please do|correct)\b/i;
const NO = /^(no|nope|cancel|stop|don'?t|wait|hold on|never ?mind)\b/i;

const historyOf = (turns: Turn[]) =>
  turns.map((t) => ({ role: t.role === "you" ? "user" : "assistant", content: t.text }));

const LABEL: Record<Status, string> = {
  idle: "Type or tap the mic",
  thinking: "Thinking",
  speaking: "Speaking",
  listening: "Listening",
  recording: "Recording, tap the mic to send",
};

/**
 * The orb in the corner of every dashboard page. Click it and talk: a client
 * gets their Business AI (updates, records, tasks in their own business);
 * the Auvryx admin gets the platform operations AI. Tasks are only carried
 * out after the user confirms, by tapping or by saying yes.
 */
export function AssistantOrb({ mode, firstName }: { mode: AssistantMode; firstName: string }) {
  const handsFree = useSyncExternalStore(noSubscribe, () => Boolean(recognitionCtor()), () => true);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<Status>("idle");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState<AssistantPending | null>(null);
  const [interim, setInterim] = useState("");
  const [typed, setTyped] = useState("");
  const [voiceOn, setVoiceOn] = useState(true);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");

  const generation = useRef(0);
  const audio = useRef<HTMLAudioElement | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const turnId = useRef(0);
  const turnsRef = useRef<Turn[]>([]);
  const pendingRef = useRef<AssistantPending | null>(null);
  const mutedRef = useRef(false);
  const voiceRef = useRef(true);
  const scroller = useRef<HTMLDivElement>(null);
  const askRef = useRef<(text: string) => void>(() => {});
  const listenRef = useRef<() => void>(() => {});

  useEffect(() => { turnsRef.current = turns; }, [turns]);
  useEffect(() => { pendingRef.current = pending; }, [pending]);
  useEffect(() => { mutedRef.current = muted; }, [muted]);
  useEffect(() => { voiceRef.current = voiceOn; }, [voiceOn]);
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [turns, interim, pending]);

  const title = mode === "admin" ? "Operations AI" : "Your Business AI";

  const addTurn = (turn: Omit<Turn, "id">) => {
    const next = [...turnsRef.current, { ...turn, id: (turnId.current += 1) }];
    turnsRef.current = next;
    setTurns(next);
  };

  const stopVoices = useCallback(() => {
    try { recognition.current?.abort(); } catch {}
    recognition.current = null;
    if (recorder.current?.state === "recording") recorder.current.stop();
    audio.current?.pause();
    window.speechSynthesis?.cancel();
    setInterim("");
  }, []);

  const listen = useCallback(() => {
    const gen = generation.current;
    if (!voiceRef.current || mutedRef.current) { setStatus("idle"); return; }
    const Ctor = recognitionCtor();
    if (!Ctor) { setStatus("idle"); return; }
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
        mutedRef.current = true;
        setMuted(true);
        setError("Microphone access is blocked. Allow it in your browser, or type below.");
      }
    };
    rec.onend = () => {
      if (gen !== generation.current || recognition.current !== rec) return;
      recognition.current = null;
      setInterim("");
      if (heard.trim()) askRef.current(heard.trim());
      else if (!mutedRef.current && voiceRef.current) listenRef.current();
      else setStatus("idle");
    };
    recognition.current = rec;
    setStatus("listening");
    try { rec.start(); } catch { /* already started */ }
  }, []);
  useEffect(() => { listenRef.current = listen; }, [listen]);

  const speak = useCallback(async (text: string) => {
    const gen = generation.current;
    const done = () => { if (gen === generation.current) listen(); };
    if (!voiceRef.current) { setStatus("idle"); return; }
    setStatus("speaking");
    const words = speakable(text);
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
      if (!("speechSynthesis" in window)) return done();
      const utterance = new SpeechSynthesisUtterance(words);
      utterance.rate = 1.02;
      utterance.onend = done;
      utterance.onerror = done;
      window.speechSynthesis.speak(utterance);
    }
  }, [listen]);


  const call = useCallback(async (payload: Record<string, unknown>) => {
    const gen = generation.current;
    setStatus("thinking");
    setError("");
    try {
      const response = await fetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ voice: voiceRef.current, ...payload }),
      });
      const data = (await response.json()) as { reply?: string; cards?: AssistantCard[]; pending?: AssistantPending; error?: string };
      if (!response.ok || !data.reply) throw new Error(data.error || "Your AI could not answer just now.");
      if (gen !== generation.current) return;
      addTurn({ role: "ai", text: data.reply, cards: data.cards?.length ? data.cards : undefined });
      setPending(data.pending ?? null);
      pendingRef.current = data.pending ?? null;
      await speak(data.reply);
    } catch (caught) {
      if (gen !== generation.current) return;
      setError(caught instanceof Error ? caught.message : "Your AI could not answer just now.");
      setStatus("idle");
    }
  }, [speak]);

  const confirmTask = useCallback(() => {
    const task = pendingRef.current;
    if (!task) return;
    generation.current += 1;
    stopVoices();
    setPending(null);
    pendingRef.current = null;
    addTurn({ role: "you", text: "Yes, go ahead." });
    void call({ confirm: task.token, messages: historyOf(turnsRef.current) });
  }, [call, stopVoices]);

  const cancelTask = useCallback(() => {
    generation.current += 1;
    stopVoices();
    setPending(null);
    pendingRef.current = null;
    addTurn({ role: "you", text: "No, cancel that." });
    addTurn({ role: "ai", text: "Okay, I've cancelled it. Nothing was changed." });
    void speak("Okay, I've cancelled it. Nothing was changed.");
  }, [speak, stopVoices]);

  const ask = useCallback((text: string) => {
    const clean = text.trim();
    if (!clean) return;
    if (pendingRef.current) {
      if (YES.test(clean)) return confirmTask();
      if (NO.test(clean)) return cancelTask();
      setPending(null); // they moved on: the proposed task is dropped
      pendingRef.current = null;
    }
    generation.current += 1;
    stopVoices();
    addTurn({ role: "you", text: clean });
    void call({ messages: historyOf(turnsRef.current) });
  }, [call, cancelTask, confirmTask, stopVoices]);
  useEffect(() => { askRef.current = ask; }, [ask]);

  function openOrb() {
    setOpen(true);
    // Created inside the click so browsers allow the AI's voice to play.
    audio.current ??= new Audio();
    if (!turnsRef.current.length) {
      generation.current += 1;
      void call({ opening: true, messages: [] });
    } else {
      listen();
    }
  }

  function closeOrb() {
    generation.current += 1;
    stopVoices();
    setStatus("idle");
    setOpen(false);
  }

  function restart() {
    generation.current += 1;
    stopVoices();
    turnsRef.current = [];
    setTurns([]);
    setPending(null);
    pendingRef.current = null;
    setError("");
    void call({ opening: true, messages: [] });
  }

  function toggleVoice() {
    const next = !voiceOn;
    setVoiceOn(next);
    voiceRef.current = next;
    if (!next) { generation.current += 1; stopVoices(); setStatus("idle"); }
    else listen();
  }

  function interrupt() {
    generation.current += 1;
    stopVoices();
    listen();
  }

  async function micPressed() {
    if (handsFree) {
      const next = !muted;
      setMuted(next);
      mutedRef.current = next;
      if (next) { try { recognition.current?.abort(); } catch {} recognition.current = null; setInterim(""); setStatus("idle"); }
      else { if (!voiceRef.current) { setVoiceOn(true); voiceRef.current = true; } listen(); }
      return;
    }
    // Push-to-talk for browsers without speech recognition (e.g. Firefox).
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
        else { setError(data.error || "I didn't catch that. Try again or type it."); setStatus("idle"); }
      };
      recorder.current = rec;
      rec.start();
      setStatus("recording");
    } catch {
      setError("Microphone access is blocked. Allow it in your browser, or type below.");
    }
  }

  function submitTyped(event: FormEvent) {
    event.preventDefault();
    ask(typed);
    setTyped("");
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeOrb(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useEffect(() => () => { generation.current += 1; stopVoices(); }, [stopVoices]);

  const live = status === "listening" || status === "speaking" || status === "recording";

  return (
    <>
      {/* The orb */}
      {!open && (
        <button
          type="button"
          onClick={openOrb}
          aria-label={`Talk to ${title.toLowerCase()}`}
          title={`Talk to ${title.toLowerCase()}`}
          className="group fixed bottom-[5.5rem] right-4 z-50 flex items-center gap-3 lg:bottom-6 lg:right-6"
        >
          <span className="pointer-events-none hidden rounded-full bg-ink/85 px-3 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg backdrop-blur transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100 sm:block">
            {mode === "admin" ? "Ask the operations AI" : `Hi ${firstName || "there"}, talk to me`}
          </span>
          <span className="relative flex size-16 items-center justify-center">
            <span className="motion-safe-anim absolute inset-0 rounded-full border border-signal/50 [animation:ring-out_2.4s_ease-out_infinite]" aria-hidden="true" />
            <span className="liquid-orb size-14 transition-transform duration-300 group-hover:scale-110 group-focus-visible:scale-110" data-state="idle" aria-hidden="true" />
          </span>
        </button>
      )}

      {/* The conversation */}
      {open && (
        <section
          role="dialog"
          aria-label={title}
          className="glass-dark fixed inset-2 z-50 flex flex-col overflow-hidden rounded-[1.75rem] text-white shadow-2xl sm:inset-auto sm:bottom-6 sm:right-6 sm:h-[min(42rem,calc(100vh-3rem))] sm:w-[26rem]"
        >
          <header className="flex items-center gap-2 border-b border-white/10 px-4 py-3">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold">{title}</p>
              <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-white/50">
                {mode === "admin" ? "All clients · tasks need your OK" : "Your business · tasks need your OK"}
              </p>
            </div>
            <button type="button" onClick={toggleVoice} aria-pressed={voiceOn} title={voiceOn ? "Voice on: replies are spoken" : "Voice off: text only"} className="rounded-full p-2 text-white/70 hover:bg-white/10 hover:text-white">
              {voiceOn ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
            </button>
            <button type="button" onClick={restart} title="New conversation" className="rounded-full p-2 text-white/70 hover:bg-white/10 hover:text-white">
              <RotateCcw className="size-4" />
            </button>
            <button type="button" onClick={closeOrb} title="Close" aria-label="Close" className="rounded-full p-2 text-white/70 hover:bg-white/10 hover:text-white">
              <X className="size-4" />
            </button>
          </header>

          <div className="relative flex flex-col items-center px-4 pb-3 pt-5">
            <div aria-hidden="true" className="absolute inset-x-0 top-0 h-40 bg-[radial-gradient(55%_60%_at_50%_30%,color-mix(in_srgb,var(--signal)_22%,transparent),transparent)]" />
            <div className="relative flex size-24 items-center justify-center">
              {live && (
                <>
                  <span className="motion-safe-anim absolute inset-0 rounded-full border border-signal/50 [animation:ring-out_1.8s_ease-out_infinite]" />
                  <span className="motion-safe-anim absolute inset-0 rounded-full border border-signal/30 [animation:ring-out_1.8s_ease-out_0.9s_infinite]" />
                </>
              )}
              <span
                className={cn("liquid-orb size-20 transition-transform duration-500", status === "speaking" && "scale-110")}
                data-state={status === "thinking" ? "thinking" : status === "speaking" ? "speaking" : "idle"}
              />
            </div>
            <p className="relative mt-3 font-mono text-[11px] uppercase tracking-[0.08em] text-white/55" role="status" aria-live="polite">
              {status === "thinking"
                ? <span className="inline-flex items-center gap-2"><Loader2 className="size-3 animate-spin" /> Thinking</span>
                : status === "idle" && voiceOn && handsFree && muted ? "Muted · tap the mic to talk" : LABEL[status]}
            </p>
            {status === "speaking" && (
              <button type="button" onClick={interrupt} className="relative mt-2 inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs text-white/80 hover:bg-white/15">
                <SkipForward className="size-3" /> Let me speak
              </button>
            )}
          </div>

          <div ref={scroller} className="flex-1 space-y-3 overflow-y-auto border-t border-white/10 px-4 py-4" aria-live="polite">
            {turns.map((turn) => (
              <div key={turn.id} className={cn("flex flex-col", turn.role === "you" ? "items-end" : "items-start")}>
                <p className={cn(
                  "max-w-[88%] whitespace-pre-line rounded-2xl px-3.5 py-2 text-sm leading-6",
                  turn.role === "you" ? "bg-signal text-signal-foreground" : "bg-white/[0.08] text-white/90"
                )}>
                  {turn.role === "ai" ? speakable(turn.text) : turn.text}
                </p>
                {turn.cards && (
                  <ul className="mt-2 w-full max-w-[88%] space-y-1.5">
                    {turn.cards.map((card, index) => (
                      <li key={`${card.title}-${index}`}>
                        <RecordCard card={card} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            {interim && (
              <div className="flex justify-end">
                <p className="max-w-[88%] rounded-2xl border border-dashed border-signal/50 px-3.5 py-2 text-sm text-white/70">{interim}</p>
              </div>
            )}
            {pending && (
              <div className="rounded-2xl border border-signal/40 bg-signal/10 p-3">
                <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-signal">Needs your OK</p>
                <p className="mt-1 text-sm leading-6 text-white/90">{pending.summary}</p>
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={confirmTask} className="liquid-glass-lime inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-sm font-semibold">
                    <Check className="size-4" /> Confirm
                  </button>
                  <button type="button" onClick={cancelTask} className="inline-flex h-9 items-center rounded-full bg-white/10 px-4 text-sm font-medium hover:bg-white/15">
                    Cancel
                  </button>
                </div>
                <p className="mt-2 text-[11px] text-white/45">Or just say &ldquo;yes&rdquo; or &ldquo;cancel&rdquo;.</p>
              </div>
            )}
            {error && <p role="alert" className="text-sm text-red-300">{error}</p>}
          </div>

          <form onSubmit={submitTyped} className="flex items-center gap-2 border-t border-white/10 p-3">
            <button
              type="button"
              onClick={micPressed}
              aria-pressed={handsFree ? !muted : status === "recording"}
              title={handsFree ? (muted ? "Unmute and talk" : "Mute") : status === "recording" ? "Send" : "Talk"}
              className={cn(
                "flex size-10 shrink-0 items-center justify-center rounded-full",
                (handsFree ? !muted && voiceOn : status === "recording") ? "liquid-glass-lime" : "bg-white/10 text-white/80 hover:bg-white/15"
              )}
            >
              {handsFree && (muted || !voiceOn) ? <MicOff className="size-4" /> : <Mic className="size-4" />}
            </button>
            <label htmlFor="assistant-input" className="sr-only">Message your AI</label>
            <input
              id="assistant-input"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              maxLength={4000}
              placeholder={mode === "admin" ? "Ask about any client…" : "Ask anything, or give me a task…"}
              className="h-10 min-w-0 flex-1 rounded-full border border-white/10 bg-white/[0.06] px-4 text-sm text-white outline-none placeholder:text-white/35 focus-visible:ring-2 focus-visible:ring-signal"
            />
            <button type="submit" disabled={!typed.trim() || status === "thinking"} aria-label="Send" className="liquid-glass-lime flex size-10 shrink-0 items-center justify-center rounded-full disabled:opacity-40">
              <Send className="size-4" />
            </button>
          </form>
        </section>
      )}
    </>
  );
}

function RecordCard({ card }: { card: AssistantCard }) {
  const body = (
    <span className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.05] px-3 py-2 text-left transition-colors hover:bg-white/[0.1]">
      <FileText className="size-4 shrink-0 text-signal" />
      <span className="min-w-0">
        <span className="block truncate text-sm text-white/90">{card.title}</span>
        {card.subtitle && <span className="block truncate text-xs text-white/50">{card.subtitle}</span>}
      </span>
    </span>
  );
  if (!card.href) return body;
  // PDFs open in a new tab so the conversation stays put.
  return card.href.startsWith("/api/")
    ? <a href={card.href} target="_blank" rel="noreferrer">{body}</a>
    : <Link href={card.href}>{body}</Link>;
}
