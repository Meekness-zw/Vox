import { createHmac, timingSafeEqual } from "node:crypto";
import { sql } from "@/lib/db";
import { decryptSecret } from "@/lib/token-crypto";
import { listAgents } from "@/lib/repository";
import type { Agent } from "@/lib/types";

/**
 * Instagram DMs and Facebook Messenger through Meta's Messenger Platform.
 * Both arrive on one webhook and both are answered through the Facebook
 * Page's token: an Instagram professional account is reached via the Page it
 * is linked to.
 */

export type MetaChannel = "instagram" | "messenger";

/** Permissions requested when a client connects Meta. */
export const META_MESSAGING_SCOPES = [
  "pages_messaging",
  "pages_manage_metadata",
  "instagram_manage_messages",
];

const graphVersion = () => process.env.META_GRAPH_VERSION?.trim() || "v23.0";
// Overridable so the automated test can stand in for Meta.
const graphBase = () => (process.env.META_GRAPH_BASE_URL?.trim() || "https://graph.facebook.com").replace(/\/$/, "");
const graph = (path: string) => `${graphBase()}/${graphVersion()}/${path}`;

/** A Graph API error, with Meta's error code. */
export class MetaApiError extends Error {
  constructor(message: string, readonly code?: number) {
    super(message);
    this.name = "MetaApiError";
  }
  /**
   * The client removed Auvryx's access, changed their password, or lost admin
   * rights on the Page: retrying won't help, they must reconnect.
   * 190 invalid token, 10 / 200 permission missing, 230 messaging not allowed.
   */
  get needsReconnect() {
    return this.code === 190 || this.code === 10 || this.code === 200 || this.code === 230;
  }
}

