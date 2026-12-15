import { assistantSession } from "@/lib/assistant/request-session";
import { syncCodeJobs } from "@/lib/assistant/code-tools";
import { isVoxAdmin } from "@/lib/admin";
import { jobsFor, markAnnounced } from "@/lib/assistant/jobs";

/** Background work the AI is doing for this person, so the drop can tell them when it's done. */
export async function GET(req: Request) {
  const session = await assistantSession(req);
  if (!session) return Response.json({ running: [], finished: [] }, { status: 401 });
  if (isVoxAdmin(session.email)) await syncCodeJobs(session).catch((e) => console.error("Code fix status failed", e));
  return Response.json(await jobsFor(session), { headers: { "cache-control": "no-store" } });
}

/** They've been told: don't announce these again. */
export async function POST(req: Request) {
  const session = await assistantSession(req);
  if (!session) return Response.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { ids?: unknown };
  const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === "string").slice(0, 50) : [];
  await markAnnounced(session, ids);
  return Response.json({ ok: true });
}
