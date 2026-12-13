import { sql } from "@/lib/db";
import { decryptSecret, encryptSecret } from "@/lib/token-crypto";
import { BUSINESS_AI_PLAN_IDS, PAID_STATUS_IDS } from "@/lib/entitlements";

export type SocialProvider = "facebook" | "instagram" | "linkedin" | "x" | "tiktok";
export type SocialConnection = {
  id: string;
  provider: SocialProvider;
  accountType: string;
  accountName: string;
  status: "active" | "expired" | "revoked" | "error";
  autoPublishEnabled: boolean;
  /** The client switched on bot replies to this account's DMs. */
  autoReplyEnabled: boolean;
  /** Meta is delivering this account's messages to Auvryx. */
  messagingReady: boolean;
  updatedAt: string;
};
export type SocialPost = {
  id: string;
  title: string;
  content: string;
  mediaUrl?: string;
  status: string;
  scheduledAt?: string;
  publishedAt?: string;
  lastError?: string;
  targets: { connectionId: string; accountName: string; provider: SocialProvider; status: string; lastError?: string }[];
};

function iso(value: unknown) {
  return value instanceof Date ? value.toISOString() : new Date(String(value)).toISOString();
}

function validPublicMediaUrl(value: string | undefined) {
  if (!value) return undefined;
  const url = new URL(value);
  if (url.protocol !== "https:") throw new Error("Media must use a public HTTPS URL.");
  return url.toString();
}

export function zonedLocalDateTimeToIso(local: string, timeZone: string) {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local);
  if (!match) throw new Error("Choose a valid posting date and time.");
  const desired = Date.UTC(+match[1], +match[2] - 1, +match[3], +match[4], +match[5]);
  let guess = desired;
  const formatter = new Intl.DateTimeFormat("en-CA", {
    timeZone, year: "numeric", month: "2-digit", day: "2-digit",
    hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const parts = Object.fromEntries(formatter.formatToParts(new Date(guess)).map((part) => [part.type, part.value]));
    const represented = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
    guess += desired - represented;
  }
  return new Date(guess).toISOString();
}

export async function listSocialConnections(workspaceId: string): Promise<SocialConnection[]> {
  if (!sql) return [];
  const rows = await sql`
    select id,provider,account_type,account_name,status,auto_publish_enabled,auto_reply_enabled,metadata,updated_at
    from social_connections where workspace_id=${workspaceId}
    order by provider,account_name
  `;
  return rows.map((row) => ({
    id: String(row.id), provider: row.provider as SocialProvider,
    accountType: String(row.account_type), accountName: String(row.account_name),
    status: row.status as SocialConnection["status"],
    autoPublishEnabled: Boolean(row.auto_publish_enabled),
    autoReplyEnabled: Boolean(row.auto_reply_enabled),
    messagingReady: Boolean((row.metadata as { messagingSubscribed?: boolean } | null)?.messagingSubscribed),
    updatedAt: iso(row.updated_at),
  }));
}

/** The client turns bot replies to an account's DMs on or off. */
export async function setSocialAutoReply(workspaceId: string, connectionId: string, enabled: boolean) {
  if (!sql) throw new Error("Database is required for social connections.");
  const rows = await sql`update social_connections set auto_reply_enabled=${enabled},updated_at=now()
    where id=${connectionId} and workspace_id=${workspaceId} and status='active' returning id`;
  if (!rows.length) throw new Error("That account is no longer connected.");
}

export async function listSocialPosts(workspaceId: string, limit = 100): Promise<SocialPost[]> {
  if (!sql) return [];
  const rows = await sql`
    select p.*,coalesce(jsonb_agg(jsonb_build_object(
      'connectionId',t.connection_id,'accountName',c.account_name,'provider',c.provider,
      'status',t.status,'lastError',t.last_error
    ) order by c.account_name) filter (where t.id is not null),'[]'::jsonb) targets
    from social_posts p
    left join social_post_targets t on t.post_id=p.id and t.workspace_id=p.workspace_id
    left join social_connections c on c.id=t.connection_id and c.workspace_id=t.workspace_id
    where p.workspace_id=${workspaceId}
    group by p.id order by coalesce(p.scheduled_at,p.created_at) desc limit ${Math.min(200, Math.max(1, limit))}
  `;
  return rows.map((row) => ({
    id: String(row.id), title: String(row.title), content: String(row.content),
    mediaUrl: row.media_url ? String(row.media_url) : undefined, status: String(row.status),
    scheduledAt: row.scheduled_at ? iso(row.scheduled_at) : undefined,
    publishedAt: row.published_at ? iso(row.published_at) : undefined,
    lastError: row.last_error ? String(row.last_error) : undefined,
    targets: Array.isArray(row.targets) ? row.targets as SocialPost["targets"] : [],
  }));
}

