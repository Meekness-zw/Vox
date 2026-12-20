import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { isVoxAdmin } from "@/lib/admin";
import { ADMIN_SUPPORT_MAX_AGE } from "@/lib/auth/session";
import { sql, isDbEnabled } from "@/lib/db";
import { decryptSecret, encryptSecret, hasEncryptionKey } from "@/lib/token-crypto";
import { findActiveUserBySession, findUserByEmail } from "@/lib/repository";
import { widgetDomainAllowed } from "@/lib/widget-auth";

/**
 * The AI drop on a client's own admin dashboard. The client turns it on,
 * lists the websites it may appear on, and pastes one script tag. Inside
 * their site the drop runs in our own iframe; it signs in with a "drop
 * token" instead of a cookie, because browsers don't share our login with
 * other websites.
 */
export type DashboardEmbed = {
  workspaceId: string;
  enabled: boolean;
  key: string;
  domains: string[];
  hasIdentitySecret: boolean;
};

type Row = {
  workspace_id: string;
  enabled: boolean;
  embed_key: string;
  allowed_domains: unknown;
  identity_secret: string | null;
};

const toEmbed = (row: Row): DashboardEmbed => ({
  workspaceId: row.workspace_id,
  enabled: row.enabled,
  key: row.embed_key,
  domains: Array.isArray(row.allowed_domains) ? row.allowed_domains.map(String) : [],
  hasIdentitySecret: Boolean(row.identity_secret),
});

const newKey = () => `drop_${randomBytes(18).toString("base64url")}`;

function db() {
  if (!isDbEnabled || !sql) throw new Error("The database is not connected.");
  return sql;
}

export async function getEmbedForWorkspace(workspaceId: string): Promise<DashboardEmbed | null> {
  if (!isDbEnabled || !sql) return null;
  const rows = await sql<Row[]>`select * from dashboard_embeds where workspace_id = ${workspaceId}`;
  return rows[0] ? toEmbed(rows[0]) : null;
}

export async function getEmbedByKey(key: string): Promise<(DashboardEmbed & { identitySecret: string | null }) | null> {
  if (!isDbEnabled || !sql || !/^drop_[\w-]{10,60}$/.test(key)) return null;
  const rows = await sql<Row[]>`select * from dashboard_embeds where embed_key = ${key}`;
  if (!rows[0]) return null;
  let identitySecret: string | null = null;
  if (rows[0].identity_secret) {
    try { identitySecret = decryptSecret(rows[0].identity_secret); } catch { identitySecret = null; }
  }
  return { ...toEmbed(rows[0]), identitySecret };
}

/** Clean "https://admin.shop.com/path" down to "admin.shop.com". */
export function normalizeDomains(input: string): string[] {
  const domains = input
    .split(/[\s,]+/)
    .map((d) => d.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/[/:].*$/, ""))
    .filter((d) => /^(?:[a-z0-9-]+\.)+[a-z]{2,}$/.test(d) || d === "localhost");
  return [...new Set(domains)].slice(0, 20);
}

export async function saveEmbed(workspaceId: string, input: { enabled: boolean; domains: string[] }) {
  const client = db();
  await client`
    insert into dashboard_embeds (workspace_id, enabled, embed_key, allowed_domains, updated_at)
    values (${workspaceId}, ${input.enabled}, ${newKey()}, ${client.json(input.domains)}, now())
    on conflict (workspace_id) do update
      set enabled = excluded.enabled, allowed_domains = excluded.allowed_domains, updated_at = now()`;
}

/** A new key: the old script tag stops working and every drop signs out. */
export async function rotateEmbedKey(workspaceId: string) {
  await db()`update dashboard_embeds set embed_key = ${newKey()}, updated_at = now() where workspace_id = ${workspaceId}`;
}

/**
 * A new secret for seamless sign-in (their server vouches for who is signed
 * in). Shown to them once; stored encrypted.
 */
export async function createIdentitySecret(workspaceId: string): Promise<string> {
  if (!hasEncryptionKey()) throw new Error("Seamless sign-in needs TOKEN_ENCRYPTION_KEY to be set first.");
  const secret = `dsk_${randomBytes(32).toString("base64url")}`;
  await db()`update dashboard_embeds set identity_secret = ${encryptSecret(secret)}, updated_at = now() where workspace_id = ${workspaceId}`;
  return secret;
}

export async function removeIdentitySecret(workspaceId: string) {
  await db()`update dashboard_embeds set identity_secret = null, updated_at = now() where workspace_id = ${workspaceId}`;
}

/* ---- Tokens ------------------------------------------------------------ */

