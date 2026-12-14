"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { createPortal } from "react-dom";
import { FormEvent, useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Check, Download, ExternalLink, FileSpreadsheet, FileText, Loader2, MessageSquareText, Palette, Mic, MicOff, Minimize2, RotateCcw, Send, Volume2, VolumeX, X } from "lucide-react";
import type { AssistantCard, AssistantMode, AssistantPending } from "@/lib/assistant/types";
import { isUserSpeech, quickInterjection, taskReply, unfinished, fillerOnly, correctionHint } from "@/lib/voice/turn-taking";
import { explicitStyle, speechSpeed, type ConversationStyle } from "@/lib/conversation-style";
import { invitesGuest, aside } from "@/lib/assistant/voice-conversation";
import { LiveVoice, phraseEnd, spokenText, type VoiceSession } from "@/lib/assistant/live-voice";
import { apiFetch } from "@/lib/assistant/client-auth";
import { ConversationController, voiceAction } from "@/lib/assistant/conversation-controller";
import { RealtimeDrop } from "@/lib/assistant/realtime";
import { Ears, type Heard } from "@/lib/assistant/ears";
import { playThroughCallAudio } from "@/lib/assistant/echo-route";
import type { UiAction } from "@/lib/assistant/ui-tools";
import { DropCustomizer, dropGlow, dropSizes, dropVars, useDropStyle, useSharedVoice, type DropStyle } from "./drop-style";

const floatSizeFor = (style: DropStyle) => dropSizes(style)[0] + 8;
import { cn } from "@/lib/utils";

/** A file the AI handed over in the conversation: open it, download it, or both. */
type FileLink = { title: string; href: string; preview: boolean };
type Turn = {
  id: number; nativeId?: string; role: "you" | "ai"; text: string; cards?: AssistantCard[]; unclear?: string[]; files?: FileLink[];
  /** For the AI only: what was going on when they said it (e.g. they talked over it). */
  note?: string;
  partial?: boolean;
};
type Status = "idle" | "thinking" | "speaking" | "listening" | "recording";

/* ---- Minimal Web Speech API typings -------------------------------------- */
type RecognitionResult = { 0: { transcript: string }; isFinal: boolean };
type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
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

/**
 * On a client's own website, ask the drop's script on the page for what's on
 * screen (address, title, visible text). Nothing comes back if they turned it off.
 */
function readHostPage(signal: AbortSignal): Promise<{ url: string; title: string; text: string } | null> {
  if (window.parent === window) return Promise.resolve(null);
  return new Promise((resolve) => {
    const id = Math.random().toString(36).slice(2);
    const done = (page: { url: string; title: string; text: string } | null) => {
      signal.removeEventListener("abort", cancelled);
      window.removeEventListener("message", onMessage);
      clearTimeout(timer);
      resolve(page);
    };
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window.parent || event.data?.type !== "auvryx-page" || event.data.id !== id) return;
      const page = event.data.page;
      done(page && typeof page.url === "string" ? { url: String(page.url), title: String(page.title ?? ""), text: String(page.text ?? "") } : null);
    };
    const cancelled = () => done(null);
    const timer = setTimeout(cancelled, 600);
    signal.addEventListener("abort", cancelled, { once: true });
    window.addEventListener("message", onMessage);
    window.parent.postMessage({ type: "auvryx-page-read", id }, "*");
  });
}

