import { assistantSession } from "@/lib/assistant/request-session";
import { allowRequest } from "@/lib/api-security";
import { assistantContextFor, baseContextFor } from "@/lib/assistant/access";
import { requestListenToken } from "@/lib/python-bot";

/**
 * A single-use token for live transcription: the drop streams the
 * microphone to ElevenLabs Scribe, which is far more accurate than the
 * browser's own speech recognition. Tokens work once and expire in 15 minutes.
 */
export async function POST(req: Request) {
  const session = await assistantSession(req);
  if (!session) return Response.json({ error: "Please sign in again." }, { status: 401 });
  // Orientation meetings (any plan, owners and admins) listen too.
  const ctx = (await assistantContextFor(session))
    ?? (!session.embedded && ["Owner", "Admin"].includes(session.role ?? "") ? baseContextFor(session) : null);
  if (!ctx) return Response.json({ error: "Not available." }, { status: 403 });
  if (!(await allowRequest(req, `assistant-listen:${ctx.userId}`, 40))) {
    return Response.json({ error: "Too many requests." }, { status: 429 });
  }
  const token = await requestListenToken();
  if (!token) return Response.json({ error: "listening_unavailable" }, { status: 503 });
  return Response.json({ token }, { headers: { "cache-control": "no-store" } });
}
