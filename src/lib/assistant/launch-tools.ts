import { Resend } from "resend";
import {
  addAuditEvent,
  findUserByEmail,
  getAdminBotRequest,
  getAgentById,
  getCrmConnection,
  getOrCreateWidgetConfig,
  getWorkspaceSubscription,
  listKnowledgeSources,
  listTeamInvitations,
  revokeTeamInvitation,
  updateBotRequest,
  updateWidgetConfig,
  upsertAgent,
} from "@/lib/repository";
import { inviteOwner } from "@/lib/client-onboarding";
import { buyVoiceNumber, connectVoiceNumber, refreshWhatsApp, startWhatsApp, verifyWhatsApp } from "@/lib/client-channels";
import { generateReply, type SimpleMessage } from "@/lib/agent-runtime";
import { retrieveContext } from "@/lib/rag";
import { getEmbedForWorkspace, normalizeDomains, saveEmbed } from "./embed";
import { getChosenAssistantName, setAssistantName, swapName } from "./name";
import { getOrientation } from "./orientation";
import { oneOf, text } from "./tools";
import type { AssistantContext, AssistantTool } from "./types";
import type { Agent, BotRequest } from "@/lib/types";

/**
 * Taking a client's bot from "built" to live: test it, change it, connect
 * its phone, WhatsApp and website, ask the client for what's missing, switch
 * it on, and invite the owner. Admin only. Shares its code with the admin
 * pages, so the AI does exactly what a person clicking through would.
 */

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://vox-tawny.vercel.app").replace(/\/$/, "");

function adminOnly(ctx: AssistantContext) {
  if (ctx.mode !== "admin") throw new Error("Only the Auvryx admin can do that.");
}

async function requestOf(args: Record<string, unknown>): Promise<BotRequest> {
  const request = await getAdminBotRequest(text(args, "requestId", { required: true, max: 100 })!);
  if (!request) throw new Error("Bot request not found. Use bot_requests to get its requestId.");
  return request;
}

async function builtBot(request: BotRequest): Promise<Agent> {
  if (!request.agentId) throw new Error(`${request.businessName}'s bot hasn't been built yet. Build it first.`);
  const agent = await getAgentById(request.agentId, request.workspaceId);
  if (!agent) throw new Error("The bot record is missing. Rebuild it.");
  return agent;
}

const requestCard = (request: BotRequest, subtitle: string) => ({
  title: request.businessName, subtitle, href: `/dashboard/admin/requests/${request.id}`,
});

/* ---- Where a launch stands -------------------------------------------- */