export async function getAutomationSettings(workspaceId: string) {
  if (!sql) return { enabled: false, approvalMode: "always_review", timezone: "Africa/Harare", postingDays: [1, 3, 5], postingTime: "10:00" };
  const rows = await sql`select * from strategist_automation_settings where workspace_id=${workspaceId} limit 1`;
  const row = rows[0];
  return row ? {
    enabled: Boolean(row.enabled), approvalMode: String(row.approval_mode), timezone: String(row.timezone),
    postingDays: Array.isArray(row.posting_days) ? row.posting_days.map(Number) : [1, 3, 5],
    postingTime: String(row.posting_time).slice(0, 5),
  } : { enabled: false, approvalMode: "always_review", timezone: "Africa/Harare", postingDays: [1, 3, 5], postingTime: "10:00" };
}

export async function saveAutomationSettings(input: {
  workspaceId: string; userId: string; enabled: boolean; timezone: string;
  postingDays: number[]; postingTime: string;
}) {
  if (!sql) throw new Error("Database is required for automation.");
  const timezone = input.timezone.trim();
  try { new Intl.DateTimeFormat("en", { timeZone: timezone }).format(); } catch { throw new Error("Choose a valid timezone."); }
  const days = [...new Set(input.postingDays.filter((day) => Number.isInteger(day) && day >= 0 && day <= 6))];
  if (!days.length) throw new Error("Select at least one posting day.");
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(input.postingTime)) throw new Error("Choose a valid posting time.");
  await sql`
    insert into strategist_automation_settings
      (workspace_id,enabled,approval_mode,timezone,posting_days,posting_time,updated_by)
    values (${input.workspaceId},${input.enabled},'always_review',${timezone},${sql.json(days)},${input.postingTime},${input.userId})
    on conflict (workspace_id) do update set enabled=excluded.enabled,timezone=excluded.timezone,
      posting_days=excluded.posting_days,posting_time=excluded.posting_time,updated_by=excluded.updated_by,updated_at=now()
  `;
}

export async function createSocialPost(input: {
  workspaceId: string; userId: string; title: string; content: string; mediaUrl?: string;
  connectionIds: string[]; scheduledAt?: string; submitForApproval?: boolean;
}) {
  if (!sql) throw new Error("Database is required for social publishing.");
  const title = input.title.trim().slice(0, 200);
  const content = input.content.trim();
  if (!title || !content || content.length > 5000) throw new Error("Add a title and post copy under 5,000 characters.");
  const connectionIds = [...new Set(input.connectionIds)].filter(Boolean);
  if (!connectionIds.length) throw new Error("Choose at least one connected social account.");
  const owned = await sql`select id from social_connections where workspace_id=${input.workspaceId} and status='active' and id = any(${connectionIds})`;
  if (owned.length !== connectionIds.length) throw new Error("One or more social accounts are unavailable.");
  const mediaUrl = validPublicMediaUrl(input.mediaUrl?.trim() || undefined);
  const scheduledAt = input.scheduledAt ? new Date(input.scheduledAt) : undefined;
  if (scheduledAt && Number.isNaN(scheduledAt.getTime())) throw new Error("Choose a valid posting date and time.");
  const id = `post_${crypto.randomUUID()}`;
  const status = input.submitForApproval ? "pending_approval" : "draft";
  await sql.begin(async (tx) => {
    await tx`insert into social_posts
      (id,workspace_id,title,content,media_url,status,scheduled_at,created_by)
      values (${id},${input.workspaceId},${title},${content},${mediaUrl ?? null},${status},${scheduledAt?.toISOString() ?? null},${input.userId})`;
    for (const connectionId of connectionIds) {
      await tx`insert into social_post_targets (id,workspace_id,post_id,connection_id)
        values (${`target_${crypto.randomUUID()}`},${input.workspaceId},${id},${connectionId})`;
    }
  });
  return id;
}

