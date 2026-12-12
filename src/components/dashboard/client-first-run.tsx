"use client";

import Link from "next/link";
import { useState } from "react";
import { ArrowRight, CheckCircle2, Circle, Droplet, SkipForward } from "lucide-react";

/** A small first-login guide; dismissing it never marks orientation complete. */
export function ClientFirstRun({
  agentId,
  agentName,
  orientationStatus,
  welcome,
}: {
  agentId: string;
  agentName: string;
  orientationStatus: "not_started" | "in_progress" | "done";
  welcome: boolean;
}) {
  const [dismissed, setDismissed] = useState(false);
  if (dismissed) return null;

  const orientationHref = `/dashboard/agents/${encodeURIComponent(agentId)}/orientation`;
  const testingHref = `/dashboard/agents/${encodeURIComponent(agentId)}`;
  const nextHref = orientationStatus === "done" ? testingHref : orientationHref;
  return (
    <section aria-labelledby="first-run-title" className="relative overflow-hidden rounded-3xl border border-ink/10 bg-white/65 p-5 shadow-sm sm:p-7">
      <div className="pointer-events-none absolute -right-12 -top-16 size-56 rounded-full bg-signal/15 blur-3xl" />
      <div className="relative flex flex-col gap-6 lg:flex-row lg:items-center lg:justify-between">
        <div className="max-w-xl">
          <p className="font-mono text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            {orientationStatus === "done" ? "Orientation complete" : welcome ? "Welcome to your Auvryx dashboard" : "Your assistant is ready to meet you"}
          </p>
          <h2 id="first-run-title" className="mt-2 text-xl font-semibold text-ink sm:text-2xl">
            {orientationStatus === "done" ? `Next, review ${agentName} and connect your channels` : `Let’s get ${agentName} ready for your business`}
          </h2>
          <p className="mt-2 text-sm leading-6 text-muted-foreground">
            {orientationStatus === "done"
              ? "Check the answers, then connect the channels that are available for your plan. Anything not available yet can wait; it will not erase what your bot learned."
              : `Start with a short conversation. ${agentName} will learn how your business works, what customers need, and how you want them treated. You can pause or skip it and come back later.`}
          </p>
          <ol className="mt-5 grid gap-3 sm:grid-cols-3" aria-label="Getting started steps">
            <li>
              <Link href={orientationHref} className={`block h-full rounded-2xl border p-3 transition ${orientationStatus === "done" ? "border-ink/5 bg-white/55 hover:bg-white/90" : "border-signal/50 bg-signal/10 hover:bg-signal/20"}`}>
                <span className="flex items-center justify-between gap-2 text-xs font-semibold"><span className="flex items-center gap-2">{orientationStatus === "done" ? <CheckCircle2 className="size-4" /> : <Droplet className="size-4" />}1 · Meet your bot</span><ArrowRight className="size-3.5" /></span>
                <p className="mt-1 text-xs text-muted-foreground">Teach it about your business.</p>
              </Link>
            </li>
            <li>
              <Link href={testingHref} className={`block h-full rounded-2xl border p-3 transition ${orientationStatus === "done" ? "border-signal/50 bg-signal/10 hover:bg-signal/20" : "border-ink/5 bg-white/55 hover:bg-white/90"}`}>
                <span className="flex items-center justify-between gap-2 text-xs font-semibold"><span className="flex items-center gap-2">{orientationStatus === "done" ? <Droplet className="size-4" /> : <Circle className="size-4" />}2 · Review and test</span><ArrowRight className="size-3.5" /></span>
                <p className="mt-1 text-xs text-muted-foreground">Check its answers before customers use it.</p>
              </Link>
            </li>
            <li>
              <Link href="/dashboard/settings" className="block h-full rounded-2xl border border-ink/5 bg-white/55 p-3 transition hover:bg-white/90">
                <span className="flex items-center justify-between gap-2 text-xs font-semibold"><span className="flex items-center gap-2"><Circle className="size-4" />3 · Connect channels</span><ArrowRight className="size-3.5" /></span>
                <p className="mt-1 text-xs text-muted-foreground">Connect each available channel when ready.</p>
              </Link>
            </li>
          </ol>
        </div>
        <div className="flex shrink-0 flex-col items-center gap-3 self-center lg:mr-4">
          <Link href={nextHref} aria-label={orientationStatus === "done" ? `Review and test ${agentName}` : `Click the drop to start orientation with ${agentName}`} className="group relative rounded-full p-3 outline-none focus-visible:ring-2 focus-visible:ring-signal">
            <span className="drop-ripple" aria-hidden="true" />
            <span className="water-drop transition-transform duration-300 group-hover:scale-105" data-state="idle" style={{ width: 92, height: 92 }} aria-hidden="true" />
          </Link>
          <Link href={nextHref} className="inline-flex h-10 items-center gap-2 rounded-full bg-ink px-4 text-sm font-semibold text-white transition hover:bg-ink/85">
            {orientationStatus === "done" ? <CheckCircle2 className="size-4" /> : <Droplet className="size-4" />}{orientationStatus === "done" ? "Review and test" : "Start orientation"}<ArrowRight className="size-4" />
          </Link>
          <button type="button" onClick={() => setDismissed(true)} className="inline-flex h-9 items-center gap-2 rounded-full px-3 text-xs text-muted-foreground transition hover:bg-black/5 hover:text-ink">
            <SkipForward className="size-3.5" />Skip for now
          </button>
        </div>
      </div>
      {orientationStatus === "in_progress" && (
        <p className="relative mt-4 border-t border-ink/5 pt-3 text-xs text-muted-foreground">
          Your last conversation was saved. Continue whenever you&apos;re ready.
        </p>
      )}
    </section>
  );
}
