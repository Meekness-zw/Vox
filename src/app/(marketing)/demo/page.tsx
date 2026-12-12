import type { Metadata } from "next";
import { Check, Mic } from "lucide-react";
import { DemoExperience } from "@/components/chat/demo-experience";

export const metadata: Metadata = {
  title: "Live demo",
  alternates: { canonical: "/demo" },
  openGraph: { title: "Talk to an Auvryx AI agent", url: "/demo" },
  description:
    "Talk to a live Auvryx AI voice agent in your browser, or chat with it. It is trained on a sample dental practice knowledge base.",
};

const points = [
  "Speak to it out loud. It listens and replies with its voice",
  "Trained on a sample 'Bright Smile Dental' knowledge base",
  "Answers about services, pricing, hours & insurance",
  "Captures leads and walks through booking",
];

export default function DemoPage() {
  return (
    <div className="mx-auto grid max-w-7xl gap-3 px-3 pb-3 sm:gap-4 sm:px-4 sm:pb-4 lg:grid-cols-[1fr_1.1fr]">
      <div className="glass-dark relative flex flex-col justify-between overflow-hidden rounded-[2rem] p-8 text-white sm:p-12">
        <div className="absolute -bottom-32 -left-32 size-96 rounded-full bg-signal/15 blur-3xl" aria-hidden="true" />
        <div className="relative">
          <span className="font-mono text-xs font-medium uppercase tracking-[0.08em] text-white/60">
            Live demo
          </span>
          <h1 className="mt-5 text-5xl font-semibold leading-[1.06] tracking-[-0.025em] sm:text-6xl">
            Talk to a live AI agent
          </h1>
          <p className="mt-6 text-lg leading-8 text-white/65">
            Hit <strong className="text-white">Start voice call</strong> and just talk. It runs on the same
            engine that powers Auvryx phone, website chat, WhatsApp, and SMS. Ask it
            anything a customer might.
          </p>
          <ul className="mt-8 space-y-3">
            {points.map((p) => (
              <li key={p} className="flex items-start gap-3 text-base text-white/85">
                <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-signal text-signal-foreground">
                  <Check className="size-3" strokeWidth={3} />
                </span>
                {p}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative mt-10 flex items-start gap-3 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm leading-6 text-white/60">
          <Mic className="mt-0.5 size-4 shrink-0 text-signal" />
          <span>
            Voice runs in your browser (Chrome, Edge, or Safari) and asks for mic
            permission the first time. Prefer typing? Switch to the{" "}
            <strong className="text-white">Chat</strong> tab, which works everywhere.
          </span>
        </p>
      </div>

      <div className="glass rounded-[2rem] p-4 sm:p-8">
        <DemoExperience />
      </div>
    </div>
  );
}