export async function approveAndSchedulePost(input: { workspaceId: string; userId: string; postId: string; scheduledAt: string }) {
  if (!sql) throw new Error("Database is required for social publishing.");
  const scheduledAt = new Date(input.scheduledAt);
  if (Number.isNaN(scheduledAt.getTime()) || scheduledAt.getTime() < Date.now() + 30_000) {
    throw new Error("Schedule the post at least 30 seconds in the future.");
  }
  const rows = await sql`update social_posts set status='scheduled',scheduled_at=${scheduledAt.toISOString()},
    approved_by=${input.userId},approved_at=now(),last_error=null,updated_at=now()
    where id=${input.postId} and workspace_id=${input.workspaceId}
      and status in ('draft','pending_approval','approved','failed') returning id`;
  if (!rows.length) throw new Error("This post cannot be scheduled in its current state.");
  await sql`update social_post_targets set status='pending',last_error=null,updated_at=now()
    where post_id=${input.postId} and workspace_id=${input.workspaceId} and status<>'published'`;
}

export async function cancelSocialPost(workspaceId: string, postId: string) {
  if (!sql) throw new Error("Database is required for social publishing.");
  const rows = await sql`update social_posts set status='cancelled',updated_at=now()
    where id=${postId} and workspace_id=${workspaceId} and status not in ('published','publishing') returning id`;
  if (!rows.length) throw new Error("This post can no longer be cancelled.");
  await sql`update social_post_targets set status='cancelled',updated_at=now()
    where post_id=${postId} and workspace_id=${workspaceId} and status='pending'`;
}

export async function upsertSocialConnection(input: {
  workspaceId: string; userId: string; provider: "facebook" | "instagram";
  accountType: string; providerAccountId: string; accountName: string; accessToken: string;
  scopes: string[]; metadata?: Record<string, unknown>; tokenExpiresAt?: string;
}) {
  if (!sql) throw new Error("Database is required for social connections.");
  const id = `soc_${crypto.randomUUID()}`;
  await sql`insert into social_connections
    (id,workspace_id,provider,account_type,provider_account_id,account_name,access_token_encrypted,
      token_expires_at,scopes,metadata,connected_by,status)
    values (${id},${input.workspaceId},${input.provider},${input.accountType},${input.providerAccountId},
      ${input.accountName},${encryptSecret(input.accessToken)},${input.tokenExpiresAt ?? null},
      ${sql.json(input.scopes)},${sql.json((input.metadata ?? {}) as never)},${input.userId},'active')
    on conflict (workspace_id,provider,provider_account_id) do update set
      account_type=excluded.account_type,account_name=excluded.account_name,
      access_token_encrypted=excluded.access_token_encrypted,token_expires_at=excluded.token_expires_at,
      scopes=excluded.scopes,metadata=excluded.metadata,connected_by=excluded.connected_by,status='active',updated_at=now()`;
}

export async function disconnectSocialConnection(workspaceId: string, connectionId: string) {
  if (!sql) throw new Error("Database is required for social connections.");
  await sql.begin(async (tx) => {
    await tx`update social_connections set status='revoked',access_token_encrypted='',updated_at=now()
      where id=${connectionId} and workspace_id=${workspaceId}`;
    await tx`update social_post_targets set status='cancelled',updated_at=now()
      where connection_id=${connectionId} and workspace_id=${workspaceId} and status='pending'`;
  });
}

async function graphRequest(path: string, token: string, body: URLSearchParams) {
  body.set("access_token", token);
  const version = process.env.META_GRAPH_VERSION?.trim() || "v23.0";
  const response = await fetch(`https://graph.facebook.com/${version}/${path}`, {
    method: "POST", body, signal: AbortSignal.timeout(30_000), cache: "no-store",
  });
  const data = await response.json() as { id?: string; error?: { message?: string } };
  if (!response.ok || !data.id) throw new Error(data.error?.message || `Meta returned HTTP ${response.status}`);
  return data.id;
}

async function publishTarget(row: Record<string, unknown>) {
  const token = decryptSecret(String(row.access_token_encrypted));
  const provider = String(row.provider);
  const accountId = String(row.provider_account_id);
  const content = String(row.content);
  const mediaUrl = row.media_url ? String(row.media_url) : "";
  if (provider === "facebook") {
    const id = mediaUrl
      ? await graphRequest(`${accountId}/photos`, token, new URLSearchParams({ url: mediaUrl, caption: content }))
      : await graphRequest(`${accountId}/feed`, token, new URLSearchParams({ message: content }));
    return { id, url: `https://www.facebook.com/${id.replace("_", "/posts/")}` };
  }
  if (provider === "instagram") {
    if (!mediaUrl) throw new Error("Instagram publishing requires a public image URL.");
    const creationId = await graphRequest(`${accountId}/media`, token, new URLSearchParams({ image_url: mediaUrl, caption: content }));
    const id = await graphRequest(`${accountId}/media_publish`, token, new URLSearchParams({ creation_id: creationId }));
    return { id, url: `https://www.instagram.com/` };
  }
  throw new Error(`${provider} publishing is not connected yet.`);
}

