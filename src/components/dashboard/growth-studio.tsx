"use client";

import { useActionState } from "react";
import { CalendarDays, Camera, CheckCircle2, Clock3, MessageCircle, Send, Share2, ShieldCheck, Unplug } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { SocialConnection, SocialPost } from "@/lib/social-automation";
import {
  autoReplyAction, cancelPostAction, createPostAction, disconnectSocialAction, schedulePostAction, settingsAction,
  type GrowthActionState,
} from "@/app/(dashboard)/dashboard/strategy/actions";

const initial: GrowthActionState = {};
const DAYS = [[1, "Mon"], [2, "Tue"], [3, "Wed"], [4, "Thu"], [5, "Fri"], [6, "Sat"], [0, "Sun"]] as const;

function Result({ state }: { state: GrowthActionState }) {
  if (state.error) return <p role="alert" className="text-sm text-destructive">{state.error}</p>;
  if (state.ok) return <p role="status" className="text-sm text-success">{state.ok}</p>;
  return null;
}

function ConnectionIcon({ provider }: { provider: string }) {
  return provider === "instagram" ? <Camera className="size-5" /> : <Share2 className="size-5" />;
}

/** The client's own choice: should their assistant answer this account's DMs? */
function AutoReplySwitch({ connection, canManage, hasActiveAgent }: {
  connection: SocialConnection; canManage: boolean; hasActiveAgent: boolean;
}) {
  const [state, action, pending] = useActionState(autoReplyAction, initial);
  const where = connection.provider === "instagram" ? "Instagram DMs" : "Messenger chats";
  return <form action={action} className="space-y-1 border-t pt-2">
    <input type="hidden" name="connectionId" value={connection.id} />
    <label className="flex items-center gap-2 text-sm">
      <input type="checkbox" name="enabled" defaultChecked={connection.autoReplyEnabled}
        disabled={!canManage || pending} onChange={(event) => event.currentTarget.form?.requestSubmit()} />
      <MessageCircle className="size-4 text-muted-foreground" />
      Let my assistant answer {where}
    </label>
    <p className="text-xs text-muted-foreground">
      {connection.autoReplyEnabled
        ? connection.messagingReady
          ? "On. Conversations appear in your Team Inbox, and you can take over any of them."
          : "On, but Meta has not started sending this account's messages yet. Reconnect the account to finish."
        : "Off. You answer these messages yourself in Meta's apps."}
    </p>
    {connection.autoReplyEnabled && !hasActiveAgent && <p role="alert" className="text-xs text-destructive">
      You have no active assistant, so these messages won&apos;t be answered. Activate one under Bots.
    </p>}
    {connection.provider === "instagram" && connection.autoReplyEnabled && <p className="text-xs text-muted-foreground">
      In the Instagram app, also turn on Settings → Messages and story replies → Message controls → <strong>Allow access to messages</strong>, or Instagram won&apos;t pass your DMs on.
    </p>}
    <Result state={state} />
  </form>;
}

