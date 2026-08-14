"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { Globe, Loader2, Send, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

type Source = { title: string; url: string };
type Turn = {
  id: string;
  role: "user" | "assistant";
  content: string;
  sources?: Source[];
};

const STARTERS = [
  "Where am I losing the most sales right now?",
  "Plan my social posts for the next two weeks.",
  "What should I change to grow revenue this month?",
  "Which of my services should I promote hardest?",
];

/**
 * Private strategy chat. `workspaceId` is only honoured for Vox admins by the
 * API, so passing it from an admin screen advises that client's workspace
 * while a client's own dashboard stays pinned to their workspace.
 */
export function StrategistChat({ workspaceId, heading = "Business strategist" }: {
  workspaceId?: string;
  heading?: string;
}) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [webSearch, setWebSearch] = useState(false);
  const [error, setError] = useState("");
  const endRef = useRef<HTMLDivElement>(null);
  const turnCounter = useRef(0);
  const nextId = (role: string) => `${role}_${(turnCounter.current += 1)}`;

  useEffect(() => {
    let cancelled = false;
    const query = workspaceId ? `?workspaceId=${encodeURIComponent(workspaceId)}` : "";
    void fetch(`/api/strategist${query}`, { cache: "no-store" })
      .then(async (response) => {
        const data = await response.json() as { messages?: Turn[]; error?: string };
        if (!response.ok) throw new Error(data.error || "Strategy history could not be loaded.");
        if (!cancelled && Array.isArray(data.messages)) setTurns(data.messages);
      })
      .catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : "Strategy history could not be loaded."); });
    return () => { cancelled = true; };
  }, [workspaceId]);

  async function ask(question: string) {
    const text = question.trim();
    if (!text || busy) return;
    setError("");
    const outgoing: Turn = { id: nextId("u"), role: "user", content: text };
    const history = [...turns, outgoing];
    setTurns(history);
    setInput("");
    setBusy(true);
    try {
      const response = await fetch("/api/strategist", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          allowWebSearch: webSearch,
          messages: history.map(({ role, content }) => ({ role, content })),
        }),
      });
      const data = await response.json() as { reply?: string; sources?: Source[]; error?: string };
      if (!response.ok) throw new Error(data.error || "The strategist could not answer.");
      setTurns((current) => [...current, {
        id: nextId("a"),
        role: "assistant",
        content: String(data.reply ?? ""),
        sources: Array.isArray(data.sources) ? data.sources : [],
      }]);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "The strategist could not answer.");
    } finally {
      setBusy(false);
      requestAnimationFrame(() => endRef.current?.scrollIntoView({ behavior: "smooth" }));
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" />
          {heading}
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Ask about growth, pricing, or what to post. Answers use this workspace&apos;s own
          profile, bookkeeping totals, and conversation activity — never customer records.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="max-h-[26rem] space-y-3 overflow-y-auto" aria-live="polite">
          {!turns.length && (
            <div className="space-y-2">
              <p className="text-sm text-muted-foreground">Try one of these:</p>
              <div className="flex flex-wrap gap-2">
                {STARTERS.map((starter) => (
                  <button
                    key={starter}
                    type="button"
                    onClick={() => void ask(starter)}
                    className="rounded-full border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-muted"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          )}

          {turns.map((turn) => (
            <div key={turn.id} className={turn.role === "user" ? "flex justify-end" : undefined}>
              <div
                className={`max-w-[90%] whitespace-pre-wrap rounded-xl px-3 py-2 text-sm ${
                  turn.role === "user"
                    ? "bg-primary text-primary-foreground"
                    : "bg-muted"
                }`}
              >
                {turn.content}
                {Boolean(turn.sources?.length) && (
                  <div className="mt-2 space-y-1 border-t pt-2">
                    {turn.sources!.map((source) => (
                      <a
                        key={source.url}
                        href={source.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="block truncate text-xs text-primary underline"
                      >
                        {source.title}
                      </a>
                    ))}
                  </div>
                )}
              </div>
            </div>
          ))}

          {busy && (
            <div className="flex items-center gap-2 text-xs text-muted-foreground">
              <Loader2 className="size-3 animate-spin" />
              Thinking through your numbers…
            </div>
          )}
          <div ref={endRef} />
        </div>

        {error && <p className="text-sm text-destructive">{error}</p>}

        <form
          onSubmit={(event: FormEvent) => { event.preventDefault(); void ask(input); }}
          className="space-y-2"
        >
          <div className="flex gap-2">
            <input
              value={input}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Ask your strategist…"
              maxLength={4000}
              className="h-10 flex-1 rounded-md border bg-background px-3 text-sm"
            />
            <Button type="submit" disabled={busy || !input.trim()}>
              <Send className="size-4" />
            </Button>
          </div>
          <label className="flex items-center gap-2 text-xs text-muted-foreground">
            <input
              type="checkbox"
              checked={webSearch}
              onChange={(event) => setWebSearch(event.target.checked)}
            />
            <Globe className="size-3" />
            Search the web for market evidence (slower, costs more, adds citations)
          </label>
        </form>
      </CardContent>
    </Card>
  );
}
