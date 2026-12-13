import { getVoicePace } from "@/lib/assistant/style";
import { assistantSession } from "@/lib/assistant/request-session";
import { allowRequest } from "@/lib/api-security";
import { assistantContextFor, baseContextFor } from "@/lib/assistant/access";
import { orientationAgentFor } from "@/lib/assistant/orientation";
import { resolveElevenLabsVoiceId } from "@/lib/voice/elevenlabs-voices";
import { requestVoiceToken } from "@/lib/python-bot";
import { getAssistantVoice } from "@/lib/assistant/voice-choice";

/**
 * A single-use token for the orb's live ElevenLabs voice. The browser opens
 * the voice connection itself, so speech starts with the first words the AI
 * writes. Tokens expire after 15 minutes and work once.
 */
export async function POST(req: Request) {
  const session = await assistantSession(req);
  if (!session) return Response.json({ error: "Please sign in again." }, { status: 401 });
  // In a bot's orientation, the bot speaks in its own voice.
  const orientationId = new URL(req.url).searchParams.get("orientation") ?? "";
  const agent = orientationId && !session.embedded
    ? await orientationAgentFor(baseContextFor(session), orientationId)
    : null;
  if (orientationId && !agent) return Response.json({ error: "Not available." }, { status: 403 });
  const ctx = agent ? baseContextFor(session) : await assistantContextFor(session);
  if (!ctx) return Response.json({ error: "Not available." }, { status: 403 });
  if (!(await allowRequest(req, `assistant-voice:${ctx.userId}`, 40))) {
    return Response.json({ error: "Too many requests." }, { status: 429 });
  }
  const [voice, chosen, pace] = await Promise.all([
    requestVoiceToken(agent ? "client" : ctx.mode),
    agent ? null : getAssistantVoice(ctx.workspaceId),
    agent ? undefined : getVoicePace(ctx),
  ]);
  if (voice && agent?.voice) voice.voiceId = resolveElevenLabsVoiceId(agent.voice);
  // Everywhere else, the one voice the business chose for its AI.
  if (voice && chosen) voice.voiceId = chosen.id;
  if (!voice) return Response.json({ error: "voice_unavailable" }, { status: 503 });
  return Response.json({ ...voice, pace }, { headers: { "cache-control": "no-store" } });
}
