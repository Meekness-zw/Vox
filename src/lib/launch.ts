import {
  addAuditEvent,
  findUserByEmail,
  getAgentById,
  getCrmConnection,
  getOrCreateWidgetConfig,
  getWorkspaceSubscription,
  listKnowledgeSources,
  listTeamInvitations,
  revokeTeamInvitation,
  updateBotRequest,
  upsertAgent,
  getAdminBotRequest,
} from "@/lib/repository";
import { inviteOwner } from "@/lib/client-onboarding";
import { getEmbedForWorkspace } from "@/lib/assistant/embed";
import { getOrientation } from "@/lib/assistant/orientation";
import type { BotRequest } from "@/lib/types";

/**
 * Taking a client's bot live: where it stands, switching it on, and inviting
 * the owner. Shared by the Setup tab and the operations AI.
 */

type Actor = { userId: string; email: string };

export async function launchChecklist(request: BotRequest) {
  const [subscription, agent, knowledge, widget, embed, crm, invites, owner] = await Promise.all([
    getWorkspaceSubscription(request.workspaceId),
    request.agentId ? getAgentById(request.agentId, request.workspaceId) : Promise.resolve(undefined),
    listKnowledgeSources(request.workspaceId).catch(() => []),
    request.agentId ? getOrCreateWidgetConfig(request.workspaceId, request.agentId).catch(() => null) : Promise.resolve(null),
    getEmbedForWorkspace(request.workspaceId).catch(() => null),
    getCrmConnection(request.workspaceId).catch(() => null),
    listTeamInvitations(request.workspaceId).catch(() => []),
    request.contactEmail ? findUserByEmail(request.contactEmail).catch(() => null) : Promise.resolve(null),
  ]);
  const orientation = agent ? await getOrientation(agent.id, request.workspaceId).catch(() => null) : null;
  const wants = (channel: string) => request.channels.includes(channel);
  const pendingInvite = (invites as Array<Record<string, unknown>>).find(
    (i) => !i.accepted_at && String(i.role) === "Owner" && new Date(String(i.expires_at)) > new Date(),
  );
  const domains = Array.isArray(widget?.allowed_domains) ? (widget.allowed_domains as unknown[]).map(String) : [];

  const steps: { step: string; done: boolean; detail: string }[] = [
    { step: "Paid", done: subscription.status === "active", detail: `${subscription.plan} · ${subscription.status}` },
    { step: "Bot built", done: Boolean(agent), detail: agent ? `${agent.name} (${agent.status})` : "not built yet" },
    { step: "Knowledge", done: knowledge.length > 0, detail: `${knowledge.length} source${knowledge.length === 1 ? "" : "s"}` },
  ];
  if (wants("Phone calls") || wants("SMS")) {
    steps.push({ step: "Phone number", done: Boolean(request.routingPhone), detail: request.routingPhone ?? "none yet: connect one we own, or buy one" });
  }
  if (wants("WhatsApp")) {
    const status = request.whatsappSenderStatus ?? "";
    steps.push({
      step: "WhatsApp",
      done: status.toUpperCase() === "ONLINE",
      detail: !request.whatsappPhone
        ? "no WhatsApp number on file: ask the client for it"
        : !request.whatsappSenderSid
          ? `${request.whatsappPhone}: needs the client's Meta WhatsApp Business Account ID to start`
          : `${request.whatsappPhone}: ${status || "registration started"}`,
    });
  }
  if (wants("Website chat")) {
    steps.push({
      step: "Website chat",
      done: domains.length > 0,
      detail: domains.length ? `allowed on ${domains.join(", ")}; the snippet must be on their site` : "set their website domain, then the snippet goes on their site",
    });
  }
  steps.push({ step: "Live", done: agent?.status === "active" && request.status === "live", detail: `request ${request.status.replaceAll("_", " ")}` });
  steps.push({
    step: "Owner invited",
    done: Boolean(owner) || Boolean(pendingInvite),
    detail: owner ? `${request.contactEmail} has signed in` : pendingInvite ? `invitation to ${String(pendingInvite.email)} waiting` : `not yet (${request.contactEmail || "no email on file"})`,
  });

  return {
    requestId: request.id,
    workspaceId: request.workspaceId,
    business: request.businessName,
    channels: request.channels,
    steps,
    optional: {
      orientation: orientation?.status ?? "not started (the owner does this after signing in)",
      dashboardDrop: embed?.enabled ? `on for ${embed.domains.join(", ")}` : "off",
      crm: crm ? `connected to ${String(crm.name)}` : "not connected",
    },
    nextSteps: steps.filter((s) => !s.done).map((s) => `${s.step}: ${s.detail}`),
  };
}

/** Invite the owner, replacing any older invitation that's still waiting. */
export async function inviteClientOwnerFor(actor: Actor, request: BotRequest, email: string, name: string) {
  if (await findUserByEmail(email)) return { invited: false, note: `${email} already has an account; they can sign in now.` };
  const waiting = (await listTeamInvitations(request.workspaceId)) as Array<Record<string, unknown>>;
  for (const old of waiting.filter((i) => !i.accepted_at && String(i.email) === email)) {
    await revokeTeamInvitation(String(old.id), request.workspaceId);
  }
  const invite = await inviteOwner({ workspaceId: request.workspaceId, email, name, businessName: request.businessName, invitedBy: actor.userId });
  await addAuditEvent(request.workspaceId, actor.email, "owner.invited_by_assistant", { email, emailed: invite.emailed });
  return {
    invited: true,
    emailed: invite.emailed,
    link: invite.link,
    note: invite.emailed ? `Invitation emailed to ${email}.` : "Email isn't set up, so send them this link yourself.",
  };
}

/** Switch the bot on for customers, and invite the owner if asked. */
export async function goLiveFor(actor: Actor, request: BotRequest, invite: boolean) {
  if (!request.agentId) throw new Error(`${request.businessName}'s bot hasn't been built yet.`);
  const agent = await getAgentById(request.agentId, request.workspaceId);
  if (!agent) throw new Error("The bot record is missing. Rebuild it.");
  const subscription = await getWorkspaceSubscription(request.workspaceId);
  if (subscription.status !== "active") throw new Error(`${request.businessName} hasn't paid yet.`);
  await upsertAgent({ ...agent, status: "active" }, request.workspaceId);
  await updateBotRequest({ id: request.id, status: "live", agentId: agent.id, adminNotes: "Your bot is live." });
  await addAuditEvent(request.workspaceId, actor.email, "bot.went_live", { agentId: agent.id });
  const invited = invite && request.contactEmail
    ? await inviteClientOwnerFor(actor, request, request.contactEmail.toLowerCase(), request.contactName ?? "")
        .catch((e: Error) => ({ invited: false, emailed: false, link: "", note: e.message }))
    : null;
  const fresh = (await getAdminBotRequest(request.id)) ?? request;
  return { agent, invite: invited, stillToConnect: (await launchChecklist(fresh)).nextSteps };
}