/** Meta signs every webhook delivery with the app secret (X-Hub-Signature-256). */
export function isValidMetaSignature(rawBody: string, header: string | null) {
  const secret = process.env.META_APP_SECRET?.trim();
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = Buffer.from(`sha256=${createHmac("sha256", secret).update(rawBody, "utf8").digest("hex")}`);
  const supplied = Buffer.from(header);
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

export type MessagingConnection = {
  id: string;
  workspaceId: string;
  provider: "facebook" | "instagram";
  /** Page id (Messenger) or Instagram account id: the business address. */
  accountId: string;
  accountName: string;
  /** The Facebook Page that sends replies for this account. */
  pageId: string;
  pageToken: string;
};

function toConnection(row: Record<string, unknown>): MessagingConnection {
  const metadata = (row.metadata ?? {}) as { facebookPageId?: string };
  const provider = row.provider as MessagingConnection["provider"];
  const accountId = String(row.provider_account_id);
  return {
    id: String(row.id),
    workspaceId: String(row.workspace_id),
    provider,
    accountId,
    accountName: String(row.account_name),
    pageId: provider === "instagram" ? String(metadata.facebookPageId ?? "") : accountId,
    pageToken: decryptSecret(String(row.access_token_encrypted)),
  };
}

/**
 * Which workspace a Page or Instagram account belongs to, from a webhook.
 * Only accounts whose owner switched on bot replies: for the rest, Auvryx
 * leaves messages alone and the client answers them in Meta's own apps.
 */
export async function findMessagingConnection(provider: MessagingConnection["provider"], accountId: string) {
  if (!sql) return null;
  const rows = await sql`
    select id, workspace_id, provider, provider_account_id, account_name, access_token_encrypted, metadata
    from social_connections
    where provider=${provider} and provider_account_id=${accountId} and status='active'
      and auto_reply_enabled and access_token_encrypted <> ''
    order by updated_at desc limit 1`;
  return rows.length ? toConnection(rows[0]) : null;
}

/** The same lookup for a staff reply, pinned to the staff member's workspace. */
export async function findWorkspaceMessagingConnection(
  workspaceId: string,
  provider: MessagingConnection["provider"],
  accountId: string
) {
  if (!sql) return null;
  const rows = await sql`
    select id, workspace_id, provider, provider_account_id, account_name, access_token_encrypted, metadata
    from social_connections
    where workspace_id=${workspaceId} and provider=${provider} and provider_account_id=${accountId}
      and status='active' and access_token_encrypted <> ''
    limit 1`;
  return rows.length ? toConnection(rows[0]) : null;
}

/**
 * The agent that answers social DMs: the workspace's first active chat agent,
 * falling back to any active agent so a voice-only workspace still replies.
 */
export async function messagingAgentFor(workspaceId: string): Promise<Agent | undefined> {
  const agents = (await listAgents(workspaceId)).filter((agent) => agent.status === "active");
  return agents.find((agent) => agent.type === "chat") ?? agents[0];
}

async function graphPost(path: string, token: string, payload: unknown) {
  const response = await fetch(graph(path), {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(20_000),
    cache: "no-store",
  });
  const data = (await response.json().catch(() => ({}))) as {
    message_id?: string; success?: boolean; error?: { message?: string; code?: number };
  };
  if (!response.ok) throw new MetaApiError(data.error?.message || `Meta returned HTTP ${response.status}`, data.error?.code);
  return data;
}

/** Messenger and Instagram allow 2,000 characters per text message. */
function chunks(text: string, size = 1_900) {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > size) {
    const cut = Math.max(rest.lastIndexOf("\n", size), rest.lastIndexOf(". ", size) + 1);
    const at = cut > size / 2 ? cut : size;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}

/**
 * Flag an account whose access Meta no longer accepts, so the client sees
 * "needs reconnecting" in Growth Studio instead of replies silently failing.
 */
export async function markConnectionNeedsReconnect(connectionId: string, reason: string) {
  if (!sql) return;
  await sql`update social_connections
    set status='error', metadata = metadata || ${sql.json({ lastError: reason.slice(0, 300) })}, updated_at=now()
    where id=${connectionId} and status='active'`;
}

/** Send a text reply to an Instagram or Messenger user. Returns the last message id. */
export async function sendMetaMessage(input: {
  connection: MessagingConnection;
  recipientId: string;
  text: string;
}) {
  const { connection } = input;
  if (!connection.pageId) {
    throw new Error("This Instagram account is not linked to a Facebook Page. Reconnect Meta in Growth Studio.");
  }
  let messageId = "";
  try {
    for (const part of chunks(input.text)) {
      const sent = await graphPost(`${connection.pageId}/messages`, connection.pageToken, {
        recipient: { id: input.recipientId },
        message: { text: part },
        // Replies inside Meta's 24-hour customer-service window.
        messaging_type: "RESPONSE",
      });
      messageId = sent.message_id ?? messageId;
    }
  } catch (error) {
    if (error instanceof MetaApiError && error.needsReconnect) {
      await markConnectionNeedsReconnect(connection.id, error.message);
      throw new Error("Meta no longer accepts this account's connection. Reconnect it in Growth Studio.");
    }
    throw error;
  }
  return messageId;
}

/** Best effort: a name to show in the inbox instead of an opaque user id. */
export async function fetchMetaContactName(connection: MessagingConnection, userId: string) {
  try {
    const fields = connection.provider === "instagram" ? "name,username" : "name";
    const url = new URL(graph(userId));
    url.searchParams.set("fields", fields);
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${connection.pageToken}` },
      signal: AbortSignal.timeout(5_000),
      cache: "no-store",
    });
    if (!response.ok) return undefined;
    const data = (await response.json()) as { name?: string; username?: string };
    return data.username ? `@${data.username}` : data.name || undefined;
  } catch {
    return undefined;
  }
}

/** Ask Meta to deliver this Page's messages (and its Instagram DMs) to our webhook. */
export async function subscribePageToMessages(pageId: string, pageToken: string) {
  await graphPost(`${pageId}/subscribed_apps`, pageToken, {
    subscribed_fields: "messages,messaging_postbacks",
  });
}

/**
 * Meta's signed_request, sent to the deauthorize and data deletion callbacks:
 * "<signature>.<payload>", both base64url, signed with the app secret.
 */
export function parseSignedRequest(value: string): { user_id?: string; issued_at?: number } | null {
  const secret = process.env.META_APP_SECRET?.trim();
  const [encodedSignature, payload] = value.split(".");
  if (!secret || !encodedSignature || !payload) return null;
  const expected = createHmac("sha256", secret).update(payload).digest();
  const supplied = Buffer.from(encodedSignature, "base64url");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      algorithm?: string; user_id?: string; issued_at?: number;
    };
    return data.algorithm?.toUpperCase() === "HMAC-SHA256" ? data : null;
  } catch {
    return null;
  }
}