async function checklist(request: BotRequest) {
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

const launchChecklist: AssistantTool = {
  name: "launch_checklist",
  kind: "read",
  description:
    "Everything that stands between a client's bot and going live: payment, build, knowledge, phone number, WhatsApp, " +
    "website chat, switching on, and the owner's invitation, with what's done and what's next. Use it after a build " +
    "finishes and whenever they ask what's left, then walk them through the next step.",
  parameters: { type: "object", properties: { requestId: { type: "string" } }, required: ["requestId"] },
  async run(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const data = await checklist(request);
    return { data, cards: [requestCard(request, `${data.steps.filter((s) => s.done).length}/${data.steps.length} ready`)] };
  },
};

/* ---- Try it and change it ---------------------------------------------- */

const testBot: AssistantTool = {
  name: "test_bot",
  kind: "read",
  description:
    "Talk to a client's bot as a customer would and see exactly what it answers, using its real instructions and " +
    "knowledge. Nothing is booked or sent. Use it to test before going live, and after changing it.",
  parameters: {
    type: "object",
    properties: {
      requestId: { type: "string" },
      message: { type: "string", description: "What the customer says" },
      earlier: {
        type: "array",
        description: "Earlier turns of the same test conversation, oldest first",
        items: { type: "object", properties: { role: { type: "string", enum: ["user", "assistant"] }, content: { type: "string" } } },
      },
    },
    required: ["requestId", "message"],
  },
  async run(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const agent = await builtBot(request);
    const message = text(args, "message", { required: true, max: 2000 })!;
    const earlier: SimpleMessage[] = (Array.isArray(args.earlier) ? args.earlier : [])
      .slice(-10)
      .map((m) => m as { role?: unknown; content?: unknown })
      .filter((m) => (m.role === "user" || m.role === "assistant") && typeof m.content === "string")
      .map((m) => ({ role: m.role as "user" | "assistant", content: String(m.content).slice(0, 2000) }));
    const knowledge = await retrieveContext(request.workspaceId, message).catch(() => null);
    // No tool context: the bot talks but can't book, invoice or message anyone.
    const reply = await generateReply(agent, [...earlier, { role: "user", content: message }], knowledge?.text);
    return { data: { bot: agent.name, customerSaid: message, botReplied: reply, knowledgeUsed: knowledge?.sources ?? [] } };
  },
};

const EDITABLE = ["name", "greeting", "personality", "instructions", "addInstruction", "businessHours", "escalation", "language", "voice", "type"] as const;

const editBot: AssistantTool = {
  name: "edit_bot",
  kind: "write",
  description:
    "Change a client's bot: its name, greeting, personality, instructions (replace them, or add one rule with " +
    "addInstruction), business hours, when it hands over to a person, language, voice, or whether it's a voice or chat bot. " +
    "Renaming it also renames the client's Business AI. Test it afterwards.",
  parameters: {
    type: "object",
    properties: {
      requestId: { type: "string" },
      name: { type: "string" },
      greeting: { type: "string" },
      personality: { type: "string" },
      instructions: { type: "string", description: "Replaces the bot's full instructions" },
      addInstruction: { type: "string", description: "One rule to add to its instructions" },
      businessHours: { type: "string" },
      escalation: { type: "string" },
      language: { type: "string" },
      voice: { type: "string" },
      type: { type: "string", enum: ["voice", "chat"] },
    },
    required: ["requestId"],
  },
  async describe(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const agent = await builtBot(request);
    const changes = EDITABLE.filter((key) => text(args, key, { max: 8000 }));
    if (!changes.length) throw new Error("Say what to change.");
    const summary = changes.map((key) => {
      const value = text(args, key, { max: 8000 })!;
      return key === "instructions" ? "replace its instructions"
        : key === "addInstruction" ? `add the rule "${value.slice(0, 140)}"`
        : `set ${key === "type" ? "bot type" : key} to "${value.slice(0, 140)}"`;
    });
    return `Change ${agent.name} (${request.businessName}): ${summary.join("; ")}.`;
  },
  async run(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const agent = await builtBot(request);
    const value = (key: string, max = 8000) => text(args, key, { max });
    const name = value("name", 40);
    if (name && !/^[\p{L}\p{N}][\p{L}\p{N} '.\-]*$/u.test(name)) throw new Error("Use a plain name, like Ama or Charlie.");
    const rename = (s: string) => (name ? swapName(s, agent.name, name) : s);
    const added = value("addInstruction", 1000);
    const type = oneOf(args, "type", ["voice", "chat"] as const);
    const next: Agent = {
      ...agent,
      name: name ?? agent.name,
      greeting: value("greeting", 1000) ?? rename(agent.greeting),
      personality: value("personality", 2000) ?? rename(agent.personality),
      systemPrompt: `${value("instructions") ?? rename(agent.systemPrompt)}${added ? `\n- ${added}` : ""}`,
      businessHours: value("businessHours", 1000) ?? agent.businessHours,
      escalation: value("escalation", 2000) ?? agent.escalation,
      language: value("language", 200) ?? agent.language,
      voice: value("voice", 120) ?? agent.voice,
      type: type ?? agent.type,
    };
    await upsertAgent(next, request.workspaceId);
    // One assistant, one name: the client's Business AI answers to it too.
    if (name && (!(await getChosenAssistantName(request.workspaceId)) || (await getChosenAssistantName(request.workspaceId)) === agent.name)) {
      await setAssistantName(request.workspaceId, name);
    }
    await addAuditEvent(request.workspaceId, ctx.email, "bot.edited_by_assistant", { agentId: agent.id, changed: EDITABLE.filter((k) => value(k)) });
    return { data: { bot: next.name, updated: EDITABLE.filter((k) => value(k)), note: "Test it with test_bot." }, cards: [requestCard(request, `${next.name} updated`)] };
  },
};

/* ---- Phone, WhatsApp and website --------------------------------------- */

const connectPhone: AssistantTool = {
  name: "connect_phone_number",
  kind: "write",
  description: "Connect a Twilio phone number Auvryx already owns to a client's bot, so calls (and SMS) to it reach the bot.",
  parameters: { type: "object", properties: { requestId: { type: "string" }, number: { type: "string", description: "With country code, e.g. +263771234567" } }, required: ["requestId", "number"] },
  async describe(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    await builtBot(request);
    return `Connect ${text(args, "number", { required: true, max: 30 })} to ${request.businessName}'s bot.`;
  },
  async run(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const number = await connectVoiceNumber(request.id, text(args, "number", { required: true, max: 30 })!, ctx.email);
    return { data: { connected: number }, cards: [requestCard(request, `Phone ${number} connected`)] };
  },
};

const buyPhone: AssistantTool = {
  name: "buy_phone_number",
  kind: "write",
  destructive: true,
  description: "Buy a new Twilio phone number for a client's bot and connect it. This costs money every month, so say so before asking.",
  parameters: {
    type: "object",
    properties: {
      requestId: { type: "string" },
      country: { type: "string", description: "Two-letter country code, e.g. US, GB, ZA" },
      areaCode: { type: "string" },
    },
    required: ["requestId", "country"],
  },
  async describe(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    await builtBot(request);
    if (request.routingPhone) throw new Error(`${request.businessName} already has ${request.routingPhone}.`);
    const country = text(args, "country", { required: true, max: 2 })!.toUpperCase();
    const area = text(args, "areaCode", { max: 6 });
    return `Buy a ${country} phone number${area ? ` in area code ${area}` : ""} for ${request.businessName}'s bot. It's billed by Twilio every month.`;
  },
  async run(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const number = await buyVoiceNumber(request.id, text(args, "country", { required: true, max: 2 })!.toUpperCase(), text(args, "areaCode", { max: 6 }) ?? "", ctx.email);
    return { data: { bought: number }, cards: [requestCard(request, `Phone ${number} bought and connected`)] };
  },
};

const whatsappSetup: AssistantTool = {
  name: "whatsapp_setup",
  kind: "write",
  description:
    "Connect a client's WhatsApp number to their bot, one step at a time. start: needs their Meta WhatsApp Business " +
    "Account ID; Meta then texts (or calls) a code to their WhatsApp number. verify: the code they received. " +
    "refresh: check whether Meta has approved it and connect it once it's online.",
  parameters: {
    type: "object",
    properties: {
      requestId: { type: "string" },
      step: { type: "string", enum: ["start", "verify", "refresh"] },
      wabaId: { type: "string" },
      method: { type: "string", enum: ["sms", "voice"] },
      code: { type: "string" },
      senderSid: { type: "string" },
    },
    required: ["requestId", "step"],
  },
  async describe(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const step = oneOf(args, "step", ["start", "verify", "refresh"] as const, true)!;
    return step === "start"
      ? `Register ${request.whatsappPhone ?? "the client's number"} as ${request.businessName}'s WhatsApp sender. Meta will send a code to that number.`
      : step === "verify"
        ? `Verify ${request.businessName}'s WhatsApp number with the code ${text(args, "code", { required: true, max: 12 })}.`
        : `Check ${request.businessName}'s WhatsApp approval and connect it if it's ready.`;
  },
  async run(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const step = oneOf(args, "step", ["start", "verify", "refresh"] as const, true)!;
    const status = step === "start"
      ? await startWhatsApp(request.id, text(args, "wabaId", { required: true, max: 30 })!, oneOf(args, "method", ["sms", "voice"] as const) ?? "sms", ctx.email)
      : step === "verify"
        ? await verifyWhatsApp(request.id, text(args, "code", { required: true, max: 12 })!, ctx.email)
        : await refreshWhatsApp(request.id, text(args, "senderSid", { max: 60 }) ?? "", ctx.email);
    const online = status.toUpperCase() === "ONLINE";
    return {
      data: { status, connected: online, next: online ? "WhatsApp is live for the bot." : step === "start" ? "Ask the client for the code Meta sends them." : "Meta hasn't approved it yet. Check again later." },
      cards: [requestCard(request, `WhatsApp ${status.toLowerCase()}`)],
    };
  },
};

const INSTALL = [
  "WordPress: Appearance → Theme File Editor → footer.php, before </body> (or any 'insert headers and footers' plugin).",
  "Wix: Settings → Custom code → Add custom code → Body - end, all pages.",
  "Shopify: Online Store → Themes → Edit code → theme.liquid, before </body>.",
  "Squarespace: Settings → Advanced → Code injection → Footer.",
  "Anything else: their developer pastes it just before </body> on every page.",
];

const connectWebsite: AssistantTool = {
  name: "connect_website",
  kind: "write",
  description:
    "Put a client's bot on their website: allow their domain and get the one-line chat snippet, with exactly where it goes " +
    "for WordPress, Wix, Shopify, Squarespace or a developer. Optionally also turn on the AI drop for the client's own " +
    "admin dashboard on those domains. You can't log in to their website yourself: give them the snippet, or email it with request_from_client.",
  parameters: {
    type: "object",
    properties: {
      requestId: { type: "string" },
      domains: { type: "string", description: "Their website domains, e.g. moyoauto.co.zw, www.moyoauto.co.zw" },
      welcomeMessage: { type: "string" },
      dashboardDrop: { type: "boolean", description: "Also put their Business AI on their own admin dashboard" },
    },
    required: ["requestId", "domains"],
  },
  async describe(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    await builtBot(request);
    const domains = normalizeDomains(text(args, "domains", { required: true, max: 500 })!);
    if (!domains.length) throw new Error("Those don't look like website domains.");
    return `Allow ${request.businessName}'s bot on ${domains.join(", ")}${args.dashboardDrop === true ? " and turn on their dashboard AI drop there" : ""}, and get the snippet for their site.`;
  },
  async run(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const agent = await builtBot(request);
    const domains = normalizeDomains(text(args, "domains", { required: true, max: 500 })!);
    if (!domains.length) throw new Error("Those don't look like website domains.");
    const widget = await getOrCreateWidgetConfig(request.workspaceId, agent.id);
    if (!widget) throw new Error("The database is not connected.");
    await updateWidgetConfig({
      workspaceId: request.workspaceId,
      allowedDomains: domains,
      title: String(widget.title ?? "") || request.businessName,
      welcomeMessage: text(args, "welcomeMessage", { max: 300 }) ?? (String(widget.welcome_message ?? "") || agent.greeting),
    });
    let drop = "";
    if (args.dashboardDrop === true) {
      await saveEmbed(request.workspaceId, { enabled: true, domains });
      const embed = await getEmbedForWorkspace(request.workspaceId);
      if (embed) drop = `<script src="${appUrl()}/api/embed/script?key=${embed.key}" async></script>`;
    }
    await addAuditEvent(request.workspaceId, ctx.email, "website.connected_by_assistant", { domains, dashboardDrop: Boolean(drop) });
    return {
      data: {
        chatSnippet: `<script async src="${appUrl()}/api/widget/${String(widget.public_token)}/script"></script>`,
        dashboardDropSnippet: drop || undefined,
        whereItGoes: INSTALL,
        note: "It only shows on the allowed domains. Once it's on the site, open the site to check the chat bubble appears.",
      },
      cards: [requestCard(request, `Website chat allowed on ${domains.join(", ")}`)],
    };
  },
};

/* ---- Asking the client, going live, inviting the owner ------------------ */

async function emailClient(to: string, subject: string, body: string) {
  if (!process.env.RESEND_API_KEY) throw new Error("Email isn't set up (RESEND_API_KEY is missing), so I can't send it. Here's the text to send yourself.");
  const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
    from: process.env.INVITE_FROM_EMAIL ?? process.env.INVOICE_FROM_EMAIL ?? "hello@auvryx.com",
    to,
    subject,
    text: body,
  });
  if (error) throw new Error(`The email didn't send: ${error.message}`);
}

const requestFromClient: AssistantTool = {
  name: "request_from_client",
  kind: "write",
  description:
    "Email the client a clear list of what's needed to connect their bot (e.g. their Meta WhatsApp Business Account ID, " +
    "the WhatsApp verification code, their website domain, the website snippet to install, a phone number preference, " +
    "logins they want to share). Write it in plain, friendly language. Show them the email and get their OK first.",
  parameters: {
    type: "object",
    properties: {
      requestId: { type: "string" },
      subject: { type: "string" },
      body: { type: "string", description: "The full email, signed from the Auvryx team" },
      to: { type: "string", description: "Defaults to the client contact on the request" },
    },
    required: ["requestId", "subject", "body"],
  },
  async describe(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const to = text(args, "to", { max: 200 }) ?? request.contactEmail;
    if (!to) throw new Error("There's no email for this client. Ask for one.");
    return `Email ${to} (${request.businessName}): "${text(args, "subject", { required: true, max: 200 })}"\n\n${text(args, "body", { required: true, max: 8000 })}`;
  },
  async run(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const to = (text(args, "to", { max: 200 }) ?? request.contactEmail)?.toLowerCase();
    if (!to || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) throw new Error("There's no valid email for this client.");
    await emailClient(to, text(args, "subject", { required: true, max: 200 })!, text(args, "body", { required: true, max: 8000 })!);
    await addAuditEvent(request.workspaceId, ctx.email, "client.emailed_by_assistant", { to, subject: text(args, "subject") });
    return { data: { sent: true, to }, cards: [requestCard(request, `Emailed ${to}`)] };
  },
};

/** Invite the owner, replacing any older invitation that's still waiting. */
async function inviteClientOwner(ctx: AssistantContext, request: BotRequest, email: string, name: string) {
  if (await findUserByEmail(email)) return { invited: false, note: `${email} already has an account; they can sign in now.` };
  const waiting = (await listTeamInvitations(request.workspaceId)) as Array<Record<string, unknown>>;
  for (const old of waiting.filter((i) => !i.accepted_at && String(i.email) === email)) {
    await revokeTeamInvitation(String(old.id), request.workspaceId);
  }
  const invite = await inviteOwner({ workspaceId: request.workspaceId, email, name, businessName: request.businessName, invitedBy: ctx.userId });
  await addAuditEvent(request.workspaceId, ctx.email, "owner.invited_by_assistant", { email, emailed: invite.emailed });
  return {
    invited: true,
    emailed: invite.emailed,
    link: invite.link,
    note: invite.emailed ? `Invitation emailed to ${email}.` : "Email isn't set up, so send them this link yourself.",
  };
}

const inviteOwnerTool: AssistantTool = {
  name: "invite_client_owner",
  kind: "write",
  description: "Email the client's owner their invitation to sign in to Auvryx (or send a fresh one). Normally done when the bot goes live.",
  parameters: {
    type: "object",
    properties: { requestId: { type: "string" }, email: { type: "string" }, name: { type: "string" } },
    required: ["requestId"],
  },
  async describe(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const email = text(args, "email", { max: 200 }) ?? request.contactEmail;
    if (!email) throw new Error("There's no owner email for this client.");
    return `Email ${email} an invitation to sign in to ${request.businessName}'s Auvryx account.`;
  },
  async run(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const email = (text(args, "email", { max: 200 }) ?? request.contactEmail ?? "").toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("That email doesn't look right.");
    const result = await inviteClientOwner(ctx, request, email, text(args, "name", { max: 120 }) ?? request.contactName ?? "");
    return { data: result, cards: [requestCard(request, result.invited ? "Owner invited" : "Owner already has an account")] };
  },
};

const goLive: AssistantTool = {
  name: "go_live",
  kind: "write",
  description:
    "Switch a client's bot on for their customers: marks it live and paid, and (unless told not to) emails the owner " +
    "their invitation. Check launch_checklist first and mention anything not connected yet; they can still go live " +
    "and connect the rest after.",
  parameters: {
    type: "object",
    properties: {
      requestId: { type: "string" },
      inviteOwner: { type: "boolean", description: "Email the owner their invitation (default true)" },
    },
    required: ["requestId"],
  },
  async describe(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const agent = await builtBot(request);
    const subscription = await getWorkspaceSubscription(request.workspaceId);
    if (subscription.status !== "active") throw new Error(`${request.businessName} hasn't paid (${subscription.status}). Mark them paid first if they have.`);
    const { nextSteps } = await checklist(request);
    const missing = nextSteps.filter((s) => !/^(Live|Owner invited)/.test(s));
    const invite = args.inviteOwner !== false && request.contactEmail ? `, and email ${request.contactEmail} their invitation` : "";
    return `Switch ${agent.name} on for ${request.businessName}'s customers${invite}.${missing.length ? ` Still not done: ${missing.join("; ")}.` : ""}`;
  },
  async run(ctx, args) {
    adminOnly(ctx);
    const request = await requestOf(args);
    const agent = await builtBot(request);
    const subscription = await getWorkspaceSubscription(request.workspaceId);
    if (subscription.status !== "active") throw new Error(`${request.businessName} hasn't paid yet.`);
    await upsertAgent({ ...agent, status: "active" }, request.workspaceId);
    await updateBotRequest({ id: request.id, status: "live", agentId: agent.id, adminNotes: "Switched live by the Auvryx operations AI." });
    await addAuditEvent(request.workspaceId, ctx.email, "bot.live_by_assistant", { agentId: agent.id });
    const invite = args.inviteOwner !== false && request.contactEmail
      ? await inviteClientOwner(ctx, request, request.contactEmail.toLowerCase(), request.contactName ?? "").catch((e: Error) => ({ invited: false, note: e.message }))
      : null;
    const { nextSteps } = await checklist(await requestOf(args));
    return {
      data: { live: true, bot: agent.name, invite, stillToConnect: nextSteps },
      cards: [requestCard(request, `${agent.name} is live`)],
    };
  },
};

export function launchToolsFor(ctx: AssistantContext): AssistantTool[] {
  if (ctx.mode !== "admin") return [];
  return [launchChecklist, testBot, editBot, connectPhone, buyPhone, whatsappSetup, connectWebsite, requestFromClient, inviteOwnerTool, goLive];
}
