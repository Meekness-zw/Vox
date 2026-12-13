import { assistantContextFor } from "@/lib/assistant/access";
import { assistantSession } from "@/lib/assistant/request-session";

/** Who the embedded drop is signed in as, and whether their plan includes it. */
export async function GET(req: Request) {
  const session = await assistantSession(req);
  if (!session?.embedded) return Response.json({ error: "Please sign in." }, { status: 401 });
  const ctx = await assistantContextFor(session);
  if (!ctx) return Response.json({ error: "Your AI is included from the Growth plan once your bot is live." }, { status: 403 });
  return Response.json(
    { mode: ctx.mode, firstName: (session.name || "").split(" ")[0], conversationScope: `${ctx.workspaceId}.${ctx.userId}` },
    { headers: { "cache-control": "no-store" } },
  );
}
