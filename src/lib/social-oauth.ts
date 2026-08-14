import { createHmac, timingSafeEqual } from "node:crypto";

type SocialOAuthState = { workspaceId: string; userId: string; expires: number; nonce: string };

function secret() {
  const value = process.env.SESSION_SECRET?.trim();
  if (!value) throw new Error("SESSION_SECRET is required for social connections.");
  return value;
}

function signature(body: string) {
  return createHmac("sha256", secret()).update(body).digest("base64url");
}

export function createSocialOAuthState(workspaceId: string, userId: string) {
  const body = Buffer.from(JSON.stringify({
    workspaceId, userId, expires: Date.now() + 10 * 60_000, nonce: crypto.randomUUID(),
  } satisfies SocialOAuthState)).toString("base64url");
  return `${body}.${signature(body)}`;
}

export function verifySocialOAuthState(value: string): SocialOAuthState | null {
  try {
    const [body, supplied] = value.split(".");
    if (!body || !supplied) return null;
    const expected = Buffer.from(signature(body));
    const actual = Buffer.from(supplied);
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return null;
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as SocialOAuthState;
    if (!payload.workspaceId || !payload.userId || payload.expires < Date.now()) return null;
    return payload;
  } catch { return null; }
}

export function metaConfig() {
  const appId = process.env.META_APP_ID?.trim();
  const appSecret = process.env.META_APP_SECRET?.trim();
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (!appId || !appSecret || !appUrl) {
    throw new Error("META_APP_ID, META_APP_SECRET, and NEXT_PUBLIC_APP_URL are required.");
  }
  return {
    appId, appSecret,
    version: process.env.META_GRAPH_VERSION?.trim() || "v23.0",
    redirectUri: new URL("/api/integrations/meta/callback", appUrl).toString(),
  };
}
