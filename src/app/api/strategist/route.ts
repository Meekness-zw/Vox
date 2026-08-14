import { requireFinancialManager } from "@/lib/auth/session-cookies";
import { isVoxAdmin } from "@/lib/admin";
import { allowRequest, bodyTooLarge } from "@/lib/api-security";
import { askStrategist, MAX_STRATEGIST_TURNS } from "@/lib/strategist";
import type { BotMessage } from "@/lib/python-bot";
import { appendStrategistMessage, listStrategistMessages } from "@/lib/social-automation";

export const maxDuration = 90;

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
    const { workspaceId } = await authorizedWorkspace(requested);
    return Response.json({ messages: await listStrategistMessages(workspaceId) }, {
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

  // The model call costs money on every turn, so throttle per workspace.
  if (!(await allowRequest(req, `strategist:${session.workspaceId}`, 20))) {
    return Response.json({ error: "Too many strategist requests. Please wait a minute." }, { status: 429 });
  }

  let body: { messages?: unknown; workspaceId?: unknown; allowWebSearch?: unknown };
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
  const latest = [...submitted].reverse().find((message) => message.role === "user");
  if (!latest) {
    return Response.json({ error: "Ask the strategist a question first." }, { status: 400 });
  }

  try {
    const saved = await listStrategistMessages(workspaceId, MAX_STRATEGIST_TURNS - 1);
    const messages: BotMessage[] = [
      ...saved.map(({ role, content }): BotMessage => ({ role, content })),
      { role: "user" as const, content: latest.content },
    ].slice(-MAX_STRATEGIST_TURNS);
    await appendStrategistMessage({ workspaceId, userId: session.userId, role: "user", content: latest.content });
    const answer = await askStrategist({
      workspaceId,
      messages,
      allowWebSearch: body.allowWebSearch === true,
    });
    await appendStrategistMessage({
      workspaceId, userId: session.userId, role: "assistant", content: answer.reply,
      sources: answer.sources, model: answer.model,
    });
    return Response.json(answer, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json({
      error: error instanceof Error ? error.message : "The strategist could not answer.",
    }, { status: 502 });
  }
}
