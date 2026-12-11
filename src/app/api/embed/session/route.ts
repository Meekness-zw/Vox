import { allowRequest, bodyTooLarge } from "@/lib/api-security";
import { dropTokenFromPass } from "@/lib/assistant/embed";

/** Seamless sign-in: swap a pass signed by the client's own server for a drop token. */
export async function POST(req: Request) {
  if (bodyTooLarge(req, 8_000)) return Response.json({ error: "Too large." }, { status: 413 });
  if (!(await allowRequest(req, "embed-session", 30))) return Response.json({ error: "Too many requests." }, { status: 429 });
  const body = (await req.json().catch(() => ({}))) as { key?: unknown; pass?: unknown };
  if (typeof body.key !== "string" || typeof body.pass !== "string") return Response.json({ error: "Invalid request." }, { status: 400 });
  const token = await dropTokenFromPass(body.key, body.pass);
  if (!token) return Response.json({ error: "That sign-in pass wasn't accepted." }, { status: 401 });
  return Response.json({ token }, { headers: { "cache-control": "no-store" } });
}