export function GrowthStudio({ connections, posts, settings, canManage, metaConfigured, hasActiveAgent }: {
  connections: SocialConnection[]; posts: SocialPost[];
  settings: { enabled: boolean; approvalMode: string; timezone: string; postingDays: number[]; postingTime: string };
  canManage: boolean; metaConfigured: boolean; hasActiveAgent: boolean;
}) {
  const [createState, createAction, createPending] = useActionState(createPostAction, initial);
  const [settingsState, settingsFormAction, settingsPending] = useActionState(settingsAction, initial);
  const active = connections.filter((connection) => connection.status === "active");
  return <div className="space-y-6">
    <div className="grid gap-6 xl:grid-cols-2">
      <Card>
        <CardHeader><CardTitle>Connected social accounts</CardTitle><p className="text-sm text-muted-foreground">Auvryx only receives the permissions you approve. Tokens are encrypted and never shown in the dashboard.</p></CardHeader>
        <CardContent className="space-y-3">
          {!connections.length && <p className="rounded-lg border border-dashed p-5 text-sm text-muted-foreground">No social account connected yet.</p>}
          {connections.map((connection) => <div key={connection.id} className="space-y-2 rounded-lg border p-3"><div className="flex items-center gap-3">
            <ConnectionIcon provider={connection.provider} />
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{connection.accountName}</p><p className="text-xs capitalize text-muted-foreground">{connection.provider} {connection.accountType}</p></div>
            <Badge variant={connection.status === "active" ? "success" : connection.status === "error" ? "danger" : "muted"}>{connection.status === "error" ? "needs reconnecting" : connection.status}</Badge>
            {canManage && <form action={disconnectSocialAction}><input type="hidden" name="connectionId" value={connection.id} /><button title="Disconnect account" className="rounded-md p-2 text-muted-foreground hover:bg-muted hover:text-destructive"><Unplug className="size-4" /></button></form>}
          </div>
          {connection.status === "active" && <AutoReplySwitch connection={connection} canManage={canManage} hasActiveAgent={hasActiveAgent} />}
          {connection.status === "error" && <p className="border-t pt-2 text-xs text-destructive">
            Facebook stopped accepting this connection (access removed, password changed, or Page admin rights lost), so messages aren&apos;t being answered. Click Connect Facebook &amp; Instagram below to fix it.
          </p>}
          </div>)}
          {canManage && (metaConfigured
            ? <a className={buttonVariants()} href="/api/integrations/meta/connect"><Share2 className="size-4" />Connect Facebook & Instagram</a>
            : <p className="rounded-lg bg-muted p-3 text-xs text-muted-foreground">Connecting Facebook and Instagram is not available yet. Contact Auvryx support to have it switched on.</p>)}
        </CardContent>
      </Card>

      <Card>
        <CardHeader><CardTitle className="flex items-center gap-2"><ShieldCheck className="size-5 text-primary" />Automation controls</CardTitle><p className="text-sm text-muted-foreground">Auvryx never publishes an AI suggestion without owner approval. The switch controls whether approved, due posts may execute.</p></CardHeader>
        <CardContent>
          <form action={settingsFormAction} className="space-y-4">
            <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="enabled" defaultChecked={settings.enabled} disabled={!canManage} />Run approved scheduled posts automatically</label>
            <div className="grid gap-3 sm:grid-cols-2"><label className="text-sm">Timezone<input name="timezone" defaultValue={settings.timezone} required disabled={!canManage} className="mt-1 h-10 w-full rounded-md border bg-background px-3" /></label><label className="text-sm">Preferred time<input type="time" name="postingTime" defaultValue={settings.postingTime} required disabled={!canManage} className="mt-1 h-10 w-full rounded-md border bg-background px-3" /></label></div>
            <fieldset disabled={!canManage}><legend className="mb-2 text-sm">Preferred posting days</legend><div className="flex flex-wrap gap-2">{DAYS.map(([value, label]) => <label key={value} className="flex items-center gap-1 rounded-md border px-2 py-1.5 text-xs"><input type="checkbox" name="postingDay" value={value} defaultChecked={settings.postingDays.includes(value)} />{label}</label>)}</div></fieldset>
            <Result state={settingsState} />
            {canManage && <Button disabled={settingsPending}>{settingsPending ? "Saving…" : "Save controls"}</Button>}
          </form>
        </CardContent>
      </Card>
    </div>

    <Card>
      <CardHeader><CardTitle>Create a social post</CardTitle><p className="text-sm text-muted-foreground">Turn the strategist&apos;s recommendation into a draft. Instagram requires a public image URL.</p></CardHeader>
      <CardContent><form action={createAction} className="space-y-4">
        <input name="title" required maxLength={200} placeholder="Internal campaign title" disabled={!canManage} className="h-10 w-full rounded-md border bg-background px-3 text-sm" />
        <textarea name="content" required maxLength={5000} rows={5} placeholder="Write or paste the post copy…" disabled={!canManage} className="w-full rounded-md border bg-background p-3 text-sm" />
        <input name="mediaUrl" type="url" placeholder="https://… public image URL (optional for Facebook)" disabled={!canManage} className="h-10 w-full rounded-md border bg-background px-3 text-sm" />
        <fieldset disabled={!canManage}><legend className="mb-2 text-sm font-medium">Publish to</legend><div className="flex flex-wrap gap-2">{active.map((connection) => <label key={connection.id} className="flex items-center gap-2 rounded-md border px-3 py-2 text-sm"><input type="checkbox" name="connectionId" value={connection.id} />{connection.accountName} <span className="capitalize text-muted-foreground">({connection.provider})</span></label>)}</div></fieldset>
        <input type="hidden" name="submitForApproval" value="true" />
        <Result state={createState} />
        {canManage && <Button disabled={createPending || !active.length}><Send className="size-4" />{createPending ? "Saving…" : "Save for review"}</Button>}
      </form></CardContent>
    </Card>

    <Card>
      <CardHeader><CardTitle className="flex items-center gap-2"><CalendarDays className="size-5 text-primary" />Content calendar and approval queue</CardTitle><p className="text-sm text-muted-foreground">Every provider result is tracked separately, including failures.</p></CardHeader>
      <CardContent className="space-y-4">
        {!posts.length && <p className="rounded-lg border border-dashed p-8 text-center text-sm text-muted-foreground">No campaign drafts yet.</p>}
        {posts.map((post) => <PostRow key={post.id} post={post} timezone={settings.timezone} canManage={canManage} />)}
      </CardContent>
    </Card>
  </div>;
}

function PostRow({ post, timezone, canManage }: { post: SocialPost; timezone: string; canManage: boolean }) {
  const [state, action, pending] = useActionState(schedulePostAction, initial);
  const final = ["published", "partially_published", "cancelled"].includes(post.status);
  return <article className="space-y-3 rounded-lg border p-4">
    <div className="flex flex-wrap items-start justify-between gap-2"><div><h3 className="font-medium">{post.title}</h3><p className="mt-1 whitespace-pre-wrap text-sm text-muted-foreground">{post.content}</p></div><Badge variant={post.status === "published" ? "success" : post.status === "failed" ? "danger" : "muted"}>{post.status.replaceAll("_", " ")}</Badge></div>
    {post.scheduledAt && <p className="flex items-center gap-1 text-xs text-muted-foreground"><Clock3 className="size-3" />{new Date(post.scheduledAt).toLocaleString(undefined, { timeZone: timezone })} ({timezone})</p>}
    <div className="flex flex-wrap gap-2">{post.targets.map((target) => <span key={target.connectionId} title={target.lastError} className="rounded-full border px-2 py-1 text-xs capitalize">{target.accountName} · {target.status}</span>)}</div>
    {post.lastError && <p className="text-xs text-destructive">{post.lastError}</p>}
    {canManage && !final && post.status !== "publishing" && <div className="space-y-2 border-t pt-3"><form action={action} className="flex flex-wrap items-end gap-2"><input type="hidden" name="postId" value={post.id} /><input type="hidden" name="timezone" value={timezone} /><label className="text-xs">Approve and schedule ({timezone})<input type="datetime-local" name="scheduledLocal" required className="mt-1 block h-9 rounded-md border bg-background px-2 text-sm" /></label><Button size="sm" disabled={pending}><CheckCircle2 className="size-4" />{pending ? "Scheduling…" : "Approve"}</Button></form><Result state={state} /><form action={cancelPostAction}><input type="hidden" name="postId" value={post.id} /><Button size="sm" variant="outline">Cancel</Button></form></div>}
  </article>;
}
