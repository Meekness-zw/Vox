import { assistantSession } from "@/lib/assistant/request-session";
import type { HostPage } from "@/lib/assistant/types";
import { allowRequest, bodyTooLarge } from "@/lib/api-security";
import { assistantContextFor, baseContextFor } from "@/lib/assistant/access";
import { orientationAgentFor, orientationTurn } from "@/lib/assistant/orientation";
import { assistantTurn, confirmAssistantTask, warmAssistant, type AssistantEvent } from "@/lib/assistant/engine";
import { after } from "next/server";
import { learnStyle, reflectOnConversation, shouldLearn } from "@/lib/assistant/style";
import { judgeAddressed, judgeInterjection } from "@/lib/assistant/interjection";
import { getAssistantName } from "@/lib/assistant/name";
import type { AssistantTurnMessage } from "@/lib/python-bot";

// Long enough for background work (a bot build) started from a confirmed task.
export const maxDuration = 300;

/**
 * The dashboard orb. A client talks with their Business AI about their own
 * business; the Auvryx admin talks with the platform operations AI. Tasks
 * only run through `confirm`, with a token the server issued for that task.
 */
export async function POST(req: Request) {
  if (bodyTooLarge(req, 200_000)) return Response.json({ error: "Request is too large." }, { status: 413 });
  const session = await assistantSession(req);
  if (!session) return Response.json({ error: "Please sign in again." }, { status: 401 });

  let body: { messages?: unknown; warm?: unknown; voice?: unknown; confirm?: unknown; orientation?: unknown; reflect?: unknown; interjection?: unknown; addressed?: unknown; hostPage?: unknown };
  try {
    body = await req.json() as typeof body;
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }

  // A new bot's orientation interview: any plan, owners and admins only.
  const orientationId = typeof body.orientation === "string" && !session.embedded ? body.orientation : "";
  const orientationCtx = orientationId ? baseContextFor(session) : null;
  const orientationAgent = orientationCtx ? await orientationAgentFor(orientationCtx, orientationId) : null;
  if (orientationId && !orientationAgent) {
    return Response.json({ error: "Only the business's owner or an admin can run this bot's orientation." }, { status: 403 });
  }

  const found = orientationCtx ?? await assistantContextFor(session);
  // On their own website, the drop sends the page it sits on with each turn.
  const host = session.embedded ? hostPageOf(body.hostPage) : undefined;
  const ctx = found && host ? { ...found, host } : found;
  if (!ctx) {
    return Response.json({
      error: "Your AI is included from the Growth plan once your bot is live.",
    }, { status: 403 });
  }
  // Every turn costs a model call, so keep it human-paced.
  if (!(await allowRequest(req, `assistant:${ctx.userId}`, 30))) {
    return Response.json({ error: "Let's slow down a little. Try again in a minute." }, { status: 429 });
  }
  const messages = (Array.isArray(body.messages) ? body.messages : []) as AssistantTurnMessage[];
  const voice = body.voice === true;
  // They spoke while the AI was busy: work out what they meant before acting on it.
  if (body.interjection && typeof body.interjection === "object") {
    const i = body.interjection as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" ? v : "");
    const kind = await judgeInterjection({
      said: str(i.said),
      aiSaying: str(i.aiSaying),
      lastRequest: str(i.lastRequest),
      busy: i.busy === "thinking" ? "thinking" : "speaking",
      name: await getAssistantName(ctx.workspaceId, ctx.mode).catch(() => undefined),
    }).catch(() => "answer" as const);
    return Response.json({ kind }, { headers: { "cache-control": "no-store" } });
  }
  // The AI was quiet and the always-open mic heard someone: were they talking to it?
  if (body.addressed && typeof body.addressed === "object") {
    const a = body.addressed as Record<string, unknown>;
    const toMe = await judgeAddressed({
      said: typeof a.said === "string" ? a.said : "",
      recent: typeof a.recent === "string" ? a.recent : "",
      name: await getAssistantName(ctx.workspaceId, ctx.mode).catch(() => undefined),
    }).catch(() => true); // can't tell: answer rather than ignore them
    return Response.json({ toMe }, { headers: { "cache-control": "no-store" } });
  }
  // The conversation ended: learn from all of it, in the background.
  if (body.reflect === true && !orientationAgent) {
    const conversation = messages.filter(
      (m): m is AssistantTurnMessage =>
        Boolean(m) && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && !m.content.startsWith("[TOOL_RESULT]"),
    ).slice(-40);
    after(() => reflectOnConversation(ctx, conversation).catch((error) => console.error("Assistant reflection failed", error)));
    return Response.json({ ok: true }, { status: 202 });
  }
  if (body.warm === true) {
    await warmAssistant(ctx).catch(() => undefined);
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  }

  // Learn how this person likes to talk, after the reply has gone out.
  const said = messages.filter(
    (m): m is AssistantTurnMessage =>
      Boolean(m) && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && !m.content.startsWith("[TOOL_RESULT]"),
  );
  if (!body.confirm && !orientationAgent && shouldLearn(said)) {
    after(() => learnStyle(ctx, said).catch((error) => console.error("Assistant style learning failed", error)));
  }

  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let open = true;
      const emit = (event: AssistantEvent) => {
        if (!open) return;
        try { controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`)); } catch { open = false; }
      };
      try {
        if (orientationAgent && orientationCtx) {
          await orientationTurn({ ctx: orientationCtx, agent: orientationAgent, messages, voice, emit });
        } else if (typeof body.confirm === "string" && body.confirm) {
          await confirmAssistantTask({ ctx, token: body.confirm, messages, voice, emit });
        } else {
          await assistantTurn({ ctx, messages, voice, emit, signal: req.signal });
        }
        emit({ type: "done" });
      } catch (error) {
        if (!req.signal.aborted || body.confirm) {
          console.error("Assistant turn failed", error);
          emit({ type: "error", message: error instanceof Error ? error.message : "Your AI could not answer just now." });
        }
      }
      open = false;
      try { controller.close(); } catch {}
    },
  });
  // Words go out as they are written; nothing may buffer them.
  return new Response(stream, {
    headers: {
      "content-type": "application/x-ndjson; charset=utf-8",
      "cache-control": "no-store, no-transform",
      "x-accel-buffering": "no",
    },
  });
}

function hostPageOf(raw: unknown): HostPage | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const p = raw as Record<string, unknown>;
  if (typeof p.url !== "string" || !/^https?:\/\//.test(p.url)) return undefined;
  return {
    url: p.url.slice(0, 500),
    title: typeof p.title === "string" ? p.title.slice(0, 200) : "",
    text: typeof p.text === "string" ? p.text.slice(0, 12_000) : "",
  };
}