function sessionKey() {
  const secret = process.env.SESSION_SECRET?.trim();
  if (secret) return secret;
  if (process.env.NODE_ENV === "production") throw new Error("SESSION_SECRET must be configured in production.");
  return "dev-only-insecure-secret-change-me";
}

const sign = (secret: string, body: string) => createHmac("sha256", secret).update(body).digest("base64url");

function same(a: string, b: string) {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

/**
 * Lets the drop on their website act as this person, for 30 days. For the
 * Auvryx admin on a support visit (supportFrom: their own workspace), only
 * for as long as a support visit lasts.
 */
export function signDropToken(input: { userId: string; workspaceId: string; key: string; supportFrom?: string }) {
  const life = input.supportFrom ? ADMIN_SUPPORT_MAX_AGE : 30 * 86_400;
  const body = Buffer.from(JSON.stringify({ ...input, exp: Math.floor(Date.now() / 1000) + life })).toString("base64url");
  return `${body}.${sign(sessionKey(), `drop:${body}`)}`;
}

function readDropToken(token: string) {
  const [body, mac] = token.split(".");
  if (!body || !mac || !same(mac, sign(sessionKey(), `drop:${body}`))) return null;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as {
      userId?: string; workspaceId?: string; key?: string; exp?: number; supportFrom?: string;
    };
    if (!payload.userId || !payload.workspaceId || !payload.key || !payload.exp || payload.exp < Date.now() / 1000) return null;
    return payload as { userId: string; workspaceId: string; key: string; exp: number; supportFrom?: string };
  } catch {
    return null;
  }
}

/**
 * The person behind a drop token, checked fresh every time: the drop must
 * still be switched on, the key unchanged, and the person still active.
 */
export async function sessionFromDropToken(token: string) {
  const payload = readDropToken(token);
  if (!payload) return null;
  const embed = await getEmbedByKey(payload.key);
  if (!embed || !embed.enabled || embed.workspaceId !== payload.workspaceId) return null;
  if (payload.supportFrom) {
    // The Auvryx admin helping this client: checked against their own account, every time.
    const admin = await findActiveUserBySession(payload.userId, payload.supportFrom);
    if (!admin || !isVoxAdmin(admin.email)) return null;
    return {
      userId: admin.id, workspaceId: payload.workspaceId, email: admin.email, name: admin.name,
      role: "Owner", actingAsWorkspace: true as const,
    };
  }
  const user = await findActiveUserBySession(payload.userId, payload.workspaceId);
  if (!user || isVoxAdmin(user.email)) return null;
  return { userId: user.id, workspaceId: user.workspaceId, email: user.email, name: user.name, role: user.role };
}

/**
 * Seamless sign-in: their server signs `{"email": ..., "exp": ...}` with the
 * identity secret. If that person has an Auvryx account in this workspace,
 * they get a drop token without signing in again.
 */
export async function dropTokenFromPass(key: string, pass: string): Promise<string | null> {
  const embed = await getEmbedByKey(key);
  if (!embed?.enabled || !embed.identitySecret) return null;
  const [body, mac] = pass.split(".");
  if (!body || !mac || !same(mac, sign(embed.identitySecret, body))) return null;
  let payload: { email?: string; exp?: number };
  try { payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")); } catch { return null; }
  if (!payload.email || !payload.exp || payload.exp < Date.now() / 1000 || payload.exp > Date.now() / 1000 + 86_400) return null;
  const user = await findUserByEmail(payload.email.toLowerCase());
  if (!user || isVoxAdmin(user.email) || user.status !== "active" || user.workspaceId !== embed.workspaceId) return null;
  return signDropToken({ userId: user.id, workspaceId: user.workspaceId, key });
}

/** Signed proof that the drop's iframe was loaded from an approved website. */
export function signEmbedProof(key: string, host: string) {
  const body = Buffer.from(JSON.stringify({ key, host, exp: Math.floor(Date.now() / 1000) + 12 * 3600 })).toString("base64url");
  return `${body}.${sign(sessionKey(), `embed:${body}`)}`;
}

export function verifyEmbedProof(proof: string, key: string, domains: string[]) {
  const [body, mac] = proof.split(".");
  if (!body || !mac || !same(mac, sign(sessionKey(), `embed:${body}`))) return false;
  try {
    const payload = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as { key?: string; host?: string; exp?: number };
    return payload.key === key && typeof payload.host === "string" && (payload.exp ?? 0) >= Date.now() / 1000 &&
      widgetDomainAllowed(payload.host, domains);
  } catch {
    return false;
  }
}
