import { getSession } from "@/lib/auth/session-cookies";
import { allowRequest, bodyTooLarge } from "@/lib/api-security";
import { assistantContextFor } from "@/lib/assistant/access";
import { assistantTurn, confirmAssistantTask, warmAssistant, type AssistantEvent } from "@/lib/assistant/engine";
import { after } from "next/server";
import { learnStyle, shouldLearn } from "@/lib/assistant/style";
import type { AssistantTurnMessage } from "@/lib/python-bot";

export const maxDuration = 120;

/**
 * The dashboard orb. A client talks with their Business AI about their own
 * business; the Auvryx admin talks with the platform operations AI. Tasks
 * only run through `confirm`, with a token the server issued for that task.
 */
export async function POST(req: Request) {
  if (bodyTooLarge(req, 200_000)) return Response.json({ error: "Request is too large." }, { status: 413 });
  const session = await getSession();
  if (!session) return Response.json({ error: "Please sign in again." }, { status: 401 });
  const ctx = await assistantContextFor(session);
  if (!ctx) {
    return Response.json({
      error: "Your AI is included from the Growth plan once your bot is live.",
    }, { status: 403 });
  }
  // Every turn costs a model call, so keep it human-paced.
  if (!(await allowRequest(req, `assistant:${ctx.userId}`, 30))) {
    return Response.json({ error: "Let's slow down a little. Try again in a minute." }, { status: 429 });
  }

  let body: { messages?: unknown; warm?: unknown; voice?: unknown; confirm?: unknown };
  try {
    body = await req.json() as typeof body;
  } catch {
    return Response.json({ error: "Invalid request." }, { status: 400 });
  }
  const messages = (Array.isArray(body.messages) ? body.messages : []) as AssistantTurnMessage[];
  const voice = body.voice === true;
  if (body.warm === true) {
    await warmAssistant(ctx).catch(() => undefined);
    return Response.json({ ok: true }, { headers: { "cache-control": "no-store" } });
  }

  // Learn how this person likes to talk, after the reply has gone out.
  const said = messages.filter(
    (m): m is AssistantTurnMessage =>
      Boolean(m) && (m.role === "user" || m.role === "assistant") && typeof m.content === "string" && !m.content.startsWith("[TOOL_RESULT]"),
  );
  if (!body.confirm && shouldLearn(said)) {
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
        if (typeof body.confirm === "string" && body.confirm) {
          await confirmAssistantTask({ ctx, token: body.confirm, messages, voice, emit });
        } else {
          await assistantTurn({ ctx, messages, voice, emit });
        }
        emit({ type: "done" });
      } catch (error) {
        console.error("Assistant turn failed", error);
        emit({ type: "error", message: error instanceof Error ? error.message : "Your AI could not answer just now." });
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