export async function runDueSocialPosts(batchSize = 10) {
  if (!sql) return { claimed: 0, published: 0, failed: 0 };
  const posts = await sql.begin(async (tx) => {
    const due = await tx`
      select p.id,p.workspace_id from social_posts p
      join strategist_automation_settings s on s.workspace_id=p.workspace_id and s.enabled=true
      -- Scheduled posting is part of the Business AI. Posts of a workspace
      -- that drops to Starter wait, and go out again if it upgrades.
      join workspaces w on w.id=p.workspace_id
        and w.plan = any(${BUSINESS_AI_PLAN_IDS}) and w.subscription_status = any(${PAID_STATUS_IDS})
      where p.status='scheduled' and p.scheduled_at<=now()
        and (p.claimed_at is null or p.claimed_at<now()-interval '15 minutes')
      order by p.scheduled_at for update of p skip locked limit ${Math.min(25, Math.max(1, batchSize))}
    `;
    if (due.length) await tx`update social_posts set status='publishing',claimed_at=now(),attempt_count=attempt_count+1,updated_at=now()
      where id = any(${due.map((row) => String(row.id))})`;
    return due;
  });
  let published = 0;
  let failed = 0;
  for (const post of posts) {
    const targets = await sql`
      select t.*,c.provider,c.provider_account_id,c.access_token_encrypted,c.status connection_status,
        p.content,p.media_url
      from social_post_targets t
      join social_connections c on c.id=t.connection_id and c.workspace_id=t.workspace_id
      join social_posts p on p.id=t.post_id and p.workspace_id=t.workspace_id
      where t.post_id=${post.id} and t.workspace_id=${post.workspace_id} and t.status in ('pending','failed')
    `;
    let successes = 0;
    for (const target of targets) {
      try {
        if (target.connection_status !== "active") throw new Error("Social account is no longer active.");
        await sql`update social_post_targets set status='publishing',attempt_count=attempt_count+1,updated_at=now() where id=${target.id}`;
        const result = await publishTarget(target);
        await sql`update social_post_targets set status='published',provider_post_id=${result.id},provider_url=${result.url},
          last_error=null,published_at=now(),updated_at=now() where id=${target.id}`;
        successes += 1;
      } catch (error) {
        const message = error instanceof Error ? error.message.slice(0, 1000) : "Publishing failed";
        await sql`update social_post_targets set status='failed',last_error=${message},updated_at=now() where id=${target.id}`;
      }
    }
    const total = targets.length;
    const status = successes === total && total > 0 ? "published" : successes > 0 ? "partially_published" : "failed";
    const errors = await sql`select string_agg(last_error,'; ') error from social_post_targets where post_id=${post.id} and status='failed'`;
    await sql`update social_posts set status=${status},published_at=case when ${successes > 0} then now() else null end,
      last_error=${errors[0]?.error ? String(errors[0].error).slice(0, 2000) : null},claimed_at=null,updated_at=now()
      where id=${post.id} and workspace_id=${post.workspace_id}`;
    if (status === "published") published += 1; else failed += 1;
  }
  return { claimed: posts.length, published, failed };
}

export async function listStrategistMessages(workspaceId: string, limit = 60) {
  if (!sql) return [];
  const rows = await sql`select id,user_id,role,content,sources,created_at from (
    select id,user_id,role,content,sources,created_at from strategist_messages
    where workspace_id=${workspaceId} order by created_at desc limit ${Math.min(100, Math.max(1, limit))}
  ) recent order by created_at`;
  return rows.map((row) => ({ id: String(row.id), userId: row.user_id, role: row.role as "user" | "assistant", content: String(row.content),
    sources: Array.isArray(row.sources) ? row.sources as { title: string; url: string }[] : [] }));
}

export async function appendStrategistMessage(input: { workspaceId: string; userId?: string; role: "user" | "assistant"; content: string; sources?: { title: string; url: string }[]; model?: string }) {
  if (!sql) return;
  await sql`insert into strategist_messages (id,workspace_id,user_id,role,content,sources,model)
    values (${`strmsg_${crypto.randomUUID()}`},${input.workspaceId},${input.userId ?? null},${input.role},${input.content},
      ${sql.json(input.sources ?? [])},${input.model ?? null})`;
}
