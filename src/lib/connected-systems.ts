import { sql } from "@/lib/db";
import { assertPublicUrl } from "@/lib/public-url";
import { decryptSecret, encryptSecret, hasEncryptionKey } from "@/lib/token-crypto";

/**
 * A business's other software, reached through its API: their own admin
 * system, a stock system, a booking tool. Their AI can look things up in it,
 * and change things only if they allowed it (and only after asking).
 * The key is stored encrypted and never shown again.
 */
export type ConnectedSystem = {
  id: string;
  name: string;
  baseUrl: string;
  about: string;
  authHeader: string;
  hasSecret: boolean;
  allowChanges: boolean;
};

type Row = {
  id: string; name: string; base_url: string; about: string; auth_header: string;
  secret_encrypted: string | null; allow_changes: boolean;
};

const toSystem = (r: Row): ConnectedSystem => ({
  id: r.id, name: r.name, baseUrl: r.base_url, about: r.about, authHeader: r.auth_header,
  hasSecret: Boolean(r.secret_encrypted), allowChanges: r.allow_changes,
});

const HEADER = /^[A-Za-z0-9-]{1,60}$/;
const MAX_REPLY = 24_000;

function db() {
  if (!sql) throw new Error("The database is not connected.");
  return sql;
}

export async function listConnectedSystems(workspaceId: string): Promise<ConnectedSystem[]> {
  if (!sql) return [];
  try {
    const rows = await sql<Row[]>`select * from connected_systems where workspace_id = ${workspaceId} order by created_at`;
    return rows.map(toSystem);
  } catch {
    return []; // table not created yet
  }
}

export async function saveConnectedSystem(workspaceId: string, input: {
  name: string; baseUrl: string; about: string; authHeader: string; secret: string; allowChanges: boolean;
}) {
  const name = input.name.trim().slice(0, 80);
  if (!name) throw new Error("Give the system a name, like \"Ivhu admin\".");
  const base = await assertPublicUrl(input.baseUrl.trim(), true);
  const authHeader = input.authHeader.trim() || "Authorization";
  if (!HEADER.test(authHeader)) throw new Error("The key's header name can only have letters, numbers and dashes.");
  const secret = input.secret.trim();
  if (secret && !hasEncryptionKey()) throw new Error("Saving keys needs TOKEN_ENCRYPTION_KEY set first.");
  const existing = (await listConnectedSystems(workspaceId)).length;
  if (existing >= 10) throw new Error("Up to 10 systems can be connected.");
  await db()`
    insert into connected_systems (id, workspace_id, name, base_url, about, auth_header, secret_encrypted, allow_changes)
    values (${`sys_${crypto.randomUUID()}`}, ${workspaceId}, ${name}, ${base.toString().replace(/\/$/, "")},
      ${input.about.trim().slice(0, 4000)}, ${authHeader}, ${secret ? encryptSecret(secret) : null}, ${input.allowChanges})`;
}

export async function removeConnectedSystem(workspaceId: string, id: string) {
  await db()`delete from connected_systems where id = ${id} and workspace_id = ${workspaceId}`;
}

/**
 * Call the system. The path must stay inside its base address; the reply is
 * trimmed to what the AI can use.
 */
export async function callConnectedSystem(workspaceId: string, input: {
  system: string; method: string; path: string; query?: Record<string, string>; body?: unknown;
}) {
  const rows = await db()<Row[]>`
    select * from connected_systems where workspace_id = ${workspaceId} and (id = ${input.system} or lower(name) = lower(${input.system})) limit 1`;
  const row = rows[0];
  if (!row) throw new Error(`No connected system called ${input.system}.`);
  const method = input.method.toUpperCase();
  if (!["GET", "POST", "PUT", "PATCH", "DELETE"].includes(method)) throw new Error("Unsupported method.");
  if (method !== "GET" && !row.allow_changes) throw new Error(`${row.name} is connected for looking things up only. The owner can allow changes in Settings.`);

  const base = new URL(`${row.base_url}/`);
  const target = new URL(input.path.replace(/^\/+/, ""), base);
  if (target.origin !== base.origin || !target.pathname.startsWith(base.pathname)) {
    throw new Error("That path is outside this system's address.");
  }
  for (const [key, value] of Object.entries(input.query ?? {})) target.searchParams.set(key, String(value));
  await assertPublicUrl(target.toString(), true);

  const headers = new Headers({ accept: "application/json, text/plain;q=0.9, */*;q=0.5", "user-agent": "Auvryx-AI" });
  if (row.secret_encrypted) {
    const secret = decryptSecret(row.secret_encrypted);
    headers.set(row.auth_header, row.auth_header.toLowerCase() === "authorization" && !/\s/.test(secret) ? `Bearer ${secret}` : secret);
  }
  if (input.body !== undefined && method !== "GET") headers.set("content-type", "application/json");
  const response = await fetch(target, {
    method,
    headers,
    body: input.body !== undefined && method !== "GET" ? JSON.stringify(input.body) : undefined,
    redirect: "error",
    signal: AbortSignal.timeout(12_000),
    cache: "no-store",
  });
  const text = (await response.text()).slice(0, MAX_REPLY);
  let data: unknown = text;
  try { data = JSON.parse(text); } catch {}
  return { system: row.name, status: response.status, ok: response.ok, data, truncated: text.length >= MAX_REPLY };
}