/** Replies are read aloud: drop markdown so the voice does not say "asterisk". */
function speakable(text: string) {
  return text
    .replace(/```[\s\S]*?```/g, "")
    .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
    .replace(/[*_#>`|]+/g, "")
    .replace(/^\s*[-•]\s+/gm, "")
    .trim();
}

/** Last resort only: the most natural voice the browser has. */
function naturalBrowserVoice() {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  const english = voices.filter((v) => v.lang.startsWith("en"));
  return english.find((v) => /natural|neural|premium|enhanced/i.test(v.name))
    ?? english.find((v) => /google (uk|us) english|samantha|daniel|serena/i.test(v.name))
    ?? english[0];
}

async function fetchVoiceSession(url = "/api/assistant/voice", signal?: AbortSignal): Promise<VoiceSession | "unavailable" | null> {
  try {
    const response = await apiFetch(url, { method: "POST", signal });
    if (response.status === 503 || response.status === 403) return "unavailable";
    if (!response.ok) return null;
    return (await response.json()) as VoiceSession;
  } catch {
    return null;
  }
}

const pick = (lines: string[]) => lines[Math.floor(Math.random() * lines.length)];

function greeting(firstName: string) {
  const name = firstName || "there";
  const hour = new Date().getHours();
  const part = hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
  return pick([
    `Hey ${name}, good ${part}. What are we working on today?`,
    `Hi ${name}. What can I do for you today?`,
    `Good ${part}, ${name}. How do you want to tackle today?`,
    `Hey ${name}. What's on your mind?`,
  ]);
}
const BACK = ["I'm here. Go ahead.", "I'm back. What's next?", "Yes, I'm listening."];

/** A new bot's orientation: the bot runs the meeting, on its own page. */
export type OrientationStage = {
  agentId: string;
  botName: string;
  business: string;
  /** They have started before: pick up where they left off. */
  resume: boolean;
  onEnd?: () => void;
};

function orientationGreeting(firstName: string, stage: OrientationStage) {
  const name = firstName || "there";
  if (stage.resume) {
    return `Welcome back, ${name}. Let's pick up where we left off. Is there anything about ${stage.business} you've been thinking about since we last spoke?`;
  }
  return `Hi ${name}, I'm ${stage.botName}, the new assistant for ${stage.business}. Before I start talking to your customers, I'd like to learn how the business works from you. In your own words, what does ${stage.business} do, and where do you want to take it?`;
}

function playClip(player: HTMLAudioElement, url: string, onDone: () => void) {
  player.src = url;
  player.onended = () => { URL.revokeObjectURL(url); onDone(); };
  return player.play();
}

/** Words the transcriber wasn't sure of go to the AI too, so it can ask rather than guess. */
const historyOf = (turns: Turn[]): { role: "user" | "assistant"; content: string }[] =>
  turns.filter((t) => t.text.trim()).map((t) => ({
    role: t.role === "you" ? "user" : "assistant",
    content: t.partial && t.role === "ai"
      ? "[Interrupted playback. Content may be unheard. Verify any missing facts before continuing. Never repeat a committed action.]"
      : [t.note, t.text, t.role === "you" ? correctionHint(t.text) : "", t.unclear?.length ? `[heard unclearly: ${t.unclear.join(", ")}]` : ""].filter(Boolean).join(" "),
  }));

/** Right after the AI speaks, whatever they say is a reply to it; after that, check first. */
const FOLLOW_UP_MS = 10_000;
/** How long a question from the AI stays open for an answer. */
const QUESTION_OPEN_MS = 45_000;
/** How long a pause waits for words before the AI carries on (a cough, a noise). */
const HOLD_MS = 2_500;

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
 * out after a verified confirmation.
 */
export function AssistantOrb({
  mode,
  firstName,
  assistantName,
  orientationOffer,
  embedded = false,
  conversationScope,
  stage,
}: {
  mode: AssistantMode;
  firstName: string;
  /** What the AI is called, e.g. Charlie. */
  assistantName?: string;
  /** Offered once at the start of a client's first Business AI conversation. */
  orientationOffer?: { href: string; botName: string };
  /** On a client's own dashboard (inside our iframe), not in Auvryx itself. */
  embedded?: boolean;
  conversationScope?: string;
  /** Run a bot's orientation meeting instead of the dashboard AI. */
  stage?: OrientationStage;
}) {
  const pathname = usePathname();
  const carryKey = conversationScope ? `auvryx.drop.carry.${conversationScope}` : "";
  const voiceUrl = stage ? `/api/assistant/voice?orientation=${encodeURIComponent(stage.agentId)}` : "/api/assistant/voice";
  const browserListens = useSyncExternalStore(noSubscribe, () => Boolean(recognitionCtor()), () => true);
  /** Live transcription (ElevenLabs) is running: always listening, in any browser. */
  const [earsOk, setEarsOk] = useState(false);
  const [flow] = useState(() => new ConversationController());
  const voiceOwner = useRef<SpeechSynthesisUtterance | null>(null);
  const clipAbort = useRef<AbortController | null>(null);
  const cancelClip = useRef<(() => void) | null>(null);
  const browserFragment = useRef("");
  const retry = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const native = useRef<RealtimeDrop | null>(null);
  const demoRef = useRef(false);
  const introducing = useRef(false);
  const startDemoRef = useRef<(intro: string) => void>(() => {});
  const [demo, setDemo] = useState(false);
  const [voicePath, setVoicePath] = useState<"Connecting" | "Live" | "Realtime" | "Backup voice" | "">("");
  const handsFree = browserListens || earsOk || Boolean(voicePath && voicePath !== "Backup voice");
  const router = useRouter();
  const [open, setOpen] = useState(false);
  /** The written transcript only shows when they ask for it. */
  const [transcript, setTranscript] = useState(false);
  /** In the browser (not server rendering): the drop can go straight onto the screen. */
  const onScreen = useSyncExternalStore(noSubscribe, () => true, () => false);
  // Back from opening another page of their site: pick the conversation up again.
  useEffect(() => {
    if (!embedded || !carryKey) return;
    try {
      const raw = sessionStorage.getItem(carryKey);
      sessionStorage.removeItem(carryKey);
      const carried = raw ? (JSON.parse(raw) as { at: number; turns: Turn[] }) : null;
      if (carried && Date.now() - carried.at < 120_000 && Array.isArray(carried.turns)) {
        turnsRef.current = carried.turns;
        turnId.current = Math.max(0, ...carried.turns.map((t) => t.id));
        queueMicrotask(() => setTurns(carried.turns));
      }
    } catch {}
  }, [embedded, carryKey]);
  /** The drop's look, chosen by the user. */
  const [dropStyle, setDropStyle] = useDropStyle();
  /** The business's one voice, kept the same on every device. */
  const sharedDefault = useSharedVoice();
  const [customizing, setCustomizing] = useState(false);
  /** The voice they picked in Customize (empty: the default voice). */
  const chosenVoice = useRef("");
  /** Their default voice (Jessica for clients, Charlie for the admin), from the voice token. */
  const defaultVoice = useRef("");
  useEffect(() => { chosenVoice.current = dropStyle.voiceId; }, [dropStyle.voiceId]);
  useEffect(() => { if (sharedDefault && !defaultVoice.current) defaultVoice.current = sharedDefault; }, [sharedDefault]);
  /** A document the AI has put on screen. */
  const [viewer, setViewer] = useState<{ href: string; title: string } | null>(null);
  /** On their own dashboard, Auvryx pages open in a new tab, from a link they tap. */
  const [linkOut, setLinkOut] = useState<{ href: string; label: string } | null>(null);
  const [status, setStatus] = useState<Status>("idle");
  const [turns, setTurns] = useState<Turn[]>([]);
  const [pending, setPending] = useState<AssistantPending | null>(null);
  const [interim, setInterim] = useState("");
  const [typed, setTyped] = useState("");
  const [voiceOn, setVoiceOn] = useState(true);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState("");
  const [activity, setActivity] = useState("");
  /** Shown briefly when it heard something it decided wasn't for it. */
  const [notForMe, setNotForMe] = useState(false);
  const notForMeTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** Background work that finished: told as soon as there's a natural moment. */
  const [news, setNews] = useState<{ id: string; text: string }[]>([]);
  const newsRef = useRef<{ id: string; text: string }[]>([]);
  const jobsRunning = useRef(false);
  /** How many of their messages the AI has already learned from. */
  const reflectedAt = useRef(0);
  const reflectRef = useRef<() => void>(() => {});
  /** The always-open microphone, and what it's listening for right now. */
  const ears = useRef<Ears | null>(null);
  const earsLive = useRef(false);
  const earMode = useRef<"turn" | "barge" | "off">("off");
  /** The AI paused because they started talking; it carries on if they don't. */
  const holding = useRef(false);
  const pausedClip = useRef(false);
  const pace = useRef<ConversationStyle["pace"]>(undefined);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  /** They spoke while the AI was still working out its reply: add to what they said. */
  const mergeNext = useRef(false);
  /** Working out what they meant by talking over it; more words may arrive meanwhile. */
  const judging = useRef<{ text: string; unclear: string[] } | null>(null);
  /** A new request made while it was busy: handled as soon as the current one is done. */
  const queued = useRef<{ text: string; unclear: string[] } | null>(null);
  /** When the AI last went quiet, and whether it ended on a question. */
  const quiet = useRef({ since: 0, asked: false });
  /** Deciding whether what they just said was meant for the AI. */
  const checking = useRef<{ text: string; unclear: string[] } | null>(null);
  const earsRef = useRef<{ voice: () => void; partial: (text: string) => void; heard: (heard: Heard) => void }>({
    voice: () => {}, partial: () => {}, heard: () => {},
  });
  const announceRef = useRef<() => void>(() => {});

  const dispose = useRef<() => void>(() => {});
  const audio = useRef<HTMLAudioElement | null>(null);
  const recognition = useRef<Recognition | null>(null);
  const recorder = useRef<MediaRecorder | null>(null);
  const turnId = useRef(0);
  const turnsRef = useRef<Turn[]>([]);
  const operations = useRef(new Map<number, string>());
  const pendingRef = useRef<AssistantPending | null>(null);
  const mutedRef = useRef(false);
  const voiceRef = useRef(true);
  const scroller = useRef<HTMLDivElement>(null);
  const askRef = useRef<(text: string, unclear?: string[], note?: string) => void>(() => {});
  const listenRef = useRef<(mode?: "turn" | "barge") => void>(() => {});
  /** What the AI is saying right now, to tell its echo from the person. */
  const aiSaying = useRef("");
  /** Set while a cut-in listener runs during the AI's turn; calling it hands the mic to the person. */
  const bargeClaim = useRef<(() => void) | null>(null);
  const cutInRef = useRef<() => void>(() => {});
  /** Web Audio: the voice plays through here, and the drop moves with it. */
  const audioCtx = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const clipRouted = useRef(false);
  /** The voice goes out as call audio so the microphone's echo cancelling removes it. */
  const callAudio = useRef<(() => void) | null | "starting">(null);
  /** Recent loudness of the AI's voice, for telling it apart from the person. */
  const outPeak = useRef(0);
  const outSamples = useRef<Float32Array | null>(null);
  /** The live ElevenLabs voice for the current reply. */
  const live = useRef<LiveVoice | null>(null);
  /** The next voice token, fetched ahead so speech never waits for one. */
  const voiceSession = useRef<{ at: number; promise: Promise<VoiceSession | "unavailable" | null> } | null>(null);
  const liveAvailable = useRef(true);
  const drop = useRef<HTMLSpanElement>(null);
  const statusRef = useRef<Status>("idle");
  /** Set when they say goodbye: close once the AI has finished speaking. */
  const ending = useRef(false);
  const uiRef = useRef<(action: UiAction) => void>(() => {});
  const closeRef = useRef<() => void>(() => {});
  /** Whether the neural voice is available; falls back to the browser's. */
  const neural = useRef(true);
  /** Clips waiting to be spoken, for the current turn only. */
  const speech = useRef({ gen: -1, queue: [] as Promise<() => Promise<void>>[], running: false, finished: false });
  /** The request in flight, cancelled when the user interrupts. */
  const abort = useRef<AbortController | null>(null);
  const orientationOfferPending = useRef(false);

  useEffect(() => { turnsRef.current = turns; }, [turns]);
  useEffect(() => { pendingRef.current = pending; }, [pending]);
  useEffect(() => { mutedRef.current = muted; }, [muted]);
  useEffect(() => { voiceRef.current = voiceOn; }, [voiceOn]);
  useEffect(() => { statusRef.current = status; }, [status]);
  // Opening or closing the chat is part of the conversation: what they say next is for the AI.
  useEffect(() => { quiet.current = { ...quiet.current, since: Date.now() }; }, [transcript]);
  useEffect(() => {
    scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" });
  }, [turns, interim, pending]);

  const title = assistantName || (mode === "admin" ? "Operations AI" : "Your Business AI");
  const talkTo = assistantName ? `Talk to ${assistantName}` : `Talk to ${title.toLowerCase()}`;

  const addTurn = (turn: Omit<Turn, "id">) => {
    const next = [...turnsRef.current, { ...turn, id: (turnId.current += 1) }];
    turnsRef.current = next;
    setTurns(next);
  };

  const stopPlayback = useCallback(() => {
    clearTimeout(holdTimer.current);
    holding.current = pausedClip.current = false;
    live.current?.stop();
    live.current = null;
    speech.current = { gen: -1, queue: [], running: false, finished: false };
    clipAbort.current?.abort();
    clipAbort.current = null;
    audio.current?.pause();
    cancelClip.current?.();
    if (voiceOwner.current) {
      window.speechSynthesis?.cancel();
      voiceOwner.current = null;
    }
    if (flow.active && audioCtx.current?.state === "suspended") void audioCtx.current.resume();
  }, [flow]);

  const stopVoices = useCallback(() => {
    judging.current = null;
    checking.current = null;
    flow.cancel(retry.current);
    browserFragment.current = "";
    const rec = recognition.current;
    recognition.current = null;
    if (rec) {
      rec.onend = rec.onresult = rec.onerror = null;
      try { rec.abort(); } catch { /* already stopped */ }
    }
    bargeClaim.current = null;
    const recording = recorder.current;
    recorder.current = null;
    if (recording) {
      recording.onstop = recording.ondataavailable = null;
      if (recording.state === "recording") recording.stop();
      recording.stream.getTracks().forEach(track => track.stop());
    }
    abort.current?.abort();
    abort.current = null;
    stopPlayback();
    setInterim("");
  }, [flow, stopPlayback]);

  /**
   * Listen for the person. "turn": it's their turn to talk. "barge": the AI
   * is talking, and if the person starts speaking the AI stops and listens.
   */
  const listen = useCallback((mode: "turn" | "barge" = "turn") => {
    if (!flow.active || native.current || demoRef.current) return;
    if (earsLive.current) {
      // The microphone is always open; this just says whose turn it is.
      if (mode === "turn") {
        if (ending.current) { ending.current = false; closeRef.current(); return; }
        earMode.current = "turn";
        const next = queued.current;
        if (next) {
          queued.current = null;
          askRef.current(next.text, next.unclear, "[They asked this while you were busy with the previous request. Turn to it now.]");
          return;
        }
        const last = [...turnsRef.current].reverse().find((t) => t.role === "ai")?.text.trim() ?? "";
        quiet.current = { since: Date.now(), asked: last.endsWith("?") };
        if (!mutedRef.current && voiceRef.current) setStatus("listening");
        else setStatus("idle");
      } else {
        earMode.current = "barge";
      }
      return;
    }
    if (mode === "turn") {
      if (ending.current) { ending.current = false; closeRef.current(); return; }
      // Already listening while the AI spoke: that listener becomes their turn.
      if (bargeClaim.current) { bargeClaim.current(); return; }
    }
    if (!voiceRef.current || mutedRef.current) { if (mode === "turn") setStatus("idle"); return; }
    const Ctor = recognitionCtor();
    if (!Ctor) { if (mode === "turn") setStatus("idle"); return; }
    if (recognition.current) return;
    const rec = new Ctor();
    flow.mark("connected", "Browser");
    rec.lang = /^(sn|en)(-|$)/i.test(navigator.language) ? navigator.language : "en-ZW";
    rec.continuous = true;
    rec.interimResults = true;
    let claimed = mode === "turn";
    let heard = browserFragment.current;
    browserFragment.current = "";
    const utterance = crypto.randomUUID();
    let echo = 0; // what was heard before they cut in is the AI's own voice
    let latest = heard;
    let tentative = false;
    const pause = retry;
    // cutIn: their words are already in what was heard, so keep them.
    // Otherwise the AI just finished: everything heard so far was its echo.
    const claim = (cutIn = false) => {
      claimed = true;
      if (!cutIn) echo = heard.length;
      if (bargeClaim.current === claim) bargeClaim.current = null;
      setStatus("listening");
    };
    if (!claimed) bargeClaim.current = claim;

    rec.onresult = (event) => {
      if (rec !== recognition.current || !flow.active) return;
      let partial = "";
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const result = event.results[i];
        if (result.isFinal) heard += " " + result[0].transcript;
        else partial += result[0].transcript;
      }
      if (!claimed) {
        const candidate = heard.slice(echo) + partial;
        if (quickInterjection(candidate) === "resume" || !isUserSpeech(candidate, aiSaying.current)) {
          echo = heard.length; // it was the AI's own voice; forget it
          return;
        }
        // They started talking over the AI: stop it and hear them out.
        cutInRef.current();
        claim(true);
      }
      tentative = Boolean(partial);
      latest = [heard.slice(echo), partial].join(" ").trim();
      setInterim(latest);
      if (latest) flow.revise(utterance, latest, unfinished(latest));
      // Answer as soon as they pause, not when the browser decides they've stopped.
      flow.cancel(pause.current);
      if (latest) pause.current = flow.later(finish, flow.delay(latest));
    };
    // They've paused: answer now rather than waiting for the browser to wind
    // the microphone down (which can add half a second).
    let answered = false;
    const finish = () => {
      if (answered || recognition.current !== rec || !latest) return;
      if (tentative && voiceAction({ source: "user", final: true, text: latest, name: assistantName })) return;
      answered = true;
      recognition.current = null;
      if (bargeClaim.current === claim) bargeClaim.current = null;
      setInterim("");
      try { rec.abort(); } catch {}
      if (fillerOnly(latest)) { listenRef.current(); return; }
      askRef.current(latest, tentative && pendingRef.current ? [latest] : []);
    };
    rec.onerror = (event) => {
      if (recognition.current !== rec) return;
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        mutedRef.current = true;
        setMuted(true);
        setError("Microphone access is blocked. Allow it in your browser.");
      }
    };
    rec.onend = () => {
      if (recognition.current !== rec) return;
      recognition.current = null;
      if (bargeClaim.current === claim) bargeClaim.current = null;
      flow.cancel(pause.current);
      setInterim("");
      if (!claimed) {
        // Only ever heard the AI. Keep listening for as long as it talks.
        pause.current = flow.later(() => {
          const now = statusRef.current;
          if (recognition.current || mutedRef.current || !voiceRef.current) return;
          if (now === "speaking" || now === "thinking") listenRef.current("barge");
        }, 250);
        return;
      }
      const said = (heard.slice(echo).trim() || latest).trim();
      if (tentative && voiceAction({ source: "user", final: true, text: said, name: assistantName })) {
        listenRef.current();
        return;
      }
      if (said && unfinished(said)) {
        // Browser onend may arrive halfway through a thought. Retain this
        // final fragment while a fresh recognizer listens for continuation.
        browserFragment.current = said;
        listenRef.current();
      } else if (said) askRef.current(said, tentative && pendingRef.current ? [said] : []);
      else if (!mutedRef.current && voiceRef.current) listenRef.current();
      else setStatus("idle");
    };
    recognition.current = rec;
    if (latest) pause.current = flow.later(finish, flow.delay(latest));
    if (mode === "turn") setStatus("listening");
    try { rec.start(); } catch { /* already started */ }
  }, [assistantName, flow]);
  useEffect(() => { listenRef.current = listen; }, [listen]);

  /* ---- The always-open microphone ---------------------------------------- */

  /** They started talking over the AI: pause it straight away and listen. */
  const hold = () => {
    if (holding.current) return;
    flow.mark("overlap");
    holding.current = true;
    void audioCtx.current?.suspend();
    pausedClip.current = Boolean(audio.current && !audio.current.paused);
    if (pausedClip.current) audio.current?.pause();
    if (voiceOwner.current) window.speechSynthesis?.pause();
    flow.mark("suppressed");
    setStatus("listening");
    clearTimeout(holdTimer.current);
    holdTimer.current = setTimeout(carryOn, HOLD_MS);
  };

  /** It was a noise, or they said "go on": the AI picks up where it stopped. */
  const carryOn = () => {
    if (!holding.current) return;
    holding.current = false;
    clearTimeout(holdTimer.current);
    setInterim("");
    void audioCtx.current?.resume();
    if (pausedClip.current) void audio.current?.play().catch(() => undefined);
    pausedClip.current = false;
    if (voiceOwner.current) window.speechSynthesis?.resume();
    setStatus("speaking");
  };

  /** They really are talking: the AI stops, and it's their turn. */
  const giveFloor = (merge: boolean) => {
    cutInRef.current();
    mergeNext.current = merge;
    earMode.current = "turn";
    setStatus("listening");
  };

  /** The person's last request, for judging what they meant. */
  const lastRequest = () => [...turnsRef.current].reverse().find((t) => t.role === "you")?.text ?? "";

  /**
   * They spoke while the AI was talking or working. Work out what they meant,
   * then act like a person would: carry on, stop, adjust, answer, or finish
   * the current thing first and then turn to the new one.
   */
  const interject = async (text: string, unclear: string[]) => {
    const gen = flow.response;
    const prior = judging.current;
    const said = prior ? { text: `${prior.text} ${text}`, unclear: [...prior.unclear, ...unclear] } : { text, unclear };
    judging.current = said;
    const busy = statusRef.current === "thinking" ? "thinking" : "speaking";
    clearTimeout(holdTimer.current);
    // Common interruptions take no network round trip. If more speech comes
    // in while judging, only the decision on the combined thought can win.
    let kind: string | null = quickInterjection(said.text);
    if (!kind) {
      try {
        const response = await apiFetch("/api/assistant", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            ...(stage ? { orientation: stage.agentId } : {}),
            interjection: { said: said.text, aiSaying: aiSaying.current, lastRequest: lastRequest(), busy },
          }),
          signal: AbortSignal.any([flow.signal, AbortSignal.timeout(1800)]),
        });
        if (response.ok) kind = ((await response.json()) as { kind?: string }).kind ?? null;
      } catch {
        // If uncertain, let them take the floor.
      }
    }
    if (gen !== flow.response || judging.current !== said || mutedRef.current || !flow.active) return;
    judging.current = null;
    setInterim("");
    const stillThinking = statusRef.current === "thinking" && !aiSaying.current.trim();

    if (kind === "aside" || kind === "resume") {
      // Not for the AI, or "go on": pick up exactly where it was.
      if (holding.current) carryOn();
      return;
    }
    if (kind === "stop") {
      queued.current = null;
      pendingRef.current = null;
      setPending(null);
      giveFloor(false);
      return;
    }
    if (kind === "correct") {
      giveFloor(stillThinking);
      askRef.current(said.text, said.unclear, stillThinking ? "" : `[interrupted before the full reply played. They're correcting or changing what they asked: adjust and carry on.]`);
      return;
    }
    if (kind === "queue" && busy === "thinking" && stillThinking) {
      // Mid-task with nothing said yet: finish it, then turn to this.
      queued.current = queued.current ? {
        text: `${queued.current.text} ${said.text}`,
        unclear: [...queued.current.unclear, ...said.unclear],
      } : said;
      setActivity("Noted, I'll get to that next");
      return;
    }
    giveFloor(false);
    askRef.current(
      said.text,
      said.unclear,
      kind === "queue"
        ? `[Interrupted. Prioritize the new request. Do not resume the old thread unless invited.]`
        : `[interrupted before the full reply played. Answer this, then pick up where you left off if there was more to say.]`,
    );
  };

  /** Said their AI's name. */
  const namesMe = (text: string) => {
    const name = assistantName?.trim();
    if (!name) return false;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(?<![\\p{L}])${escaped}(?![\\p{L}])`, "iu").test(text);
  };

  /**
   * The AI was quiet and they said something. In the flow of the conversation
   * it's for the AI; after a pause they may be talking to someone else, so
   * check first and stay quiet unless it was meant for the AI.
   */
  const considerTurn = async (text: string, unclear: string[]) => {
    setNotForMe(false);
    const since = Date.now() - quiet.current.since;
    if (
      namesMe(text) ||
      since < FOLLOW_UP_MS ||
      (quiet.current.asked && since < QUESTION_OPEN_MS) ||
      pendingRef.current ||
      !turnsRef.current.some((t) => t.role === "you")
    ) {
      askRef.current(text, unclear);
      return;
    }
    if (checking.current) {
      checking.current = { text: `${checking.current.text} ${text}`, unclear: [...checking.current.unclear, ...unclear] };
      return;
    }
    checking.current = { text, unclear };
    const gen = flow.response;
    let toMe = true;
    try {
      const recent = turnsRef.current.slice(-6).map((t) => `${t.role === "you" ? "Them" : "Assistant"}: ${t.text.slice(0, 300)}`).join("\n");
      const response = await apiFetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ ...(stage ? { orientation: stage.agentId } : {}), addressed: { said: text, recent } }),
        signal: AbortSignal.any([flow.signal, AbortSignal.timeout(4_000)]),
      });
      if (response.ok) toMe = ((await response.json()) as { toMe?: boolean }).toMe !== false;
    } catch {
      // Can't tell: answer rather than ignore them.
    }
    if (gen !== flow.response) return;
    const said = checking.current ?? { text, unclear };
    checking.current = null;
    // Closed, or something else started while deciding.
    if (gen !== flow.response || earMode.current !== "turn" || mutedRef.current || !voiceRef.current) return;
    setInterim("");
    if (toMe) { askRef.current(said.text, said.unclear); return; }
    // Stay quiet, but show it heard, so they know how to get its attention.
    setNotForMe(true);
    clearTimeout(notForMeTimer.current);
    notForMeTimer.current = setTimeout(() => setNotForMe(false), 6_000);
  };

  earsRef.current = {
    voice: () => {
      if (mutedRef.current || !voiceRef.current) return;
      if (earMode.current === "barge" && statusRef.current === "speaking") hold();
    },
    partial: (text) => {
      if (mutedRef.current || !voiceRef.current) return;
      if (earMode.current === "turn" || holding.current) setInterim(text);
      if (holding.current && !judging.current) {
        // Still talking: keep the AI paused while they get it out.
        clearTimeout(holdTimer.current);
        holdTimer.current = setTimeout(carryOn, HOLD_MS);
        // Only its own voice coming back: carry on straight away.
        if (quickInterjection(text) === "resume" || (text.split(/\s+/).length >= 3 && !isUserSpeech(text, aiSaying.current))) carryOn();
      }
    },
    heard: ({ text, unclear }) => {
      if (mutedRef.current || !voiceRef.current || !flow.active) return;
      // "End the chat": close now, and wait until they tap the drop again.
      if (voiceAction({ source: "user", final: true, text, name: assistantName, uncertain: !!unclear.length, echo: earMode.current === "barge" ? aiSaying.current : "" })) { closeRef.current(); return; }
      if (aside(text, "", assistantName || "Vox")) { if (holding.current) carryOn(); return; }
      if (earMode.current === "off") return;
      if (earMode.current === "turn") { setInterim(""); void considerTurn(text, unclear); return; }
      // The AI was talking or working when this was said.
      if (quickInterjection(text) === "resume" || !isUserSpeech(text, aiSaying.current)) {
        if (holding.current) carryOn(); // only its own echo
        return;
      }
      if (!holding.current && statusRef.current === "speaking") hold();
      void interject(text, unclear);
    },
  };

  /** Open the microphone for the whole conversation. Runs inside the tap that opened the drop. */
  /** How loud the AI's voice is right now, held briefly to cover playback delay. */
  function outputLevel() {
    const node = analyser.current;
    if (!node || statusRef.current !== "speaking") { outPeak.current *= 0.85; return outPeak.current; }
    const samples = outSamples.current?.length === node.fftSize ? outSamples.current : new Float32Array(node.fftSize);
    outSamples.current = samples;
    node.getFloatTimeDomainData(samples as Float32Array<ArrayBuffer>);
    let sum = 0;
    for (const sample of samples) sum += sample * sample;
    const level = Math.sqrt(sum / samples.length);
    outPeak.current = Math.max(level, outPeak.current * 0.9);
    return outPeak.current;
  }

  function startEars() {
    if (ears.current || !navigator.mediaDevices?.getUserMedia) return;
    const instance = new Ears({
      voice: () => { if (ears.current === instance) earsRef.current.voice(); },
      partial: (text) => { if (ears.current === instance) earsRef.current.partial(text); },
      heard: (heard) => { if (ears.current === instance) earsRef.current.heard(heard); },
      failed: () => {
        // Fall back to the browser's own listening.
        if (ears.current !== instance) return;
        instance.stop();
        ears.current = null;
        earsLive.current = false;
        setEarsOk(false);
        if (flow.active) listenRef.current(earMode.current === "barge" ? "barge" : "turn");
      },
    }, flow);
    instance.outputLevel = outputLevel;
    ears.current = instance;
    earsLive.current = true;
    setEarsOk(true);
    // Whatever the browser recognizer was doing, the new ears take over.
    try { recognition.current?.abort(); } catch {}
    recognition.current = null;
    bargeClaim.current = null;
    void instance.start().catch(() => {
      if (ears.current !== instance) return;
      instance.stop();
      ears.current = null;
      earsLive.current = false;
      setEarsOk(false);
      setError("Microphone access is blocked. Allow it in your browser, or type below.");
    });
  }

  function stopEars() {
    ears.current?.stop();
    ears.current = null;
    earsLive.current = false;
    earMode.current = "off";
  }

  function markPartial() {
    const last = turnsRef.current.findLast(t => t.role === "ai" && t.text.trim());
    if (!last || last.partial) return;
    flow.mark("partial");
    updateTurn(last.id, { partial: true });
  }

  /** The person talked over the AI: stop it, but keep the microphone open. */
  cutInRef.current = () => {
    if (aiSaying.current) markPartial();
    flow.invalidate();
    abort.current?.abort();
    abort.current = null;
    stopPlayback();
    flow.mark("suppressed");
    setActivity("");
  };

  /* ---- Speech: sentence by sentence, the next clip fetched while one plays -- */

  /** Starts fetching the voice for `text` now; the returned function plays it. */
  const prepare = useCallback(async (text: string): Promise<() => Promise<void>> => {
    const browserVoice = () => new Promise<void>((resolve) => {
      if (!("speechSynthesis" in window)) return resolve();
      const utterance = new SpeechSynthesisUtterance(text);
      const natural = naturalBrowserVoice();
      if (natural) utterance.voice = natural;
      utterance.rate = speechSpeed(pace.current);
      utterance.onstart = () => { if (voiceOwner.current === utterance) flow.mark("play_estimate"); };
      if (!flow.active || window.speechSynthesis.speaking || window.speechSynthesis.pending) return resolve();
      voiceOwner.current = utterance;
      utterance.onend = utterance.onerror = () => {
        if (voiceOwner.current === utterance) voiceOwner.current = null;
        resolve();
      };
      window.speechSynthesis.speak(utterance);
    });
    if (!neural.current) return browserVoice;
    try {
      clipAbort.current ??= new AbortController();
      const owner = flow.session;
      const gen = flow.response;
      const response = await apiFetch("/api/tts", {
        signal: clipAbort.current.signal,
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          text,
          speed: speechSpeed(pace.current),
          voice: chosenVoice.current || defaultVoice.current
            ? `elevenlabs:${chosenVoice.current || defaultVoice.current}`
            : undefined,
        }),
      });
      // No neural voice configured: stop asking for one this session.
      if (!flow.owns(owner, gen)) return () => Promise.resolve();
      if (response.status === 501) neural.current = false;
      if (!response.ok) throw new Error("no neural voice");
      const blob = await response.blob();
      if (flow.owns(owner, gen)) flow.mark("audio_received");
      return () => new Promise<void>((resolve) => {
        const url = URL.createObjectURL(blob);
        audio.current ??= new Audio();
        if (!holding.current) void audioCtx.current?.resume();
        const player = audio.current;
        const finish = () => {
          if (cancelClip.current !== finish) return;
          cancelClip.current = null;
          player.onplaying = player.onended = player.onpause = player.onerror = null;
          URL.revokeObjectURL(url);
          resolve();
        };
        cancelClip.current = finish;
        playClip(player, url, finish).catch(finish);
        player.onerror = finish;
        player.onplaying = () => { if (cancelClip.current === finish) flow.mark("play_estimate"); };
        player.onpause = () => { if (!holding.current) finish(); };
      });
    } catch {
      return browserVoice;
    }
  }, [flow]);

  /** Once everything queued has been said (or there was nothing), go back to listening. */
  const afterSpeech = useCallback((gen: number) => {
    const s = speech.current;
    if (gen !== flow.response || s.gen !== gen || s.running || s.queue.length || !s.finished) return;
    listen();
  }, [flow, listen]);

  const drain = useCallback(async (gen: number) => {
    const s = speech.current;
    s.running = true;
    setStatus("speaking");
    while (s.queue.length) {
      const play = await s.queue.shift()!;
      if (gen !== flow.response) return;
      await play();
      if (gen !== flow.response) return;
    }
    s.running = false;
    flow.mark("playback_end");
    afterSpeech(gen);
  }, [afterSpeech, flow]);

  const enqueueSpeech = useCallback((gen: number, text: string) => {
    const words = spokenText(text).trim();
    if (!voiceRef.current || !words || gen !== flow.response) return;
    const s = speech.current;
    if (s.gen !== gen) speech.current = { gen, queue: [], running: false, finished: false };
    speech.current.queue.push(prepare(words.slice(0, 4000)));
    if (!speech.current.running) void drain(gen);
  }, [drain, flow, prepare]);

  const finishSpeech = useCallback((gen: number) => {
    if (gen !== flow.response) return;
    if (!voiceRef.current) { setStatus("idle"); return; }
    if (speech.current.gen !== gen) speech.current = { gen, queue: [], running: false, finished: false };
    speech.current.finished = true;
    afterSpeech(gen);
  }, [afterSpeech, flow]);

  /** Hand out the token fetched earlier and start fetching the next one. */
  const takeVoiceSession = useCallback(async (): Promise<VoiceSession | null> => {
    if (!liveAvailable.current) return null;
    let held = voiceSession.current;
    if (!held || Date.now() - held.at > 12 * 60_000) held = { at: Date.now(), promise: fetchVoiceSession(voiceUrl, flow.active ? flow.signal : undefined) };
    voiceSession.current = { at: Date.now(), promise: fetchVoiceSession(voiceUrl, flow.active ? flow.signal : undefined) };
    const owner = flow.session;
    const session = await held.promise;
    if (!flow.owns(owner)) return null;
    if (session === "unavailable") {
      liveAvailable.current = false;
      voiceSession.current = null;
      return null;
    }
    if (!session) return null;
    defaultVoice.current = session.voiceId;
    pace.current ??= session.pace;
    return { ...session, pace: pace.current, voiceId: !stage && chosenVoice.current || session.voiceId };
  }, [flow, stage, voiceUrl]);

  /** Say something complete (a greeting, a short reply) in the live voice. */
  const speak = useCallback((text: string) => {
    if (native.current?.ready) { native.current.say(text); return; }
    const gen = flow.response;
    if (!voiceRef.current) { setStatus("idle"); return; }
    const clips = () => { enqueueSpeech(gen, text); finishSpeech(gen); };
    aiSaying.current = text;
    listen("barge");
    void takeVoiceSession().then((session) => {
      if (gen !== flow.response) return;
      const ctx = audioCtx.current;
      const out = analyser.current;
      if (!session || !ctx || !out) return clips();
      void ctx.resume();
      const voice = new LiveVoice(ctx, out, session, {
        mark: event => { if (gen === flow.response) flow.mark(event); },
        start: () => {
          if (gen !== flow.response) return;
          setStatus("speaking");
          flow.later(() => { if (live.current === voice && ctx.state === "running") flow.mark("play_estimate"); }, 40, gen);
        },
        fail: () => { if (live.current === voice) live.current = null; clips(); },
      });
      live.current = voice;
      voice.say(text);
      voice.end();
      void voice.done.then(() => {
        if (gen !== flow.response || live.current !== voice) return;
        live.current = null;
        listen();
      });
    });
  }, [enqueueSpeech, finishSpeech, flow, listen, takeVoiceSession]);

  /** Fetch a voice token ahead of time (on hover), so the greeting is instant. */
  function prefetchVoice() {
    if (!stage) return;
    if (liveAvailable.current && !voiceSession.current) {
      voiceSession.current = { at: Date.now(), promise: fetchVoiceSession(voiceUrl, flow.active ? flow.signal : undefined) };
    }
  }

  /** Must run inside a click so the browser lets the AI's voice play. */
  function ensureAudio() {
    audio.current ??= new Audio();
    try {
      if (!audioCtx.current) {
        const ctx = new AudioContext();
        const node = ctx.createAnalyser();
        node.fftSize = 512;
        node.connect(ctx.destination);
        audioCtx.current = ctx;
        analyser.current = node;
        // Switch the voice to call audio once that's ready; until then it plays normally.
        callAudio.current = "starting";
        void playThroughCallAudio(ctx, node, flow.signal).then((cleanup) => {
          if (audioCtx.current !== ctx) { cleanup?.(); return; }
          if (!cleanup) { callAudio.current = null; return; }
          try { node.disconnect(ctx.destination); } catch {}
          callAudio.current = cleanup;
        });
      }
      if (!clipRouted.current && analyser.current) {
        audioCtx.current.createMediaElementSource(audio.current).connect(analyser.current);
        clipRouted.current = true;
      }
      void audioCtx.current.resume();
    } catch {
      // No Web Audio: clips still play straight from the audio element.
    }
    if (liveAvailable.current && !voiceSession.current) {
      voiceSession.current = { at: Date.now(), promise: fetchVoiceSession(voiceUrl, flow.active ? flow.signal : undefined) };
    }
  }

  const updateTurn = (id: number, patch: Partial<Turn>) => {
    const next = turnsRef.current.map((t) => (t.id === id ? { ...t, ...patch } : t));
    turnsRef.current = next;
    setTurns(next);
  };

  /** Check on background work; finished jobs become news to tell them. */
  const checkJobs = useCallback(async () => {
    if (stage) return;
    try {
      const response = await apiFetch("/api/assistant/jobs");
      if (!response.ok) return;
      const data = (await response.json()) as { running: { id: string }[]; finished: { id: string; status: string; title: string; result: string }[] };
      jobsRunning.current = data.running.length > 0;
      const fresh = data.finished.filter((j) => !newsRef.current.some((n) => n.id === j.id));
      if (!fresh.length) return;
      newsRef.current = [
        ...newsRef.current,
        ...fresh.map((j) => ({ id: j.id, text: j.status === "done" ? j.result : `${j.title} didn't work: ${j.result}` })),
      ];
      setNews(newsRef.current);
      announceRef.current();
    } catch {
      // Try again on the next check.
    }
  }, [stage]);

  const call = useCallback(async (payload: Record<string, unknown>, delegated = false) => {
    if (!flow.active || demoRef.current || introducing.current) return;
    if (!payload.confirm && Array.isArray(payload.messages) && operations.current.size) {
      const latest = payload.messages.at(-1);
      if (latest?.role === "user") latest.content += "\n[Prior submitted work, oldest first: " +
        Array.from(operations.current.values()).slice(-4).join(", ") +
        ". Check the records before retrying. Do not claim an unverified outcome.]";
    }
    const peer = native.current?.ready ? native.current : null;
    if (peer && !delegated) peer.interrupt();
    const gen = flow.response;
    flow.mark("response_start");
    setStatus("thinking");
    setActivity("");
    setError("");
    abort.current?.abort();
    const controller = new AbortController();
    const submitted = typeof payload.confirm === "string";
    // Only reads can be abandoned. Consume the outcome of an already
    // submitted write even after a cut, without forwarding obsolete speech.
    abort.current = submitted ? null : controller;
    const id = (turnId.current += 1);
    if (submitted) operations.current.set(id, "unverified");
    aiSaying.current = "";
    listen("barge");
    turnsRef.current = [...turnsRef.current, { id, role: "ai", text: "" }];
    setTurns(turnsRef.current);
    let text = "";
    let spokenUpTo = 0;
    let cards: AssistantCard[] = [];
    let ended = false;

    // Speak each finished sentence while the rest is still being written.
    // The first one goes alone so the voice starts quickly; later ones are
    // grouped so the voice keeps a natural flow.
    const speakReady = (final: boolean) => {
      const rest = text.slice(spokenUpTo);
      let cut = final ? rest.length : -1;
      if (!final) {
        const min = spokenUpTo === 0 ? 1 : 90;
        cut = phraseEnd(rest, min);
      }
      if (cut <= 0) return;
      const chunk = rest.slice(0, cut).trim();
      spokenUpTo += cut;
      if (chunk) enqueueSpeech(gen, chunk);
    };

    // The voice: live ElevenLabs if available, else clips, else nothing.
    let voiceMode: "wait" | "live" | "clips" | "none" = !peer && voiceRef.current ? "wait" : "none";
    const toClips = () => {
      if (gen !== flow.response) return;
      voiceMode = "clips";
      speakReady(ended);
      if (ended) finishSpeech(gen);
    };
    if (voiceMode === "wait") {
      void takeVoiceSession().then((session) => {
        if (gen !== flow.response || voiceMode !== "wait") return;
        const ctx = audioCtx.current;
        const out = analyser.current;
        if (!session || !ctx || !out) return toClips();
        void ctx.resume();
        const voice = new LiveVoice(ctx, out, session, {
          mark: event => { if (gen === flow.response) flow.mark(event); },
        start: () => {
          if (gen !== flow.response) return;
          setStatus("speaking");
          flow.later(() => { if (live.current === voice && ctx.state === "running") flow.mark("play_estimate"); }, 40, gen);
        },
          fail: () => { if (live.current === voice) live.current = null; toClips(); },
        });
        live.current = voice;
        voiceMode = "live";
        if (text) voice.write(text);
        if (ended) voice.end();
        void voice.done.then(() => {
          if (gen !== flow.response || voiceMode !== "live" || live.current !== voice) return;
          live.current = null;
          listen();
        });
      });
    }
    const voiceWrite = (delta: string) => {
      if (voiceMode === "live") live.current?.write(delta);
      else if (voiceMode === "clips") speakReady(false);
    };
    const voiceFlush = () => {
      if (voiceMode === "live") live.current?.flush();
      else if (voiceMode === "clips") speakReady(true);
    };
    const voiceEnd = () => {
      ended = true;
      if (voiceMode === "live") live.current?.end();
      else if (voiceMode === "clips") { speakReady(true); finishSpeech(gen); }
      else if (voiceMode === "none") { setStatus("idle"); if (ending.current) listen(); }
    };

    try {
      // On their own website: what's on the page they're looking at, right now.
      const hostPage = embedded ? await readHostPage(controller.signal) : null;
      if (gen !== flow.response || controller.signal.aborted) { operations.current.delete(id); return; }
      const response = await apiFetch("/api/assistant", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ voice: voiceRef.current, ...(stage ? { orientation: stage.agentId } : {}), ...(hostPage ? { hostPage } : {}), ...payload }),
        signal: controller.signal,
      });
      if (!response.ok || !response.body) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "Your AI could not answer just now.");
      }
      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let failure = "";
      const handle = (line: string) => {
        if (!line.trim() || (!submitted && gen !== flow.response)) return;
        let event: { type: string; status?: string; delta?: string; label?: string; cards?: AssistantCard[]; pending?: AssistantPending; message?: string; action?: UiAction };
        try { event = JSON.parse(line); } catch { return; }
        if (submitted && event.type === "outcome" && operations.current.has(id)) {
          operations.current.set(id, event.status === "succeeded" ? "succeeded" : event.status === "failed" ? "failed" : "unverified");
        }
        if (gen !== flow.response) return;
        if (event.type === "text" && event.delta) {
          text += event.delta;
          aiSaying.current = text;
          setActivity("");
          if (!delegated) updateTurn(id, { text });
          voiceWrite(event.delta);
        } else if (event.type === "status" && event.label) {
          voiceFlush();
          setActivity(event.label);
        } else if (event.type === "cards" && event.cards?.length) {
          cards = [...cards, ...event.cards].slice(-8);
          updateTurn(id, { cards });
        } else if (event.type === "ui" && event.action) {
          uiRef.current(event.action);
        } else if (event.type === "pending" && event.pending) {
          setPending(event.pending);
          pendingRef.current = event.pending;
        } else if (event.type === "error") {
          failure = event.message || "Your AI could not answer just now.";
        }
      };
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        lines.forEach(handle);
      }
      handle(buffer);
      if (gen !== flow.response) return;
      setActivity("");
      if (failure && !text) throw new Error(failure);
      if (failure) setError(failure);
      void checkJobs();
      if (peer) {
        if (delegated) {
          const proposal = pendingRef.current?.summary;
          return proposal ? "Awaiting on-screen approval. Read this proposal exactly and ask them to tap Confirm or Cancel: " + proposal : text;
        }
        if (text) peer.say(text);
        else setStatus("listening");
        return;
      }
      voiceEnd();
    } catch (caught) {
      if (gen !== flow.response) return;
      setActivity("");
      live.current?.stop();
      live.current = null;
      if (!text && !cards.length) {
        turnsRef.current = turnsRef.current.filter((t) => t.id !== id);
        setTurns(turnsRef.current);
      }
      setError(caught instanceof Error ? caught.message : "Your AI could not answer just now.");
      setStatus(peer ? "listening" : "idle");
    } finally {
      if (submitted && gen === flow.response) operations.current.delete(id);
    }
  }, [checkJobs, embedded, enqueueSpeech, finishSpeech, flow, listen, stage, takeVoiceSession]);

  const confirmTask = useCallback(() => {
    const task = pendingRef.current;
    if (!task || !flow.active || demoRef.current || introducing.current) return;
    flow.invalidate();
    stopVoices();
    setPending(null);
    pendingRef.current = null;
    addTurn({ role: "you", text: "Yes, go ahead." });
    void call({ confirm: task.token, messages: historyOf(turnsRef.current) });
  }, [call, flow, stopVoices]);

  const cancelTask = useCallback(() => {
    if (!pendingRef.current || !flow.active) return;
    native.current?.interrupt();
    flow.invalidate();
    stopVoices();
    setPending(null);
    pendingRef.current = null;
    addTurn({ role: "you", text: "No, cancel that." });
    addTurn({ role: "ai", text: "Okay, I've cancelled it. Nothing was changed." });
    void speak("Okay, I've cancelled it. Nothing was changed.");
  }, [flow, speak, stopVoices]);

  const ask = useCallback((text: string, unclear: string[] = [], note = "") => {
    let clean = text.trim();
    if (!flow.active || !clean || demoRef.current || introducing.current) return;
    if (voiceAction({ source: "user", text: clean, name: assistantName, final: true, uncertain: !!unclear.length })) {
      closeRef.current();
      return;
    }
    if (aside(clean, "", assistantName || "Vox") || fillerOnly(clean)) { listenRef.current(); return; }
    flow.commit(flow.revise(crypto.randomUUID(), clean));
    if (!stage && invitesGuest(clean, assistantName)) { startDemoRef.current(clean); return; }
    if (quickInterjection(clean) === "stop" && (!pendingRef.current || !/^(?:no|kwete)[.! ]*$/i.test(clean))) {
      queued.current = null;
      mergeNext.current = false;
      if (native.current) native.current.interrupt();
      else { flow.invalidate(); stopVoices(); setActivity(""); listenRef.current(); }
      return;
    }
    pace.current = explicitStyle(clean).pace ?? pace.current;
    if (orientationOfferPending.current && orientationOffer) {
      const wantsOrientation = /^(?:(?:yes|yeah|sure|okay|ok)[, ]+)?(?:let'?s (?:do|start)|start) (?:the )?orientation[.! ]*$|^(yes|yeah|sure|okay|ok)[.! ]*$/i.test(clean);
      const later = /^(?:skip(?: it)?(?: for now)?|not now|no thanks|maybe later|later)[.! ]*$/i.test(clean);
      orientationOfferPending.current = false;
      if (wantsOrientation) {
        flow.invalidate();
        stopVoices();
        addTurn({ role: "you", text: clean });
        router.push(orientationOffer.href);
        return;
      }
      if (later) {
        flow.invalidate();
        stopVoices();
        addTurn({ role: "you", text: clean });
        const reply = "Of course. We can do it later. Your orientation is still waiting on the dashboard whenever you’re ready.";
        addTurn({ role: "ai", text: reply });
        void speak(reply);
        return;
      }
    }
    if (pendingRef.current) {
      const strict = Boolean(pendingRef.current.destructive);
      if (quickInterjection(clean) === "resume" || /^(?:yes|yup|hongu)[.! ]*$/i.test(clean)) { listenRef.current(); return; }
      const decision = taskReply(clean, strict, unclear.length > 0);
      if (decision === "cancel") return cancelTask();
      if (decision === "confirm") return confirmTask();
      if (decision === "clarify") {
        flow.invalidate();
        stopVoices();
        addTurn({ role: "you", text: clean });
        const check = !strict ? 'I want to be sure I heard you. Say "confirm" or "cancel".' : "Just to be safe, this one can't be undone. Say \"confirm\" and I'll do it, or \"cancel\".";
        addTurn({ role: "ai", text: check });
        speak(check);
        return;
      }
      setPending(null); // they moved on: the proposed task is dropped
      pendingRef.current = null;
    }
    flow.invalidate();
    stopVoices();
    if (mergeNext.current) {
      // They kept talking before the AI said anything: it's one message.
      mergeNext.current = false;
      const kept = [...turnsRef.current];
      if (kept.at(-1)?.role === "ai" && !kept.at(-1)?.text.trim()) kept.pop();
      const previous = kept.at(-1);
      if (previous?.role === "you") {
        kept.pop();
        clean = `${previous.text} ${clean}`;
        unclear = [...(previous.unclear ?? []), ...unclear];
      }
      turnsRef.current = kept;
      setTurns(kept);
    }
    addTurn({ role: "you", text: clean, unclear: unclear.length ? unclear : undefined, note: note || undefined });
    void call({ messages: historyOf(turnsRef.current).slice(-40) });
  }, [assistantName, call, cancelTask, confirmTask, flow, orientationOffer, router, speak, stage, stopVoices]);
  useEffect(() => { askRef.current = ask; }, [ask]);

  // The AI operating the dashboard.
  uiRef.current = (action: UiAction) => {
    if (stage) { if (action.kind === "end") ending.current = true; return; }
    if (action.kind === "host_open") {
      if (!embedded || !carryKey) return;
      // Their site reloads the drop on the new page; carry the conversation over.
      try { sessionStorage.setItem(carryKey, JSON.stringify({ at: Date.now(), turns: turnsRef.current.slice(-30) })); } catch {}
      flow.later(() => window.parent.postMessage({ type: "auvryx-page-open", href: action.href }, "*"), 900);
      return;
    }
    if (action.kind === "download") {
      attachFile({ title: action.label, href: action.href, preview: false });
      void download(action.href, action.label);
      return;
    }
    if (action.kind === "view") attachFile({ title: action.title, href: action.href, preview: true });
    if (embedded && (action.kind === "navigate" || action.kind === "view")) {
      setLinkOut({ href: action.href, label: action.kind === "view" ? `Open the ${action.title.toLowerCase()}` : "Open in Auvryx" });
    }
    else if (action.kind === "navigate") { setViewer(null); router.push(action.href); }
    else if (action.kind === "view") setViewer({ href: action.href, title: action.title });
    else if (action.kind === "transcript") setTranscript(action.show);
    else if (action.kind === "close_view") setViewer(null);
    // An untrusted model or tool result cannot authorize ending a voice session.
    // The verified user command is handled before any model request.
  };
  closeRef.current = () => closeOrb();
  reflectRef.current = () => reflect();

  /** Keep the file in the conversation, on the AI's latest reply. */
  function attachFile(file: FileLink) {
    const list = turnsRef.current;
    const index = list.map((t) => t.role).lastIndexOf("ai");
    if (index < 0 || list[index].files?.some((f) => f.href === file.href)) return;
    const next = [...list];
    next[index] = { ...list[index], files: [...(list[index].files ?? []), file] };
    turnsRef.current = next;
    setTurns(next);
  }

  /** Open a file the AI handed over: on screen here, or in a new tab on a client's own site. */
  function openFile(file: FileLink) {
    if (embedded) window.open(file.href, "_blank", "noopener");
    else setViewer({ href: file.href, title: file.title });
  }

  /** Downloads go through apiFetch so they work on a client's own site too. */
  async function download(href: string, title = "") {
    try {
      const response = await apiFetch(href);
      if (!response.ok) {
        const data = (await response.json().catch(() => ({}))) as { error?: string };
        throw new Error(data.error || "The download didn't work.");
      }
      const type = response.headers.get("content-type") ?? "";
      const ext = type.includes("pdf") ? ".pdf" : type.includes("csv") ? ".csv" : type.includes("html") ? ".html" : "";
      const fallback = `${(title || "file").replace(/[^\p{L}\p{N} ._-]+/gu, "").trim() || "file"}${ext}`;
      const name = /filename="([^"]+)"/.exec(response.headers.get("content-disposition") ?? "")?.[1] ?? fallback;
      const url = URL.createObjectURL(await response.blob());
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10_000);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The download didn't work.");
    }
  }

  /** Say the news, once, and remember it has been said. */
  const tellNews = useCallback(() => {
    const items = newsRef.current;
    if (!items.length) return "";
    newsRef.current = [];
    setNews([]);
    void apiFetch("/api/assistant/jobs", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ids: items.map((n) => n.id) }),
    }).catch(() => undefined);
    return `Quick update: ${items.map((n) => n.text).join(" ")}`;
  }, []);

  // Look on arrival, then keep checking while something is running.
  useEffect(() => {
    if (stage || embedded) return;
    void checkJobs();
    const timer = setInterval(() => {
      if (jobsRunning.current && document.visibilityState === "visible") void checkJobs();
    }, 15_000);
    return () => clearInterval(timer);
  }, [checkJobs, embedded, stage]);

  // If news arrives mid-conversation, say it at the next quiet moment.
  announceRef.current = () => {
    if (!flow.active || !open || !newsRef.current.length || native.current || demoRef.current) return;
    if (statusRef.current !== "listening" || interim) {
      flow.later(() => announceRef.current(), 3_000);
      return;
    }
    const text = tellNews();
    if (!text) return;
    flow.invalidate();
    stopVoices();
    addTurn({ role: "ai", text });
    speak(text);
  };

  /** Straight into the conversation: a greeting, no briefing, no waiting. */
  function greet(again: boolean) {
    flow.invalidate();
    stopVoices();
    const update = stage ? "" : tellNews();
    const text = stage ? (again ? pick(BACK) : orientationGreeting(firstName, stage))
      : update ? `${again ? "" : `Hey ${firstName || "there"}. `}${update}`
      : again ? pick(BACK) : orientationOffer
        ? `${greeting(firstName)} ${orientationOffer.botName} is ready to learn how your business works. Would you like to start a short orientation now? You can say “skip for now” and do it later.`
        : greeting(firstName);
    orientationOfferPending.current = Boolean(!again && !stage && orientationOffer);
    addTurn({ role: "ai", text });
    speak(text);
    if (stage) return;
    // Load what the first question needs while the greeting plays.
    void apiFetch("/api/assistant", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ warm: true }),
    }).catch(() => undefined);
  }

  function disconnectNative() {
    native.current?.close();
    native.current = null;
    setVoicePath("");
  }

  function startVoice(again: boolean, quietStart = false, introduction = "") {
    if (!flow.active) return;
    const owner = flow.session;
    function backup(connected: boolean) {
      if (!flow.owns(owner)) return;
      flow.mark("fallback");
      setActivity("");
      if (demoRef.current) {
        setVoicePath("");
        setStatus("idle");
        setError("Demo disconnected. Tap the drop to retry.");
        return;
      }
      setVoicePath(stage ? "" : "Backup voice");
      ensureAudio();
      startEars();
      ears.current?.setPaused(mutedRef.current || !voiceRef.current);
      if (connected || quietStart) listenRef.current();
      else greet(again);
    }
    if (!voiceRef.current) { greet(again); return; }
    // Orientation uses its dedicated questionnaire and the selected bot voice.
    if (stage || typeof RTCPeerConnection === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      backup(false);
      return;
    }
    const opening = quietStart ? "" : demoRef.current ? "Welcome the room" : again ? pick(BACK) : greeting(firstName) + (orientationOffer
      ? ` ${orientationOffer.botName} is ready for orientation. Would you like to start now?` : "");
    orientationOfferPending.current = Boolean(!demoRef.current && !again && orientationOffer);
    let connected = false;
    const peer = new RealtimeDrop({
      flow,
      interrupted: () => { if (flow.owns(owner) && native.current === peer) markPartial(); },
      idle: () => { if (flow.owns(owner) && native.current === peer) closeRef.current(); },
      ready: protocol => {
        if (!flow.owns(owner) || native.current !== peer) return;
        connected = true;
        setVoicePath(protocol);
        setError("");
      },
      fallback: () => {
        if (!flow.owns(owner) || native.current !== peer) return;
        native.current = null;
        if (introducing.current) { closeRef.current(); return; }
        cutInRef.current();
        backup(connected);
      },
      state: s => {
        if (!flow.owns(owner) || native.current !== peer) return;
        if (s === "listening" && ending.current) { ending.current = false; closeRef.current(); return; }
        setStatus(s === "listening" && mutedRef.current ? "idle" : s);
      },
      cut: () => {
        if (!flow.owns(owner) || native.current !== peer) return;
        flow.invalidate();
        abort.current?.abort();
        abort.current = null;
        setActivity("");
        setInterim("");
        setError("");
        const visible = turnsRef.current.filter(t => t.text || t.cards?.length || t.files?.length);
        if (visible.length !== turnsRef.current.length) {
          turnsRef.current = visible;
          setTurns(visible);
        }
      },
      guest: (state, text) => {
        if (native.current !== peer || demoRef.current) return;
        introducing.current = state === "pending";
        if (state === "accept") startDemoRef.current(text);
      },
      turn: (role, text, nativeId, partial) => {
        if (!flow.owns(owner) || native.current !== peer) return;
        if (role === "you" && partial && text && pendingRef.current && quickInterjection(text) === "correct") {
          pendingRef.current = null;
          setPending(null);
        }
        if (role === "you" && !mutedRef.current && voiceAction({
          source: "user", final: !partial, name: assistantName, text,
          echo: statusRef.current === "speaking" ? turnsRef.current.findLast(t => t.role === "ai")?.text : "",
        })) { closeRef.current(); return; }
        const turns = turnsRef.current;
        const existing = turns.find(t => t.nativeId === nativeId);
        const last = turns.at(-1);
        if (existing) updateTurn(existing.id, { text });
        else if (role === "ai" && last?.role === "ai" && !last.nativeId && (!last.text || last.text === text)) {
          updateTurn(last.id, { text, nativeId });
        } else addTurn({ role, text, nativeId });
        if (role !== "you" || !text || partial) return;
        if (orientationOfferPending.current && orientationOffer) {
          orientationOfferPending.current = false;
          if (/^(?:yes|sure|okay|let's start|start orientation)[.! ]*$/i.test(text)) {
            closeRef.current();
            router.push(orientationOffer.href);
            return;
          }
        }
        // The spoken model has no confirmation token. A correction or
        // cancellation also retires a pending on-screen proposal.
        if (pendingRef.current) {
          const decision = taskReply(text, Boolean(pendingRef.current.destructive), false);
          if (decision === "cancel" || decision === "revise") {
            pendingRef.current = null;
            setPending(null);
          }
        }
      },
      workspace: async request => {
        if (!flow.owns(owner) || demoRef.current || introducing.current || native.current !== peer) return "No private access.";
        const messages = historyOf(turnsRef.current).slice(-38);
        if (messages.at(-1)?.role === "user") {
          messages[messages.length - 1].content += "\n[Context for the dashboard: " + request + "]";
        } else messages.push({ role: "user", content: request });
        return await call({ messages }, true) || "Result unavailable. Never assume success.";
      },
    });
    native.current = peer;
    setVoicePath("Connecting");
    setStatus("listening");
    peer.mute(mutedRef.current);
    void peer.start(demoRef.current ? [] : historyOf(turnsRef.current), opening, {
      demo: demoRef.current, listeningCues: dropStyle.listeningCues, introduction, assistant: assistantName, orientation: orientationOfferPending.current,
    });
  }

  // Always open a new peer. Private session notes, records and outstanding
  // approvals must never follow the host into a shared microphone session.
  startDemoRef.current = (introduction: string) => {
    if (!flow.active) return;
    demoRef.current = true;
    operations.current.clear();
    flow.end(releaseSession);
    flow.start(dropStyle.patience);
    introducing.current = false;
    setDemo(true);
    ending.current = false;
    queued.current = null;
    pendingRef.current = null;
    setPending(null);
    setViewer(null);
    setLinkOut(null);
    setTyped("");
    setError("");
    setActivity("");
    setCustomizing(false);
    reflectedAt.current = 0;
    turnsRef.current = [];
    setTurns([]);
    if (introduction) addTurn({ role: "you", text: introduction });
    voiceRef.current = true;
    setVoiceOn(true);
    startVoice(false, false, introduction);
  };

  function openOrb() {
    if (!flow.start(dropStyle.patience)) return;
    setOpen(true);
    startVoice(turnsRef.current.length > 0);
  }

  /** The conversation is over: let the AI learn from all of it. */
  function reflect() {
    if (stage || demoRef.current || introducing.current) return;
    const said = turnsRef.current.filter((t) => t.role === "you").length;
    if (said <= reflectedAt.current || (said < 2 && !native.current)) return;
    reflectedAt.current = said;
    // Kept under the 64 KB a closing page may still send.
    const messages = historyOf(turnsRef.current).slice(-30).map((m) => ({ ...m, content: m.content.slice(0, 1200) }));
    void apiFetch("/api/assistant", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ reflect: true, messages }),
      keepalive: true,
    }).catch(() => undefined);
  }

  function releaseSession() {
    if (statusRef.current === "speaking" || holding.current) markPartial();
    ending.current = false;
    clearTimeout(notForMeTimer.current);
    clearTimeout(holdTimer.current);
    stopVoices();
    stopEars();
    if (typeof callAudio.current === "function") callAudio.current();
    callAudio.current = null;
    analyser.current?.disconnect();
    analyser.current = null;
    audio.current?.removeAttribute("src");
    audio.current = null;
    clipRouted.current = false;
    const context = audioCtx.current;
    audioCtx.current = null;
    if (context && context.state !== "closed") void context.close();
    voiceSession.current = null;
    aiSaying.current = "";
    outPeak.current = 0;
    mergeNext.current = false;
    pendingRef.current = null;
    queued.current = null;
    orientationOfferPending.current = false;
    const peer = native.current;
    peer?.close();
    reflectRef.current();
    native.current = null;
  }
  dispose.current = releaseSession;

  function closeOrb() {
    if (!flow.end(releaseSession)) return;
    setOpen(false);
    setVoicePath("");
    setEarsOk(false);
    setNotForMe(false);
    setPending(null);
    setError("");
    setActivity("");
    setTyped("");
    setLinkOut(null);
    if (demoRef.current || introducing.current) {
      turnsRef.current = [];
      setTurns([]);
      reflectedAt.current = 0;
      demoRef.current = introducing.current = false;
      setDemo(false);
    }
    queued.current = null;
    judging.current = null;
    checking.current = null;
    setStatus("idle");
    setTranscript(false);
    setViewer(null);
    setCustomizing(false);
    stage?.onEnd?.();
  }

  function restart() {
    operations.current.clear();
    reflect();
    reflectedAt.current = 0;
    flow.invalidate();
    stopVoices();
    queued.current = null;
    turnsRef.current = [];
    setTurns([]);
    setPending(null);
    pendingRef.current = null;
    setError("");
    if (native.current || demoRef.current) { disconnectNative(); startVoice(false); }
    else greet(false);
  }

  function toggleVoice() {
    const next = !voiceOn;
    setVoiceOn(next);
    voiceRef.current = next;
    ears.current?.setPaused(!next || mutedRef.current);
    if (!next) { flow.invalidate(); disconnectNative(); stopVoices(); stopEars(); setStatus("idle"); }
    else startVoice(true, true);
  }

  function interrupt() {
    flow.invalidate();
    stopVoices();
    listen();
  }

  function dropPressed() {
    if (demoRef.current && !native.current) { startVoice(false); return; }
    if (native.current) {
      if (mutedRef.current) { setMuted(false); mutedRef.current = false; native.current.mute(false); }
      if (native.current.ready) native.current.interrupt();
      return;
    }
    if (status === "speaking" || status === "thinking") return interrupt();
    if (status === "recording" || (!handsFree && status === "idle")) return void micPressed();
    if (handsFree && (muted || !voiceOn)) {
      setMuted(false); mutedRef.current = false; ears.current?.setPaused(false);
      setVoiceOn(true); voiceRef.current = true;
    }
    flow.invalidate();
    stopVoices();
    listen();
  }

  async function micPressed() {
    if (demoRef.current && !native.current) { startVoice(false); return; }
    if (handsFree) {
      const next = !muted;
      setMuted(next);
      mutedRef.current = next;
      if (native.current) {
        native.current.mute(next);
        if (statusRef.current === "listening" || statusRef.current === "idle") setStatus(next ? "idle" : "listening");
        return;
      }
      ears.current?.setPaused(next);
      if (next) {
        judging.current = null;
        checking.current = null;
        if (holding.current) carryOn();
        try { recognition.current?.abort(); } catch {}
        recognition.current = null;
        setInterim("");
        if (earMode.current !== "barge") setStatus("idle");
      }
      else { if (!voiceRef.current) { setVoiceOn(true); voiceRef.current = true; } listen(); }
      return;
    }
    // Push-to-talk for browsers without speech recognition (e.g. Firefox).
    if (recorder.current?.state === "recording") { recorder.current.stop(); return; }
    const owner = flow.session;
    const generation = flow.response;
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!flow.owns(owner, generation) || recorder.current) {
        stream.getTracks().forEach(track => track.stop());
        return;
      }
      flow.mark("mic_ready", "Recorded");
      const chunks: Blob[] = [];
      const rec = new MediaRecorder(stream);
      rec.ondataavailable = (e) => chunks.push(e.data);
      rec.onstop = async () => {
        rec.stream.getTracks().forEach(track => track.stop());
        if (recorder.current !== rec || !flow.owns(owner, generation)) return;
        recorder.current = null;
        flow.mark("mic_released");
        setStatus("thinking");
        const form = new FormData();
        form.set("audio", new Blob(chunks, { type: rec.mimeType }));
        const response = await apiFetch("/api/stt", { method: "POST", body: form, signal: flow.signal }).catch(() => null);
        if (!flow.owns(owner, generation)) return;
        if (!response) { setError("Transcription unavailable. Try again."); setStatus("idle"); return; }
        const data = (await response.json()) as { text?: string; error?: string };
        if (!flow.owns(owner, generation)) return;
        if (data.text) ask(data.text);
        else { setError(data.error || "I didn't catch that. Try again or type it."); setStatus("idle"); }
      };
      recorder.current = rec;
      rec.start();
      setStatus("recording");
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      if (!flow.owns(owner, generation)) return;
      recorder.current = null;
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
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (customizing) setCustomizing(false);
      else if (viewer) setViewer(null);
      else if (transcript) setTranscript(false);
      else closeOrb();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  useEffect(() => () => { flow.end(dispose.current); }, [flow]);
  useEffect(() => {
    if (!open && flow.session > 0 && !flow.active) flow.mark("collapsed");
  }, [flow, open]);
  // Leaving the site with the drop open still counts as the end of the conversation.
  useEffect(() => {
    const onHide = () => reflectRef.current();
    window.addEventListener("pagehide", onHide);
    return () => window.removeEventListener("pagehide", onHide);
  }, []);

  // On a client's dashboard, the iframe is only as big as the drop needs.
  useEffect(() => {
    if (!embedded) return;
    const [w, h] = !open ? [floatSizeFor(dropStyle) + 40, floatSizeFor(dropStyle) + 40]
      : transcript ? [460, 760]
      : customizing ? [420, 760]
      : [400, pending || linkOut ? 300 : 240];
    window.parent.postMessage({ type: "auvryx-drop-size", width: w, height: h, side: dropStyle.side }, "*");
  }, [embedded, open, transcript, customizing, pending, linkOut, dropStyle]);

  // The drop moves with the voice: louder speech, bigger ripple.
  useEffect(() => {
    if (!open) return;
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
        // The browser voice can't be measured: move as if talking.
        if (target < 0.02 && !live.current) target = 0.25 + 0.2 * Math.sin(time / 110) * Math.sin(time / 47);
      }
      level += (target - level) * (target > level ? 0.45 : 0.12);
      drop.current?.style.setProperty("--level", level.toFixed(3));
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [open]);

  const [floatSize, talkSize] = dropSizes(dropStyle);
  const vars = dropVars(dropStyle);
  const glow = dropGlow(dropStyle);
  const left = dropStyle.side === "left";
  const corner = embedded ? (left ? "left-4" : "right-4") : left ? "left-4 lg:left-6" : "right-4 lg:right-6";
  const bottom = embedded ? "bottom-4" : "bottom-[5.5rem] lg:bottom-6";
  const customizer = customizing && (
    <DropCustomizer style={dropStyle} onChange={setDropStyle} onClose={() => setCustomizing(false)} />
  );

  // A bot's orientation has its own drop on the page: the corner one steps aside.
  // The meeting room has its own drop in the middle of the page too.
  if (!stage && !embedded && (pathname?.endsWith("/orientation") || pathname === "/dashboard/meeting")) return null;

  if (stage) {
    const size = 168;
    return (
      <div style={vars} className="flex flex-col items-center text-center">
        <button
          type="button"
          onClick={open ? dropPressed : openOrb}
          onPointerEnter={prefetchVoice}
          onFocus={prefetchVoice}
          aria-label={!open ? `Start the meeting with ${stage.botName}` : status === "speaking" || status === "thinking" ? "Interrupt" : "Talk"}
          className="relative flex items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-signal disabled:cursor-default"
          style={{ width: size + 24, height: size + 24, ...glow }}
        >
          {(!open || status !== "idle") && (
            <>
              <span className="drop-ripple" />
              <span className="drop-ripple [animation-delay:1.2s]" />
            </>
          )}
          <span ref={drop} className="water-drop" style={{ width: size, height: size }} data-state={!open ? "idle" : status === "recording" ? "listening" : status} />
        </button>

        {!open ? (
          <button type="button" onClick={openOrb} onPointerEnter={prefetchVoice} className="mt-6 inline-flex h-11 items-center rounded-full bg-ink px-6 text-sm font-semibold text-white hover:bg-ink/90">
            {stage.resume ? "Continue the meeting" : "Start the meeting"}
          </button>
        ) : (
          <>
            <p role="status" aria-live="polite" className={cn("mt-5 font-mono text-[11px] uppercase tracking-[0.08em]", error ? "text-red-500" : "text-ink/60")}>
              {error
                ? error
                : status === "thinking"
                  ? <span className="inline-flex items-center gap-1.5"><Loader2 className="size-3 animate-spin" /> {activity || "Thinking"}</span>
                  : status === "speaking" ? "Speaking · just talk to cut in"
                  : status === "idle" && handsFree && muted ? "Muted"
                  : status === "listening" && notForMe ? `Not answering · say “${assistantName || "hey"}” if that was for me` : LABEL[status]}
            </p>
            {interim && <p className="mt-2 max-w-md text-sm text-ink/60">{interim}</p>}
            <div className="glass mt-4 flex items-center gap-0.5 rounded-full p-1 text-ink shadow-lg">
              <button type="button" onClick={micPressed} aria-pressed={handsFree ? !muted : status === "recording"} title={handsFree ? (muted ? "Unmute" : "Mute") : status === "recording" ? "Send" : "Talk"} className="rounded-full p-2 text-ink/60 hover:bg-white/80 hover:text-ink">
                {handsFree && muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
              </button>
              <button type="button" onClick={() => setTranscript((v) => !v)} aria-pressed={transcript} title="Show the conversation" aria-label="Show the conversation" className="rounded-full p-2 text-ink/60 hover:bg-white/80 hover:text-ink">
                <MessageSquareText className="size-4" />
              </button>
              <button type="button" onClick={closeOrb} title="Pause the meeting" aria-label="Pause the meeting" className="rounded-full p-2 text-ink/60 hover:bg-white/80 hover:text-ink">
                <X className="size-4" />
              </button>
            </div>
            {transcript && (
              <div className="mt-6 w-full max-w-xl text-left">
                <div ref={scroller} className="max-h-80 space-y-3 overflow-y-auto rounded-2xl border border-black/5 bg-white/60 p-4" aria-live="polite">
                  {turns.map((turn) => (
                    <div key={turn.id} className={cn("flex", turn.role === "you" ? "justify-end" : "justify-start")}>
                      <p className={cn("max-w-[88%] whitespace-pre-line rounded-2xl px-3.5 py-2 text-sm leading-6", turn.role === "you" ? "bg-[color-mix(in_srgb,var(--drop-tint)_24%,white)] text-ink" : "border border-black/5 bg-white text-ink")}>
                        {turn.role === "ai" ? (turn.text ? speakable(turn.text) : "…") : turn.text}
                      </p>
                    </div>
                  ))}
                </div>
                <form onSubmit={submitTyped} className="mt-3 flex items-center gap-2">
                  <label htmlFor="orientation-input" className="sr-only">Type your answer</label>
                  <input
                    id="orientation-input"
                    value={typed}
                    onChange={(e) => setTyped(e.target.value)}
                    maxLength={4000}
                    placeholder="Or type your answer…"
                    className="h-10 min-w-0 flex-1 rounded-full border border-black/10 bg-white px-4 text-sm text-ink outline-none focus-visible:ring-2 focus-visible:ring-signal"
                  />
                  <button type="submit" disabled={!typed.trim() || status === "thinking"} aria-label="Send" className="flex size-10 shrink-0 items-center justify-center rounded-full bg-ink text-white hover:bg-ink/90 disabled:opacity-40">
                    <Send className="size-4" />
                  </button>
                </form>
              </div>
            )}
          </>
        )}
      </div>
    );
  }

  const demoControl = (
    <button type="button" onClick={() => demo ? closeOrb() : startDemoRef.current("")}
      aria-pressed={demo}
      title={demo ? "End demo and clear this conversation" : "Start a fresh voice session without workspace access or personal memory"}
      className={cn("whitespace-nowrap rounded-full px-2.5 py-2 text-xs font-medium", demo ? "bg-ink text-white" : "text-ink/75 hover:bg-white/80")}>
      {demo ? "End demo" : "Client demo"}
    </button>
  );

  const floating = (
    <>
      {/* The orb */}
      {!open && (
        <button
          type="button"
          onClick={openOrb}
          onPointerEnter={prefetchVoice}
          onFocus={prefetchVoice}
          aria-label={talkTo}
          title={talkTo}
          style={vars}
          className={cn("group fixed z-50 flex items-center gap-3", bottom, corner, left && "flex-row-reverse")}
        >
          <span className={cn("pointer-events-none hidden rounded-full bg-ink/85 px-3 py-1.5 text-xs font-medium text-white opacity-0 shadow-lg backdrop-blur transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100", !embedded && "sm:block")}>
            {news.length ? `${news.length === 1 ? "An update" : `${news.length} updates`} for you` : mode === "admin" ? "Ask the operations AI" : `Hi ${firstName || "there"}, talk to me`}
          </span>
          <span
            className="relative flex items-center justify-center transition-transform duration-300 group-hover:scale-110 group-focus-visible:scale-110"
            style={{ width: floatSize + 8, height: floatSize + 8, ...glow }}
            aria-hidden="true"
          >
            <span className="drop-ripple" />
            <span className="water-drop" style={{ width: floatSize, height: floatSize }} data-state="idle" />
            {news.length > 0 && (
              <span className="absolute right-0 top-0 flex size-5 items-center justify-center rounded-full bg-ink text-[10px] font-bold text-white shadow" aria-label={`${news.length} update${news.length > 1 ? "s" : ""}`}>
                {news.length}
              </span>
            )}
          </span>
        </button>
      )}

      {/* Talking: just the drop, no chat screen */}
      {open && !transcript && (
        <div role="dialog" aria-label={title} style={vars} className={cn("fixed z-50 flex flex-col gap-2", bottom, corner, left ? "items-start" : "items-end")}>
          {customizer}
          {linkOut && (
            <a
              href={linkOut.href}
              target="_blank"
              rel="noreferrer"
              onClick={() => setLinkOut(null)}
              className="glass rounded-full px-4 py-2 text-xs font-medium text-ink shadow-xl hover:bg-white/90"
            >
              {linkOut.label} ↗
            </a>
          )}
          {pending && (
            <div className="glass flex items-center gap-2 rounded-full py-1.5 pl-4 pr-1.5 text-ink shadow-xl">
              <span className="text-xs text-ink/70">{(voicePath === "Live" || voicePath === "Realtime") ? pending.summary : pending.destructive ? "Can't be undone · say \u201cconfirm\u201d, or" : "Say confirm, or"}</span>
              <button type="button" onClick={confirmTask} className="inline-flex h-8 items-center gap-1 rounded-full bg-ink px-3 text-xs font-semibold text-white hover:bg-ink/90">
                <Check className="size-3.5" /> Confirm
              </button>
              <button type="button" onClick={cancelTask} className="inline-flex h-8 items-center rounded-full border border-black/10 bg-white px-3 text-xs font-medium hover:bg-black/[0.03]">
                Cancel
              </button>
            </div>
          )}
          <div className={cn("flex items-center gap-3", left && "flex-row-reverse")}>
            <div className={cn("flex flex-col gap-2", left ? "items-start" : "items-end")}>
              <p
                role="status"
                aria-live="polite"
                className={cn(
                  "glass rounded-full px-3 py-1.5 font-mono text-[10px] uppercase tracking-[0.08em] shadow-lg",
                  error ? "text-danger" : "text-ink/65"
                )}
              >
                {demo && <span>Demo · </span>}{voicePath && !error && <span>{voicePath} · </span>}
                {error
                  ? error
                  : status === "thinking"
                    ? <span className="inline-flex items-center gap-1.5"><Loader2 className="size-3 animate-spin" /> {activity || "Thinking"}</span>
                    : status === "speaking" ? "Speaking · just talk to cut in"
                    : status === "idle" && handsFree && muted ? "Muted"
                    : status === "listening" && notForMe ? `Not answering · say “${assistantName || "hey"}” if that was for me` : LABEL[status]}
              </p>
              <div className="glass flex items-center gap-0.5 rounded-full p-1 text-ink shadow-lg">
                {demoControl}
                <button
                  type="button"
                  onClick={micPressed}
                  aria-pressed={handsFree ? !muted : status === "recording"}
                  title={handsFree ? (muted ? "Unmute" : "Mute") : status === "recording" ? "Send" : "Talk"}
                  className="rounded-full p-2 text-ink/60 hover:bg-white/80 hover:text-ink"
                >
                  {handsFree && muted ? <MicOff className="size-4" /> : <Mic className="size-4" />}
                </button>
                <button type="button" onClick={() => setCustomizing((v) => !v)} aria-pressed={customizing} title="Customize the drop" aria-label="Customize the drop" className="rounded-full p-2 text-ink/60 hover:bg-white/80 hover:text-ink">
                  <Palette className="size-4" />
                </button>
                <button type="button" onClick={() => setTranscript(true)} title="Show the conversation" aria-label="Show the conversation" className="rounded-full p-2 text-ink/60 hover:bg-white/80 hover:text-ink">
                  <MessageSquareText className="size-4" />
                </button>
                <button type="button" onClick={closeOrb} title="End" aria-label="End the conversation" className="rounded-full p-2 text-ink/60 hover:bg-white/80 hover:text-ink">
                  <X className="size-4" />
                </button>
              </div>
            </div>
            <button
              type="button"
              onClick={dropPressed}
              aria-label={status === "speaking" || status === "thinking" ? "Interrupt" : "Talk"}
              className="relative flex items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
              style={{ width: talkSize + 16, height: talkSize + 16, ...glow }}
            >
              {status !== "idle" && (
                <>
                  <span className="drop-ripple" />
                  <span className="drop-ripple [animation-delay:1.2s]" />
                </>
              )}
              <span ref={drop} className="water-drop" style={{ width: talkSize, height: talkSize }} data-state={status === "recording" ? "listening" : status} />
            </button>
          </div>
        </div>
      )}

      {/* The chat: light glass, the drop in the middle, files you can open and download */}
      {open && transcript && (
        <section
          role="dialog"
          aria-label={title}
          style={vars}
          className={cn(
            "glass fixed z-50 flex flex-col overflow-hidden rounded-[1.75rem] text-ink shadow-2xl",
            embedded
              ? "inset-2"
              : cn("inset-2 sm:inset-auto sm:bottom-6 sm:h-[min(46rem,calc(100vh-3rem))] sm:w-[28rem]", left ? "sm:left-6" : "sm:right-6")
          )}
        >
          <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-0 h-72 bg-[radial-gradient(60%_70%_at_50%_35%,color-mix(in_srgb,var(--drop-tint)_20%,transparent),transparent)]" />
          {customizer && <div className="absolute right-3 top-14 z-10">{customizer}</div>}
          <header className="relative flex items-center gap-1 px-4 pb-1 pt-3">
            <div className="min-w-0 flex-1">
              <p className="truncate font-heading text-base">{title}</p>
              <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-ink/45">
                {demo ? "Client demo · Workspace off" : mode === "admin" ? "All clients · tasks need your OK" : "Your business · tasks need your OK"}
              </p>
            </div>
            <button type="button" onClick={() => setCustomizing((v) => !v)} aria-pressed={customizing} title="Customize the drop" aria-label="Customize the drop" className={chatIcon}>
              <Palette className="size-4" />
            </button>
            <button type="button" hidden={demo} onClick={toggleVoice} aria-pressed={voiceOn} title={voiceOn ? "Voice on: replies are spoken" : "Voice off: text only"} aria-label={voiceOn ? "Turn the voice off" : "Turn the voice on"} className={chatIcon}>
              {voiceOn ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
            </button>
            <button type="button" onClick={restart} title="New conversation" aria-label="New conversation" className={chatIcon}>
              <RotateCcw className="size-4" />
            </button>
            <button type="button" onClick={() => setTranscript(false)} title="Just the drop" aria-label="Hide the chat" className={chatIcon}>
              <Minimize2 className="size-4" />
            </button>
            <button type="button" onClick={() => setTranscript(false)} title="Close the chat (still listening)" aria-label="Close the chat" className={chatIcon}>
              <X className="size-4" />
            </button>
          </header>

          <div className="relative flex flex-col items-center px-4 pb-4 pt-3">
            <button
              type="button"
              onClick={dropPressed}
              aria-label={status === "speaking" || status === "thinking" ? "Interrupt" : "Talk"}
              title={status === "speaking" || status === "thinking" ? "Tap to cut in" : "Tap to talk"}
              className="relative flex items-center justify-center rounded-full outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-default"
              style={{ width: 132, height: 132, ...glow }}
            >
              {(status === "listening" || status === "speaking" || status === "recording") && (
                <>
                  <span className="drop-ripple" />
                  <span className="drop-ripple [animation-delay:1.2s]" />
                </>
              )}
              <span
                ref={drop}
                className="water-drop"
                style={{ width: 112, height: 112 }}
                data-state={status === "recording" ? "listening" : status === "idle" ? "idle" : status}
              />
            </button>
            <p className="mt-3 font-mono text-[11px] uppercase tracking-[0.08em] text-ink/55" role="status" aria-live="polite">
              {voicePath && <span>{voicePath} · </span>}
              {status === "thinking"
                ? <span className="inline-flex items-center gap-2"><Loader2 className="size-3 animate-spin" /> {activity || "Thinking"}</span>
                : status === "idle" && voiceOn && handsFree && muted ? "Muted · tap the mic to talk"
                : status === "speaking" ? "Speaking · just talk to cut in"
                : status === "listening" && notForMe ? `Not answering · say “${assistantName || "hey"}” if that was for me` : LABEL[status]}
            </p>
          </div>

          <div className="relative flex items-center justify-center gap-2 pb-2">
            {demoControl}
            {demo && <span className="text-xs text-ink/65">Voice only · Cleared when you end</span>}
          </div>
          <div ref={scroller} className="relative flex-1 space-y-3 overflow-y-auto border-t border-black/5 bg-white/70 px-4 py-4" aria-live="polite">
            {turns.map((turn) => (
              <div key={turn.id} className={cn("flex flex-col", turn.role === "you" ? "items-end" : "items-start")}>
                {(turn.text || (status === "thinking" && turn === turns.at(-1))) && <p className={cn(
                  "max-w-[88%] whitespace-pre-line rounded-2xl px-3.5 py-2 text-sm leading-6",
                  turn.role === "you"
                    ? "bg-[color-mix(in_srgb,var(--drop-tint)_24%,white)] text-ink"
                    : "border border-black/5 bg-white text-ink/90 shadow-sm"
                )}>
                  {turn.role === "ai"
                    ? turn.text ? speakable(turn.text) : <span className="inline-flex gap-1 py-1.5" aria-label="Thinking"><Dot /><Dot delay="150ms" /><Dot delay="300ms" /></span>
                    : turn.text}
                </p>}
                {turn.files && (
                  <ul className="mt-2 w-full max-w-[88%] space-y-1.5">
                    {turn.files.map((file) => (
                      <li key={file.href}>
                        <FileCard file={file} onOpen={() => openFile(file)} onDownload={() => void download(file.href, file.title)} />
                      </li>
                    ))}
                  </ul>
                )}
                {turn.cards && (
                  <ul className="mt-2 w-full max-w-[88%] space-y-1.5">
                    {turn.cards.map((card, index) => (
                      <li key={`${card.title}-${index}`}>
                        <RecordCard card={card} onDownload={card.href?.startsWith("/api/") ? () => void download(card.href!, card.title) : undefined} />
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ))}
            {interim && (
              <div className="flex justify-end">
                <p className="max-w-[88%] rounded-2xl border border-dashed border-black/15 px-3.5 py-2 text-sm text-ink/60">{interim}</p>
              </div>
            )}
            {pending && (
              <div className="rounded-2xl border border-[color-mix(in_srgb,var(--drop-tint)_55%,transparent)] bg-white p-3 shadow-sm">
                <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-ink/50">Needs your OK</p>
                <p className="mt-1 text-sm leading-6 text-ink">{pending.summary}</p>
                <div className="mt-3 flex gap-2">
                  <button type="button" onClick={confirmTask} className="inline-flex h-9 items-center gap-1.5 rounded-full bg-ink px-4 text-sm font-semibold text-white hover:bg-ink/90">
                    <Check className="size-4" /> Confirm
                  </button>
                  <button type="button" onClick={cancelTask} className="inline-flex h-9 items-center rounded-full border border-black/10 bg-white px-4 text-sm font-medium hover:bg-black/[0.03]">
                    Cancel
                  </button>
                </div>
                <p className="mt-2 text-[11px] text-ink/45">
                  {voicePath === "Live" || voicePath === "Realtime" ? "Use the buttons above to approve or cancel." : pending.destructive ? <>This can&apos;t be undone. Say &ldquo;confirm&rdquo; or &ldquo;cancel&rdquo;.</> : <>Or say &ldquo;confirm&rdquo; or &ldquo;cancel&rdquo;.</>}
                </p>
              </div>
            )}
            {error && <p role="alert" className="text-sm text-danger">{error}</p>}
          </div>

          <form onSubmit={submitTyped} className="relative flex items-center gap-2 border-t border-black/5 bg-white/85 p-3">
            <button
              type="button"
              onClick={micPressed}
              aria-pressed={handsFree ? !muted : status === "recording"}
              title={handsFree ? (muted ? "Unmute and talk" : "Mute") : status === "recording" ? "Send" : "Talk"}
              aria-label={handsFree ? (muted ? "Unmute" : "Mute") : status === "recording" ? "Send" : "Talk"}
              className={cn(
                "flex size-11 shrink-0 items-center justify-center rounded-full border transition-colors",
                (handsFree ? !muted && voiceOn : status === "recording")
                  ? "border-transparent bg-[color-mix(in_srgb,var(--drop-tint)_35%,white)] text-ink"
                  : "border-black/10 bg-white text-ink/60 hover:text-ink"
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
              disabled={demo}
              placeholder={demo ? "Talk to the drop in demo mode" : mode === "admin" ? "Ask about any client…" : "Ask anything, or give me a task…"}
              className="h-11 min-w-0 flex-1 rounded-full border border-black/10 bg-white px-4 text-sm text-ink outline-none placeholder:text-ink/35 focus-visible:ring-2 focus-visible:ring-ring"
            />
            <button type="submit" disabled={!typed.trim() || status === "thinking"} aria-label="Send" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-ink text-white hover:bg-ink/90 disabled:opacity-40">
              <Send className="size-4" />
            </button>
          </form>
        </section>
      )}

      {/* A document the AI put on screen */}
      {open && viewer && (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-black/40 p-4 backdrop-blur-sm" onClick={() => setViewer(null)}>
          <div className="flex h-[min(52rem,calc(100vh-2rem))] w-full max-w-3xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between border-b px-4 py-2.5">
              <p className="text-sm font-semibold text-ink">{viewer.title}</p>
              <div className="flex items-center gap-1">
                <button type="button" onClick={() => void download(viewer.href, viewer.title)} className="inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium text-ink/70 hover:bg-black/5">
                  <Download className="size-3.5" /> Download
                </button>
                <a href={viewer.href} target="_blank" rel="noreferrer" className="rounded-full px-3 py-1.5 text-xs font-medium text-ink/70 hover:bg-black/5">Open in new tab</a>
                <button type="button" onClick={() => setViewer(null)} aria-label="Close" className="rounded-full p-2 text-ink/60 hover:bg-black/5">
                  <X className="size-4" />
                </button>
              </div>
            </div>
            <iframe src={viewer.href} title={viewer.title} className="flex-1" />
          </div>
        </div>
      )}
    </>
  );
  // Straight onto the screen, outside the page: nothing the page does
  // (scrolling, animations, transforms) can carry the drop along with it.
  return onScreen ? createPortal(floating, document.body) : floating;
}

const chatIcon = "rounded-full p-2 text-ink/55 transition-colors hover:bg-white/80 hover:text-ink";

function Dot({ delay = "0ms" }: { delay?: string }) {
  return <span className="size-1.5 animate-bounce rounded-full bg-ink/35" style={{ animationDelay: delay }} />;
}

/** A file from the AI: open it to look, download it to keep, right in the chat. */
function FileCard({ file, onOpen, onDownload }: { file: FileLink; onOpen: () => void; onDownload: () => void }) {
  const Icon = file.preview ? FileText : FileSpreadsheet;
  return (
    <div className="flex items-center gap-2.5 rounded-xl border border-black/5 bg-white px-3 py-2 shadow-sm">
      <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-[color-mix(in_srgb,var(--drop-tint)_22%,white)]">
        <Icon className="size-4 text-ink/70" />
      </span>
      <span className="min-w-0 flex-1 truncate text-sm text-ink">{file.title}</span>
      {file.preview && (
        <button type="button" onClick={onOpen} title="Open" aria-label={`Open ${file.title}`} className="rounded-full p-1.5 text-ink/55 hover:bg-black/5 hover:text-ink">
          <ExternalLink className="size-4" />
        </button>
      )}
      <button type="button" onClick={onDownload} title="Download" aria-label={`Download ${file.title}`} className="rounded-full p-1.5 text-ink/55 hover:bg-black/5 hover:text-ink">
        <Download className="size-4" />
      </button>
    </div>
  );
}

function RecordCard({ card, onDownload }: { card: AssistantCard; onDownload?: () => void }) {
  const body = (
    <span className="flex min-w-0 flex-1 items-center gap-2.5 text-left">
      <FileText className="size-4 shrink-0 text-ink/50" />
      <span className="min-w-0">
        <span className="block truncate text-sm text-ink">{card.title}</span>
        {card.subtitle && <span className="block truncate text-xs text-ink/50">{card.subtitle}</span>}
      </span>
    </span>
  );
  // PDFs and web sources open in a new tab so the conversation stays put.
  const link = !card.href
    ? body
    : card.href.startsWith("/api/") || /^https?:\/\//.test(card.href)
      ? <a href={card.href} target="_blank" rel="noreferrer" className="flex min-w-0 flex-1">{body}</a>
      : <Link href={card.href} className="flex min-w-0 flex-1">{body}</Link>;
  return (
    <div className="flex items-center gap-1 rounded-xl border border-black/5 bg-white px-3 py-2 shadow-sm transition-colors hover:bg-white/80">
      {link}
      {onDownload && (
        <button type="button" onClick={onDownload} title="Download" aria-label={`Download ${card.title}`} className="rounded-full p-1.5 text-ink/55 hover:bg-black/5 hover:text-ink">
          <Download className="size-4" />
        </button>
      )}
    </div>
  );
}
