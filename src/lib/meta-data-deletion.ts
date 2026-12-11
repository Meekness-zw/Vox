import { randomBytes } from "node:crypto";
import { sql } from "@/lib/db";
import { disconnectSocialConnection } from "@/lib/social-automation";

/**
 * Remove everything Auvryx holds for a Facebook user who removed the app or
 * asked Meta for their data to be deleted: their connected Pages and
 * Instagram accounts are disconnected and the access tokens erased, and any
 * posts waiting to publish through them are cancelled.
 */
export async function removeMetaUserConnections(metaUserId: string) {
  if (!sql) return 0;
  const rows = await sql`select id, workspace_id from social_connections
    where metadata->>'metaUserId' = ${metaUserId} and status <> 'revoked'`;
  for (const row of rows) {
    await disconnectSocialConnection(String(row.workspace_id), String(row.id));
  }
  if (rows.length) {
    await sql`update social_connections set auto_reply_enabled=false, updated_at=now()
      where metadata->>'metaUserId' = ${metaUserId}`;
  }
  return rows.length;
}

/** Record a deletion request and return the code Meta shows the person. */
export async function recordMetaDataDeletion(metaUserId: string, connectionsRemoved: number) {
  const code = randomBytes(12).toString("hex");
  if (sql) {
    await sql`insert into meta_data_deletion_requests (confirmation_code, meta_user_id, connections_removed)
      values (${code}, ${metaUserId}, ${connectionsRemoved})`;
  }
  return code;
}

export async function getMetaDataDeletion(code: string) {
  if (!sql || !/^[a-f0-9]{24}$/.test(code)) return null;
  const rows = await sql`select confirmation_code, connections_removed, created_at
    from meta_data_deletion_requests where confirmation_code=${code} limit 1`;
  if (!rows.length) return null;
  return {
    code: String(rows[0].confirmation_code),
    connectionsRemoved: Number(rows[0].connections_removed),
    completedAt: new Date(rows[0].created_at as string).toISOString(),
  };
}
