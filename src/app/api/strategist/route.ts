import { conversationStyle, speechSpeed, styleGuidance } from "@/lib/conversation-style";
import { requireFinancialManager } from "@/lib/auth/session-cookies";
import { isVoxAdmin } from "@/lib/admin";
import { allowRequest, bodyTooLarge } from "@/lib/api-security";
import { askStrategist, MAX_STRATEGIST_TURNS } from "@/lib/strategist";
import { getAssistantName } from "@/lib/assistant/name";
import type { BotMessage } from "@/lib/python-bot";
import { BusinessAiLockedError, workspaceHasBusinessAi } from "@/lib/entitlements";
import { appendStrategistMessage, listStrategistMessages } from "@/lib/social-automation";

export const maxDuration = 90;

const MEETING_OPENING =
  "Open our business review meeting. Greet me, then walk me through how the business is doing " +
  "using the numbers you have: customer activity, bookings, and money. Point out the one thing that " +
  "needs my attention most, then ask what I want to go through.";

async function authorizedWorkspace(requestedWorkspaceId = "") {
  const session = await requireFinancialManager();
  return {
    session,
    workspaceId: requestedWorkspaceId && isVoxAdmin(session.email)
      ? requestedWorkspaceId
      : session.workspaceId,
  };
}

export async function GET(req: Request) {
  try {
    const requested = new URL(req.url).searchParams.get("workspaceId") ?? "";
    const { session, workspaceId } = await authorizedWorkspace(requested);
    if (!(await workspaceHasBusinessAi(session.workspaceId, session.email))) {
      return Response.json({ error: new BusinessAiLockedError().message }, { status: 402 });
    }
    return Response.json({ messages: (await listStrategistMessages(workspaceId)).map(({ id, role, content, sources }) => ({ id, role, content, sources })) }, {
      headers: { "cache-control": "no-store" },
    });
  } catch {
    return Response.json({ error: "Owner, Admin, or Bookkeeper access required." }, { status: 403 });
  }
}

/**
 * Private business-strategy chat. Same engine for both audiences: a client is
 * always pinned to their own workspace, while a Vox admin may target another
 * workspace to advise on it.
 */
export async function POST(req: Request) {
  if (bodyTooLarge(req, 96_000)) {
    return Response.json({ error: "Request is too large." }, { status: 413 });
  }

  let session;
  try {
    session = await requireFinancialManager();
  } catch {
    return Response.json({ error: "Owner, Admin, or Bookkeeper access required." }, { status: 403 });
  }

  if (!(await workspaceHasBusinessAi(session.workspaceId, session.email))) {
    return Response.json({ error: new BusinessAiLockedError().message }, { status: 402 });
  }

  // The model call costs money on every turn, so throttle per workspace.
  if (!(await allowRequest(req, `strategist:${session.workspaceId}`, 20))) {
    return Response.json({ error: "Too many strategist requests. Please wait a minute." }, { status: 429 });
  }

  let body: { messages?: unknown; workspaceId?: unknown; allowWebSearch?: unknown; mode?: unknown; opening?: unknown };
  try {
    body = await req.json() as typeof body;
  } catch {
    return Response.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const requested = typeof body.workspaceId === "string" ? body.workspaceId : "";
  const workspaceId = requested && isVoxAdmin(session.email) ? requested : session.workspaceId;

  const submitted: BotMessage[] = (Array.isArray(body.messages) ? body.messages : [])
    .slice(-MAX_STRATEGIST_TURNS)
    .filter((message: unknown): message is BotMessage => {
      const candidate = message as Partial<BotMessage> | null;
      return Boolean(candidate && (candidate.role === "user" || candidate.role === "assistant") &&
        typeof candidate.content === "string");
    });
  // Meeting room: replies are spoken aloud, and the meeting opens with a
  // briefing the owner never typed, so that opening prompt is not saved.
  const meeting = body.mode === "meeting";
  const opening = meeting && body.opening === true;
  const latest = opening
    ? { role: "user" as const, content: MEETING_OPENING }
    : [...submitted].reverse().find((message) => message.role === "user");
  if (!latest) {
    return Response.json({ error: "Ask the strategist a question first." }, { status: 400 });
  }

  try {
    const saved = await listStrategistMessages(workspaceId, MAX_STRATEGIST_TURNS - 1);
    const messages: BotMessage[] = [
      ...saved.map(({ role, content }): BotMessage => ({ role, content })),
      { role: "user" as const, content: latest.content },
    ].slice(-MAX_STRATEGIST_TURNS);
    if (!opening) {
      await appendStrategistMessage({ workspaceId, userId: session.userId, role: "user", content: latest.content });
    }
    // The workspace shares a strategy thread. Infer style only from the
    // signed-in person's messages, never a colleague or the generated opener.
    const preferences = conversationStyle([
      ...saved.filter(m => m.userId === session.userId),
      ...(opening ? [] : [latest]),
    ]);
    const answer = await askStrategist({
      presentation: styleGuidance(preferences),
      workspaceId,
      messages,
      allowWebSearch: body.allowWebSearch === true,
      style: meeting ? "meeting" : "chat",
      // The admin is always talking to their own assistant, even about a client.
      assistantName: isVoxAdmin(session.email)
        ? await getAssistantName(session.workspaceId, "admin")
        : await getAssistantName(workspaceId, "client"),
    });
    await appendStrategistMessage({
      workspaceId, userId: session.userId, role: "assistant", content: answer.reply,
      sources: answer.sources, model: answer.model,
    });
    return Response.json({ ...answer, speed: speechSpeed(preferences.pace) }, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json({
      error: error instanceof Error ? error.message : "The strategist could not answer.",
    }, { status: 502 });
  }
}
