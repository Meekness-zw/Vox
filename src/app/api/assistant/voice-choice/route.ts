import { assistantSession } from "@/lib/assistant/request-session";
import { assistantContextFor, baseContextFor } from "@/lib/assistant/access";
import { allowRequest } from "@/lib/api-security";
import { defaultAssistantVoiceId } from "@/lib/python-bot";
import { cleanVoice, getAssistantVoice, setAssistantVoice } from "@/lib/assistant/voice-choice";

/**
 * The business's AI voice. Everyone in the workspace hears the same one;
 * the Owner or an Admin (or the Auvryx admin, for their own AI) changes it.
 */
async function contextOf(req: Request) {
  const session = await assistantSession(req);
  if (!session) return null;
  return (await assistantContextFor(session)) ?? baseContextFor(session);
}

const canChange = (ctx: { mode: string; role: string }) => ctx.mode === "admin" || ["Owner", "Admin"].includes(ctx.role);

export async function GET(req: Request) {
  const ctx = await contextOf(req);
  if (!ctx) return Response.json({ error: "Please sign in again." }, { status: 401 });
  return Response.json({
    chosen: await getAssistantVoice(ctx.workspaceId),
    defaultId: defaultAssistantVoiceId(ctx.mode),
    canChange: canChange(ctx),
  }, { headers: { "cache-control": "no-store" } });
}

export async function POST(req: Request) {
  const ctx = await contextOf(req);
  if (!ctx) return Response.json({ error: "Please sign in again." }, { status: 401 });
  if (!canChange(ctx)) return Response.json({ error: "Only the Owner or an Admin can change the voice." }, { status: 403 });
  if (!(await allowRequest(req, `assistant-voice-choice:${ctx.userId}`, 30))) {
    return Response.json({ error: "Too many requests." }, { status: 429 });
  }
  let body: unknown;
  try { body = await req.json(); } catch { return Response.json({ error: "Invalid JSON body" }, { status: 400 }); }
  const reset = Boolean(body && typeof body === "object" && (body as { reset?: unknown }).reset === true);
  const voice = reset ? null : cleanVoice(body);
  if (!reset && !voice) return Response.json({ error: "Pick a voice from the list." }, { status: 400 });
  await setAssistantVoice(ctx.workspaceId, voice);
  return Response.json({ chosen: voice });
}
