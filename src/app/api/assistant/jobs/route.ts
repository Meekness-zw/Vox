import { assistantSession } from "@/lib/assistant/request-session";
import { jobsFor, markAnnounced } from "@/lib/assistant/jobs";

/** Background work the AI is doing for this person, so the drop can tell them when it's done. */
export async function GET(req: Request) {
  const session = await assistantSession(req);
  if (!session) return Response.json({ running: [], finished: [] }, { status: 401 });
  return Response.json(await jobsFor(session.userId), { headers: { "cache-control": "no-store" } });
}

/** They've been told: don't announce these again. */
export async function POST(req: Request) {
  const session = await assistantSession(req);
  if (!session) return Response.json({ error: "Sign in first." }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as { ids?: unknown };
  const ids = Array.isArray(body.ids) ? body.ids.filter((id): id is string => typeof id === "string").slice(0, 50) : [];
  await markAnnounced(session.userId, ids);
  return Response.json({ ok: true });
}
