"use client";

import { useRouter } from "next/navigation";
import { CheckCircle2, SkipForward } from "lucide-react";
import { AssistantOrb } from "@/components/dashboard/assistant-orb";
import type { Orientation } from "@/lib/assistant/orientation";

/** The meeting room: the bot's drop in the middle, what it learned beside it. */
export function OrientationStageView({
  agentId,
  botName,
  business,
  firstName,
  orientation,
}: {
  agentId: string;
  botName: string;
  business: string;
  firstName: string;
  orientation: Orientation;
}) {
  const router = useRouter();
  const { status, facts, requests, summary } = orientation;

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
      <section className="flex min-h-[28rem] flex-col items-center justify-center rounded-3xl border bg-white/60 p-8 text-center">
        <h2 className="text-xl font-semibold text-ink">
          {status === "done" ? `${botName} has finished orientation` : `Meet ${botName}`}
        </h2>
        <p className="mb-8 mt-2 max-w-lg text-sm text-muted-foreground">
          {status === "done"
            ? "You can run it again any time the business changes. New answers replace the old notes."
            : `Before ${botName} talks to customers, it would like a short meeting with you: what ${business} does, where you want to take it, and how you want customers looked after. Just talk. It saves everything as you go, and you can pause at any time.`}
        </p>
        {status !== "done" && (
          <button type="button" onClick={() => router.push("/dashboard")} className="mb-4 inline-flex h-9 items-center gap-2 rounded-full px-3 text-xs text-muted-foreground transition hover:bg-black/5 hover:text-ink">
            <SkipForward className="size-3.5" />Skip for now
          </button>
        )}
        <AssistantOrb
          mode="client"
          firstName={firstName}
          stage={{ agentId, botName, business, resume: status === "in_progress", onEnd: () => router.refresh() }}
        />
      </section>

      <aside className="space-y-4">
        <div className="rounded-2xl border bg-white/60 p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">What I still need from you</p>
          {requests.length ? (
            <ul className="mt-3 space-y-2">
              {requests.map((request, index) => (
                <li key={`${request.item}-${index}`} className="text-sm">
                  <p className="font-medium text-ink">{request.item}</p>
                  {request.why && <p className="text-xs text-muted-foreground">{request.why}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">Nothing yet. Anything the bot asks for will show up here.</p>
          )}
        </div>
        <div className="rounded-2xl border bg-white/60 p-4">
          <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
            What it has learned · {facts.length}
          </p>
          {summary && <p className="mt-3 text-sm text-ink">{summary}</p>}
          {facts.length ? (
            <ul className="mt-3 max-h-80 space-y-1.5 overflow-y-auto">
              {facts.slice(-40).map((fact, index) => (
                <li key={`${fact.fact}-${index}`} className="flex gap-2 text-sm text-ink/80">
                  <CheckCircle2 className="mt-0.5 size-3.5 shrink-0 text-signal" />
                  <span><span className="text-muted-foreground">{fact.topic}:</span> {fact.fact}</span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="mt-3 text-sm text-muted-foreground">Notes appear here as you talk.</p>
          )}
        </div>
      </aside>
    </div>
  );
}
