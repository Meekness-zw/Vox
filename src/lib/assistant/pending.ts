import { createHmac, timingSafeEqual } from "node:crypto";
import type { AssistantContext } from "./types";

/**
 * A task the AI proposed and the user has not yet confirmed. It travels to
 * the browser and back as a signed token, so nothing is stored, the browser
 * cannot alter it, and it only works for the same person, workspace and mode
 * for ten minutes. Each token runs at most once (see the engine).
 */
type PendingPayload = {
  tool: string;
  args: Record<string, unknown>;
  summary: string;
  workspaceId: string;
  userId: string;
  mode: AssistantContext["mode"];
  expires: number;
  nonce: string;
};

const TTL_MS = 10 * 60_000;

function secret() {
  const value = process.env.SESSION_SECRET?.trim();
  if (!value) throw new Error("SESSION_SECRET is required for the assistant.");
  return value;
}

const sign = (body: string) => createHmac("sha256", secret()).update(`assistant:${body}`).digest("base64url");

export function createPendingToken(ctx: AssistantContext, tool: string, args: Record<string, unknown>, summary: string) {
  const payload: PendingPayload = {
    tool, args, summary,
    workspaceId: ctx.workspaceId, userId: ctx.userId, mode: ctx.mode,
    expires: Date.now() + TTL_MS,
    nonce: crypto.randomUUID(),
  };
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  return `${body}.${sign(body)}`;
}

export function readPendingToken(token: string, ctx: AssistantContext): PendingPayload {
  const [body, supplied] = token.split(".");
  if (!body || !supplied) throw new Error("That confirmation is not valid.");
  const expected = Buffer.from(sign(body));
  const actual = Buffer.from(supplied);
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) {
    throw new Error("That confirmation is not valid.");
  }
  const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as PendingPayload;
  if (payload.expires < Date.now()) throw new Error("That request expired. Ask again and I'll set it up.");
  if (payload.workspaceId !== ctx.workspaceId || payload.userId !== ctx.userId || payload.mode !== ctx.mode) {
    throw new Error("That confirmation belongs to someone else.");
  }
  return payload;
}
