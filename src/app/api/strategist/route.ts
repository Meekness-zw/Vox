import { requireFinancialManager } from "@/lib/auth/session-cookies";
import { isVoxAdmin } from "@/lib/admin";
import { allowRequest, bodyTooLarge } from "@/lib/api-security";
import { askStrategist, MAX_STRATEGIST_TURNS } from "@/lib/strategist";
import type { BotMessage } from "@/lib/python-bot";

export const maxDuration = 90;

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

  const messages: BotMessage[] = (Array.isArray(body.messages) ? body.messages : [])
    .slice(-MAX_STRATEGIST_TURNS)
    .filter((message: unknown): message is BotMessage => {
      const candidate = message as Partial<BotMessage> | null;
      return Boolean(candidate && (candidate.role === "user" || candidate.role === "assistant") &&
        typeof candidate.content === "string");
    });
  if (!messages.length) {
    return Response.json({ error: "Ask the strategist a question first." }, { status: 400 });
  }

  try {
    const answer = await askStrategist({
      workspaceId,
      messages,
      allowWebSearch: body.allowWebSearch === true,
    });
    return Response.json(answer, { headers: { "cache-control": "no-store" } });
  } catch (error) {
    return Response.json({
      error: error instanceof Error ? error.message : "The strategist could not answer.",
    }, { status: 502 });
  }
}
