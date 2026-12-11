import { getSession } from "@/lib/auth/session-cookies";
import { allowRequest } from "@/lib/api-security";
import { assistantContextFor } from "@/lib/assistant/access";
import { requestVoiceToken } from "@/lib/python-bot";

/**
 * A single-use token for the orb's live ElevenLabs voice. The browser opens
 * the voice connection itself, so speech starts with the first words the AI
 * writes. Tokens expire after 15 minutes and work once.
 */
export async function POST(req: Request) {
  const session = await getSession();
  if (!session) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const ctx = await assistantContextFor(session);
  if (!ctx) return Response.json({ error: "Not available." }, { status: 403 });
  if (!(await allowRequest(req, `assistant-voice:${ctx.userId}`, 40))) {
    return Response.json({ error: "Too many requests." }, { status: 429 });
  }
  const voice = await requestVoiceToken(ctx.mode);
  if (!voice) return Response.json({ error: "voice_unavailable" }, { status: 503 });
  return Response.json(voice, { headers: { "cache-control": "no-store" } });
}
