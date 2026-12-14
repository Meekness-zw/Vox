"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Mic,
  MicOff,
  ArrowUp,
  Clock3,
  ArrowUpRight,
  Square,
} from "lucide-react";
import { ParticleOrb } from "@/components/dashboard/particle-orb";
import { watchForCutIn } from "@/lib/voice/browser-cut-in";
import { DEMO_GREETING, DEMO_LIMIT, DEMO_SECONDS } from "@/lib/company-demo";
import "./demo-room.css";

type State = "idle" | "listening" | "thinking" | "speaking";
type Message = { role: "assistant" | "user"; content: string };
const api = "/api/company-demo";
const questions = [
  "What could I delegate?",
  "How do approvals work?",
  "Which plan fits my business?",
];
const labels = {
  idle: "Ready",
  listening: "Listening",
  thinking: "Thinking",
  speaking: "Speaking · tap to interrupt",
};

export function DemoExperience() {
  const [state, setState] = useState<State>("idle");
  const [voice, setVoice] = useState(false);
  const [seconds, setSeconds] = useState(DEMO_SECONDS);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [text, setText] = useState("");
  const [partial, setPartial] = useState("");
  const [messages, setMessages] = useState<Message[]>([
    { role: "assistant", content: DEMO_GREETING },
  ]);
  const transcript = useRef<HTMLDivElement>(null);
  const deadline = useRef(0);
  const thread = useRef<{ proof?: string; thread?: Message[] }>({});
  const controller = useRef<AbortController | null>(null);
  const closeMic = useRef(() => {});
  const talking = useRef(false);
  const audio = useRef<HTMLAudioElement | null>(null);
  const context = useRef<AudioContext | null>(null);
  const analyser = useRef<AnalyserNode | null>(null);
  const output = useRef("");
  const ended = seconds === 0;

  const cancel = useCallback(() => {
    controller.current?.abort();
    controller.current = null;
    output.current = "";
    if (audio.current) {
      const el = audio.current;
      el.onended = el.onerror = null;
      el.pause();
      if (el.src.startsWith("blob:")) URL.revokeObjectURL(el.src);
      el.removeAttribute("src");
      window.speechSynthesis?.cancel();
    }
  }, []);
  const stop = useCallback(() => {
    closeMic.current();
    talking.current = false;
    cancel();
    setPartial("");
    setVoice(false);
    setState("idle");
  }, [cancel]);
  const sync = useCallback(
    (left: number) => {
      deadline.current = Math.min(
        deadline.current || Infinity,
        Date.now() + left * 1000,
      );
      const remaining = Math.max(
        0,
        Math.ceil((deadline.current - Date.now()) / 1000),
      );
      setSeconds(remaining);
      if (!remaining) {
        deadline.current = -1;
        stop();
      }
    },
    [stop],
  );

  useEffect(() => {
    const init = new AbortController();
    fetch(api, { signal: init.signal, cache: "no-store" })
      .then((r) => r.json())
      .then((data) => {
        if (!init.signal.aborted && typeof data.seconds === "number")
          sync(data.seconds);
      })
      .catch(() => {})
      .finally(() => {
        if (!init.signal.aborted) setReady(true);
      });
    const tick = () => {
      if (deadline.current && deadline.current > 0) {
        const left = Math.max(
          0,
          Math.ceil((deadline.current - Date.now()) / 1000),
        );
        if (!left) {
          deadline.current = -1;
          stop();
        }
        setSeconds(left);
      }
    };
    const timer = setInterval(tick, 250);
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("pagehide", stop);
    return () => {
      init.abort();
      clearInterval(timer);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("pagehide", stop);
      talking.current = false;
      closeMic.current();
      cancel();
      void context.current?.close();
      context.current = null;
      audio.current = null;
    };
  }, [cancel, stop, sync]);
  useEffect(() => {
    const el = transcript.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, partial]);

  function listen() {
    closeMic.current();
    if (!talking.current) return;
    setState("listening");
    closeMic.current = watchForCutIn({
      patient: true,
      output: () => output.current,
      interrupt: () => {
        cancel();
        setState("listening");
      },
      interim: setPartial,
      finish: (words) => {
        if (words) void ask(words);
        else listen();
      },
      unavailable: () => {
        stop();
        setError(
          "Voice input isn’t available. Check microphone permissions or type your question below.",
        );
      },
    });
  }
  async function speak(words: string, signal: AbortSignal, speed = 1) {
    if (!talking.current || signal.aborted) return;
    const done = () => {
      if (!signal.aborted) {
        output.current = "";
        setState("listening");
      }
    };
    const fallback = () => {
      if (signal.aborted) return;
      if (!window.speechSynthesis) {
        done();
        return;
      }
      const line = new SpeechSynthesisUtterance(words);
      line.rate = speed;
      line.onend = done;
      line.onerror = done;
      setState("speaking");
      window.speechSynthesis.speak(line);
    };
    try {
      const res = await fetch("/api/tts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: words, speed }),
        signal,
      });
      if (!res.ok || !res.headers.get("content-type")?.startsWith("audio/"))
        throw new Error();
      const blob = await res.blob();
      if (signal.aborted) return;
      const el = audio.current!;
      el.src = URL.createObjectURL(blob);
      el.onended = done;
      el.onerror = null;
      await el.play();
      if (!signal.aborted) setState("speaking");
    } catch {
      fallback();
    }
  }
  async function request(data: object, signal: AbortSignal) {
    const response = await fetch(api, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
      signal,
    });
    if (response.status === 410) {
      sync(0);
      throw new Error();
    }
    if (!response.ok)
      throw new Error(
        response.status === 429
          ? "Please pause for a moment before trying again."
          : "I couldn’t connect. Please try again.",
      );
    const result = await response.json();
    if (signal.aborted) throw new Error();
    sync(result.seconds);
    return result;
  }
  async function ask(input: string, opening = false) {
    const question = input.trim().slice(0, DEMO_LIMIT);
    if ((!question && !opening) || deadline.current < 0) return;
    cancel();
    const { signal } = (controller.current = new AbortController());
    setError("");
    setPartial("");
    if (!opening) {
      setText("");
      setMessages((old) => [...old, { role: "user", content: question }]);
    }
    setState("thinking");
    try {
      if (!deadline.current) await request({ action: "start" }, signal);
      if (signal.aborted) return;
      if (talking.current) {
        listen();
        if (signal.aborted) return;
        setState("thinking");
      }
      let words = DEMO_GREETING,
        speed = 1;
      if (!opening) {
        const result = await request(
          { question, voice: talking.current, ...thread.current },
          signal,
        );
        if (signal.aborted) return;
        thread.current = { proof: result.proof, thread: result.thread };
        words = result.reply;
        speed = result.speed;
        setMessages((old) => [...old, { role: "assistant", content: words }]);
      }
      if (!talking.current) {
        setState("idle");
        return;
      }
      output.current = words;
      await speak(words, signal, speed);
    } catch (e) {
      if (signal.aborted) return;
      stop();
      setError(e instanceof Error ? e.message : "Please try again.");
    }
  }
  function toggleVoice() {
    if (talking.current) {
      stop();
      return;
    }
    if (!(
      "SpeechRecognition" in window || "webkitSpeechRecognition" in window
    )) {
      setError(
        "This browser doesn’t support live speech recognition. You can still type below.",
      );
      return;
    }
    talking.current = true;
    setVoice(true);
    setError("");
    if (!audio.current) {
      audio.current = new Audio();
      try {
        const ctx = (context.current = new AudioContext());
        const node = (analyser.current = ctx.createAnalyser());
        node.fftSize = 512;
        ctx
          .createMediaElementSource(audio.current)
          .connect(node)
          .connect(ctx.destination);
      } catch {
        analyser.current = null;
      }
    }
    void context.current?.resume().catch(() => {});
    if (!deadline.current) void ask("", true);
    else listen();
  }
  const clock =
    Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
  return (
    <section className="demo-room">
      <div className="demo-stage">
        <header>
          <span className="av-label">Auvryx AI</span>
          <span className="demo-clock" role="timer">
            <Clock3 size={15} />
            {clock}
          </span>
        </header>
        <button
          className="demo-orb"
          disabled={!ready || ended || state === "thinking"}
          onClick={() => {
            if (state === "speaking") {
              cancel();
              listen();
            } else toggleVoice();
          }}
          aria-label={
            state === "speaking"
              ? "Interrupt"
              : voice
                ? "Turn off microphone"
                : "Start voice conversation"
          }
        >
          <ParticleOrb size={160} state={state} analyser={analyser} />
        </button>
        <h1>
          {ended ? (
            <>
              Thanks for <em>visiting.</em>
            </>
          ) : (
            <>
              Meet <em>Auvryx.</em>
            </>
          )}
        </h1>
        <p className="demo-hint" role="status">
          {ended
            ? "Your three-minute demo has ended."
            : !ready
              ? "Opening the room…"
              : state === "idle"
                ? "Three minutes to explore what Auvryx could do for your business."
                : labels[state]}
        </p>
        {!ended && (
          <button
            type="button"
            className="av-button av-primary"
            disabled={!ready || (!voice && state === "thinking")}
            onClick={toggleVoice}
          >
            {voice ? <MicOff /> : <Mic />}
            {voice ? "Turn off mic" : "Start talking"}
          </button>
        )}
        {ended ? (
          <div className="demo-choices">
            <Link className="av-button av-primary" href="/pricing">
              Compare plans <ArrowUpRight />
            </Link>
            <Link href="/signup">Get started</Link>
          </div>
        ) : (
          <div className="demo-questions">
            {questions.map((q) => (
              <button
                key={q}
                disabled={!ready || state === "thinking"}
                onClick={() => void ask(q)}
              >
                {q}
              </button>
            ))}
          </div>
        )}
        <div
          className="demo-log"
          role="log"
          aria-label="Conversation"
          ref={transcript}
        >
          {messages.map((m, i) => (
            <p key={i} data-role={m.role}>
              <strong>{m.role === "assistant" ? "Auvryx" : "You"}</strong>{" "}
              {m.content}
            </p>
          ))}
          {partial && <p data-role="user">{partial}</p>}
        </div>
        {!ended && error && (
          <p className="demo-alert" role="alert">
            {error}
          </p>
        )}
        {!ended && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (state !== "thinking") void ask(text);
            }}
          >
            <input
              aria-label="Ask Auvryx"
              placeholder="Ask about Auvryx…"
              maxLength={DEMO_LIMIT}
              value={text}
              onChange={(e) => setText(e.target.value)}
              disabled={!ready}
            />
            {state === "thinking" ? (
              <button
                key="stop"
                type="button"
                aria-label="Cancel response"
                onClick={stop}
              >
                <Square size={15} fill="currentColor" />
              </button>
            ) : (
              <button
                key="send"
                aria-label="Send question"
                disabled={!ready || !text.trim()}
              >
                <ArrowUp size={20} />
              </button>
            )}
          </form>
        )}
      </div>
    </section>
  );
}
