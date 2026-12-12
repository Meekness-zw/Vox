import { Check, Code2, MessageCircle, ScrollText } from "lucide-react";
import { Topbar } from "@/components/dashboard/topbar";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { getSession } from "@/lib/auth/session-cookies";
import { DashboardDropCard } from "@/components/dashboard/dashboard-drop-card";
import { getEmbedForWorkspace } from "@/lib/assistant/embed";
import { assistantModeFor } from "@/lib/assistant/access";
import { getCalendarConnection, getCrmConnection, getOrCreateWidgetConfig, getWhatsAppProfile, getWorkspaceSendingNumber, getWorkspaceWhatsAppSenderSid, listAgents, listAuditEvents, listTeamInvitations, listWorkspaceUsers } from "@/lib/repository";
import { hasCalendarCredentials } from "@/lib/calendar";
import { cn } from "@/lib/utils";
import { Input } from "@/components/ui/input";
import { addConnectedSystem, deleteConnectedSystem, connectCrm, createInvitation, manageTeamMember, revokeInvitation, saveAssistantName, saveWhatsAppProfile, saveWidgetSettings } from "./actions";
import { getAssistantName, getChosenAssistantName } from "@/lib/assistant/name";
import { isVoxAdmin } from "@/lib/admin";
import { listConnectedSystems } from "@/lib/connected-systems";

