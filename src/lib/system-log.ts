import { createHash } from "node:crypto";
import { sql } from "@/lib/db";
import { scrub } from "@/lib/scrub";

const recent = new Map<string, number>();

/** Save a server error, grouped with others like it. Never throws. */
export async function recordError(input: { source: string; route?: string; message: string; stack?: string }) {
  if (!sql) return;
  const message = scrub(input.message).slice(0, 1500);
  const route = scrub(input.route ?? "").split("?")[0].slice(0, 300);
  if (!message.trim()) return;
  const like = message.replace(/[0-9a-f]{8}-[0-9a-f-]{27,}|\d+/gi, "#");
  const id = createHash("sha256").update(`${input.source}|${route}|${like}`).digest("hex").slice(0, 32);
  // A burst of the same error must not become a burst of writes.
  if (Date.now() - (recent.get(id) ?? 0) < 5_000) return;
  recent.set(id, Date.now());
  if (recent.size > 500) recent.delete(recent.keys().next().value!);
  try {
    await sql`
      insert into system_errors (id, source, route, message, stack)
      values (${id}, ${input.source}, ${route}, ${message}, ${scrub(input.stack ?? "").slice(0, 4000)})
      on conflict (id) do update set seen = system_errors.seen + 1, last_seen = now(),
        message = excluded.message, stack = excluded.stack`;
    if (Math.random() < 0.02) await sql`delete from system_errors where last_seen < now() - interval '30 days'`;
  } catch {
    // The database is down or the table isn't there yet. The host's own log still has it.
  }
}

/** Keep the server alive until a log write lands (Vercel freezes it otherwise). */
function keepAlive(work: Promise<unknown>) {
  const holder = (globalThis as Record<symbol, { get?: () => { waitUntil?: (p: Promise<unknown>) => void } | undefined } | undefined>)[Symbol.for("@vercel/request-context")];
  holder?.get?.()?.waitUntil?.(work);
}

/** Errors the code caught and logged itself count too. */
export function captureConsoleErrors() {
  const original = console.error;
  console.error = (...parts: unknown[]) => {
    original(...parts);
    try {
      const error = parts.find((p): p is Error => p instanceof Error);
      const message = parts.map((p) => (p instanceof Error ? p.message : typeof p === "string" ? p : JSON.stringify(p) ?? "")).join(" ");
      keepAlive(recordError({ source: "logged", message, stack: error?.stack }));
    } catch {
      // Logging must never break the request.
    }
  };
}