export const dynamic = "force-dynamic";

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ invite?: string }> }) {
  const session = await getSession();
  const workspaceId = session?.workspaceId ?? "ws_demo";
  const team = await listWorkspaceUsers(workspaceId);
  const invitations = await listTeamInvitations(workspaceId);
  const agents = await listAgents(workspaceId);
  const widgetAgent = agents.find((a) => a.type === "chat" && a.status === "active") ?? agents[0];
  const widget = widgetAgent ? await getOrCreateWidgetConfig(workspaceId, widgetAgent.id) : null;
  const crm = await getCrmConnection(workspaceId);
  const audit = await listAuditEvents(workspaceId);
  const { invite } = await searchParams;
  const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? "http://localhost:3000";
  const inviteUrl = invite ? `${appUrl}/invite/${invite}` : "";
  const widgetCode = widget ? `<script async src="${appUrl}/api/widget/${widget.public_token}/script"></script>` : "";
  const calendarConnected = hasCalendarCredentials()
    ? Boolean(await getCalendarConnection(workspaceId))
    : false;
  const twilioConfigured = Boolean(process.env.TWILIO_ACCOUNT_SID && process.env.TWILIO_AUTH_TOKEN);
  const [voiceNumber, whatsappNumber] = await Promise.all([
    getWorkspaceSendingNumber(workspaceId, "voice"),
    getWorkspaceSendingNumber(workspaceId, "whatsapp"),
  ]);
  const voiceConfigured = twilioConfigured && Boolean(voiceNumber);
  const whatsappConfigured = twilioConfigured && Boolean(whatsappNumber);
  const [whatsappProfile, whatsappSenderSid] = await Promise.all([
    getWhatsAppProfile(workspaceId),
    getWorkspaceWhatsAppSenderSid(workspaceId),
  ]);

  const [dropEmbed, dropEligible] = await Promise.all([
    getEmbedForWorkspace(workspaceId).catch(() => null),
    session ? assistantModeFor({ ...session, email: session.actingAsWorkspace ? "" : session.email, role: "Owner" }).then(Boolean) : Promise.resolve(false),
  ]);
  const isAdmin = Boolean(session && isVoxAdmin(session.email) && !session.actingAsWorkspace);
  const [chosenName, currentName] = await Promise.all([
    getChosenAssistantName(workspaceId),
    getAssistantName(workspaceId, isAdmin ? "admin" : "client"),
  ]);
  const systems = await listConnectedSystems(workspaceId);
  const canManageDrop = ["Owner", "Admin"].includes(team.find((m) => m.id === session?.userId)?.role ?? session?.role ?? "");

  return (
    <>
      <Topbar title="Settings" />
      <div className="space-y-6 p-4 sm:p-6">
        {/* Team */}
        <Card>
          {/* The title and invite form only sit side by side once there is
              room; on a phone they stack so the email field can go full width. */}
          <CardHeader className="flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <CardTitle>Team management</CardTitle>
              <p className="text-sm text-muted-foreground">
                Roles & permissions for your workspace
              </p>
            </div>
            <form action={createInvitation} className="flex w-full flex-wrap gap-2 sm:w-auto">
              <Input name="email" type="email" placeholder="teammate@company.com" className="h-8 w-full min-w-0 sm:w-52" required />
              <select name="role" className="h-8 rounded-md border bg-background px-2 text-sm"><option>Agent</option><option>Bookkeeper</option><option>Admin</option></select>
              <Button size="sm">Create invite link</Button>
            </form>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0">
            {team.map((m) => (
              <div key={m.email} className="flex items-center gap-3 px-5 py-3.5">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-accent text-sm font-medium text-accent-foreground">
                  {m.name.slice(0, 1)}
                </div>
                {/* `min-w-0` alone only lets the box shrink; the address is one
                    unbroken string, so it needs truncating to stay inside. */}
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-medium">{m.name}</div>
                  <div className="truncate text-xs text-muted-foreground">{m.email}</div>
                </div>
                {m.role === "Owner" ? <Badge variant="default">Owner</Badge> : <form action={manageTeamMember} className="flex items-center gap-2">
                  <input type="hidden" name="userId" value={m.id} />
                  <select name="role" defaultValue={m.role} className="h-8 rounded-md border bg-background px-2 text-xs"><option>Agent</option><option>Bookkeeper</option><option>Admin</option></select>
                  <Button size="sm" variant="outline" name="intent" value="role">Save</Button>
                  <Button size="sm" variant="outline" name="intent" value="deactivate">Deactivate</Button>
                </form>}
              </div>
            ))}
            {invitations.filter((i) => !i.accepted_at && !i.revoked_at).map((i) => <div key={String(i.id)} className="flex items-center justify-between px-5 py-3 text-sm">
              <span>{String(i.email)} · pending {String(i.role)}</span><form action={revokeInvitation} className="flex items-center gap-2"><input type="hidden" name="id" value={String(i.id)} /><Badge variant="muted">Expires {new Date(i.expires_at as Date).toLocaleDateString()}</Badge><Button size="sm" variant="outline">Revoke</Button></form>
            </div>)}
          </CardContent>
        </Card>
        {inviteUrl && <Card><CardHeader><CardTitle>Invitation link created</CardTitle></CardHeader><CardContent>
          <p className="mb-2 text-sm text-muted-foreground">Copy and send this link directly to your teammate. It expires in seven days.</p>
          <Input readOnly value={inviteUrl} />
        </CardContent></Card>}

        <Card><CardHeader><CardTitle>Your assistant&apos;s name</CardTitle>
          <p className="text-sm text-muted-foreground">
            {isAdmin
              ? "What your operations AI answers to."
              : "Your bot and your Business AI answer to this name. Call them by it and they know you mean them."}
          </p></CardHeader>
          <CardContent>
            {canManageDrop ? (
              <form action={saveAssistantName} className="flex flex-wrap gap-2">
                <Input name="assistantName" defaultValue={chosenName ?? ""} placeholder={currentName} maxLength={40} className="max-w-xs" aria-label="Assistant name" />
                <Button>Save name</Button>
              </form>
            ) : (
              <p className="text-sm">{currentName}</p>
            )}
          </CardContent>
        </Card>

        <Card id="systems"><CardHeader><CardTitle>Connected systems</CardTitle>
          <p className="text-sm text-muted-foreground">Your other software, through its API: your own admin system, stock, bookings. Your AI can look things up in it, and change things only if you allow it (it asks you first, every time). Keys are stored encrypted.</p></CardHeader>
          <CardContent className="space-y-4">
            {systems.length > 0 && (
              <ul className="divide-y divide-border rounded-xl border">
                {systems.map((s) => (
                  <li key={s.id} className="flex flex-wrap items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{s.name} <span className="font-normal text-muted-foreground">· {s.allowChanges ? "can look up and change" : "look up only"}</span></p>
                      <p className="truncate text-xs text-muted-foreground">{s.baseUrl}{s.hasSecret ? " · key saved" : ""}</p>
                    </div>
                    {canManageDrop && <form action={deleteConnectedSystem}><input type="hidden" name="id" value={s.id} /><Button size="sm" variant="outline">Remove</Button></form>}
                  </li>
                ))}
              </ul>
            )}
            {canManageDrop ? (
              <form action={addConnectedSystem} className="grid gap-3 sm:grid-cols-2">
                <Input name="name" placeholder="Name, e.g. Ivhu admin" maxLength={80} required aria-label="System name" />
                <Input name="baseUrl" type="url" placeholder="API address, e.g. https://ivhu.vercel.app/api" required aria-label="API address" />
                <textarea name="about" rows={3} maxLength={4000} placeholder={"What's there and how to ask it, e.g.\norders: GET orders?status=open, GET orders/{id}\ncustomers: GET customers?search=name"} className="rounded-lg border bg-background p-3 text-sm sm:col-span-2" aria-label="What's in it" />
                <Input name="authHeader" placeholder="Key header (default Authorization)" maxLength={60} aria-label="Key header name" />
                <Input name="secret" type="password" placeholder="API key or token" autoComplete="off" aria-label="API key" />
                <label className="flex items-center gap-2 text-sm sm:col-span-2"><input type="checkbox" name="allowChanges" className="size-4" /> Allow the AI to make changes (it asks first each time)</label>
                <Button className="sm:col-span-2 sm:justify-self-start">Connect system</Button>
              </form>
            ) : <p className="text-sm text-muted-foreground">Only the owner or an admin can connect systems.</p>}
          </CardContent>
        </Card>

        <DashboardDropCard embed={dropEmbed} eligible={dropEligible} canManage={canManageDrop} appUrl={appUrl} />

        <Card id="website"><CardHeader><CardTitle className="flex items-center gap-2"><Code2 className="size-4 text-primary" />Website chat widget</CardTitle>
          <p className="text-sm text-muted-foreground">Paste this before the closing body tag on the client website.</p></CardHeader>
          <CardContent>{widget ? <div className="space-y-4"><textarea readOnly value={widgetCode} className="h-24 w-full rounded-lg border bg-muted p-3 font-mono text-xs" />
            <form action={saveWidgetSettings} className="grid gap-3 sm:grid-cols-2">
              <Input name="title" defaultValue={String(widget.title)} placeholder="Widget title" required />
              <Input name="welcomeMessage" defaultValue={String(widget.welcome_message)} placeholder="Welcome message" required />
              <textarea name="allowedDomains" defaultValue={Array.isArray(widget.allowed_domains) ? widget.allowed_domains.join("\n") : ""} placeholder={"Allowed domains, one per line\nexample.com\nLeave empty to allow all"} className="min-h-24 rounded-lg border bg-background p-3 text-sm sm:col-span-2" />
              <Button className="sm:w-fit">Save widget settings</Button>
            </form>
          </div> : <p className="text-sm text-muted-foreground">Create an active agent before enabling the widget.</p>}</CardContent>
        </Card>

        <Card><CardHeader><CardTitle className="flex items-center gap-2"><MessageCircle className="size-4 text-primary" />WhatsApp business profile</CardTitle>
          <p className="text-sm text-muted-foreground">
            The name, picture and details customers see in WhatsApp.{" "}
            {whatsappSenderSid
              ? "Changes are sent to WhatsApp on save. Meta reviews display-name changes before they go live."
              : "This workspace is still on the shared Twilio sandbox, which always shows Twilio's own name and picture. Your details are saved now and applied automatically once your own WhatsApp sender is approved."}
          </p></CardHeader>
          <CardContent>
            <form action={saveWhatsAppProfile} className="grid gap-3 sm:grid-cols-2">
              <Input name="displayName" defaultValue={whatsappProfile?.displayName ?? ""} placeholder="Display name, e.g. Chovha" maxLength={120} />
              <Input name="logoUrl" type="url" defaultValue={whatsappProfile?.logoUrl ?? ""} placeholder="Logo URL (https://...)" />
              <Input name="about" defaultValue={whatsappProfile?.about ?? ""} placeholder="About, max 139 characters" maxLength={139} />
              <Input name="website" type="url" defaultValue={whatsappProfile?.website ?? ""} placeholder="Website (https://...)" />
              <Input name="vertical" defaultValue={whatsappProfile?.vertical ?? ""} placeholder="Industry, e.g. Retail" maxLength={60} />
              <textarea name="description" defaultValue={whatsappProfile?.description ?? ""} placeholder="Short business description" maxLength={512} className="min-h-20 rounded-lg border bg-background p-3 text-sm sm:col-span-2" />
              <div className="flex flex-wrap items-center gap-3 sm:col-span-2">
                <Button className="sm:w-fit">Save WhatsApp profile</Button>
                {whatsappProfile && <Badge variant={whatsappProfile.syncStatus === "synced" ? "success" : whatsappProfile.syncStatus === "failed" ? "danger" : "muted"}>
                  {whatsappProfile.syncStatus === "synced" ? "Live on WhatsApp"
                    : whatsappProfile.syncStatus === "failed" ? "WhatsApp rejected the update"
                    : whatsappProfile.syncStatus === "no_sender" ? "Saved — awaiting your own sender"
                    : "Not sent yet"}
                </Badge>}
              </div>
              {whatsappProfile?.syncStatus === "failed" && whatsappProfile.syncError &&
                <p className="text-xs text-red-600 sm:col-span-2">{whatsappProfile.syncError}</p>}
            </form>
          </CardContent>
        </Card>

        <Card><CardHeader><CardTitle>CRM webhook</CardTitle>
          <p className="text-sm text-muted-foreground">Send captured website leads to any HTTPS management system. The optional secret is sent as a Bearer token.</p></CardHeader>
          <CardContent><form action={connectCrm} className="grid gap-3 sm:grid-cols-3">
            <Input name="name" placeholder="CRM name" defaultValue={crm ? String(crm.name) : "Company CRM"} required />
            <Input name="webhookUrl" type="url" placeholder="https://crm.example.com/webhooks/vox" defaultValue={crm ? String(crm.webhook_url) : ""} required />
            <Input name="secret" type="password" placeholder={crm ? "Leave blank to replace with none" : "Optional API secret"} />
            <Button className="sm:col-span-3 sm:w-fit">{crm ? "Update CRM connection" : "Connect CRM"}</Button>
          </form></CardContent>
        </Card>

        {/* Integrations */}
        <Card>
          <CardHeader>
            <CardTitle>Integrations</CardTitle>
            <p className="text-sm text-muted-foreground">
              Live connections for this workspace
            </p>
          </CardHeader>
          <CardContent>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {/* Google Calendar — real OAuth connection */}
              <div className="flex items-center justify-between rounded-lg border border-border p-4">
                <div>
                  <div className="text-sm font-medium">Google Calendar</div>
                  <div className="text-xs text-muted-foreground">Calendar</div>
                </div>
                {calendarConnected ? (
                  <Badge variant="success">
                    <Check className="size-3" /> Connected
                  </Badge>
                ) : (
                  <a
                    href="/api/integrations/google/connect"
                    className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
                  >
                    Connect
                  </a>
                )}
              </div>

              {/* Twilio voice + WhatsApp — env-var driven, same as System status */}
              <div className="flex items-center justify-between rounded-lg border border-border p-4">
                <div>
                  <div className="text-sm font-medium">Twilio</div>
                  <div className="text-xs text-muted-foreground">Telephony</div>
                </div>
                {voiceConfigured ? (
                  <Badge variant="success">
                    <Check className="size-3" /> {voiceNumber}
                  </Badge>
                ) : (
                  <span className="text-xs text-muted-foreground">Assign a Twilio voice number</span>
                )}
              </div>
              <div className="flex items-center justify-between rounded-lg border border-border p-4">
                <div>
                  <div className="text-sm font-medium">WhatsApp Business</div>
                  <div className="text-xs text-muted-foreground">Messaging</div>
                </div>
                {whatsappConfigured ? (
                  <Badge variant="success">
                    <Check className="size-3" /> {whatsappNumber}
                  </Badge>
                ) : (
                  <span className="text-xs text-muted-foreground">Assign an approved sender</span>
                )}
              </div>

            </div>
          </CardContent>
        </Card>

        {/* Audit log */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <ScrollText className="size-4 text-primary" /> Audit log
            </CardTitle>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0">
            {audit.length ? audit.map((e) => <div key={String(e.id)} className="flex justify-between px-5 py-3 text-sm"><span>{String(e.action)} · {String(e.actor_email)}</span><span className="text-muted-foreground">{new Date(e.created_at as Date).toLocaleString()}</span></div>) : <div className="px-5 py-6 text-sm text-muted-foreground">No recorded workspace events yet.</div>}
          </CardContent>
        </Card>
      </div>
    </>
  );
}
