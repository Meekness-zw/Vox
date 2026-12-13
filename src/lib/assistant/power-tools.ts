import { ingestSource } from "@/lib/rag";
import { systemsTools } from "./systems-tools";
import { cleanAssistantName, setAssistantName } from "./name";
import {
  addAuditEvent,
  createBotRequest,
  deleteKnowledgeSource,
  getAdminBotRequest,
  getCompanyProfile,
  getWorkspaceName,
  listKnowledgeSources,
  updateWorkspaceSubscription,
  upsertCompanyProfile,
} from "@/lib/repository";
import { buildBotForRequest, createClientWorkspace, defaultSchedule, inviteOwner } from "@/lib/client-onboarding";
import type { BotRequest, CompanyProfile } from "@/lib/types";
import { requestWebSearch } from "@/lib/python-bot";
import { jobsFor, recentJobs, startJob } from "./jobs";
import { addWorkNote } from "./style";
import { EXPORT_KINDS, exportKindsFor } from "./export";
import { oneOf, scope, text } from "./tools";
import type { AssistantContext, AssistantTool } from "./types";

/**
 * The AI's hands beyond looking things up: setting up clients, building
 * bots in the background, managing knowledge, exporting records, and
 * remembering how the person works. Anything that changes data still needs
 * their OK first (kind "write").
 */

const PAID_PLANS = ["starter", "growth", "pro", "enterprise"] as const;
const CHANNELS = ["WhatsApp", "Website chat", "Phone calls", "SMS"] as const;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const isManager = (ctx: AssistantContext) => ctx.mode === "admin" || ["Owner", "Admin"].includes(ctx.role);
function requireManager(ctx: AssistantContext) {
  if (!isManager(ctx)) throw new Error("Only the owner or an admin can do that.");
}

function websiteUrl(args: Record<string, unknown>) {
  const raw = text(args, "website", { max: 300 });
  if (!raw) return undefined;
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.toString() : undefined;
  } catch {
    throw new Error("That website address doesn't look right.");
  }
}

function channelsOf(args: Record<string, unknown>) {
  const raw = Array.isArray(args.channels) ? args.channels.map(String) : [];
  const valid = raw.filter((c): c is (typeof CHANNELS)[number] => (CHANNELS as readonly string[]).includes(c));
  return valid.length ? valid : ["WhatsApp", "Website chat"];
}

/** Read the client's website into their knowledge base, if they have one. */
async function learnWebsite(workspaceId: string, businessName: string, website?: string) {
  if (!website) return "";
  try {
    await ingestSource({ workspaceId, name: `${businessName} website`, type: "URL", content: website });
    return " I also read their website into the knowledge base.";
  } catch {
    return " I couldn't read their website, so that still needs adding.";
  }
}

const onboardClient: AssistantTool = {
  name: "onboard_client",
  kind: "write",
  description:
    "Set up a brand-new client end to end: their workspace, plan, company profile, a bot request, and an invitation " +
    "for the owner to sign in. If they've paid, their first bot is built in the background and you'll be told when it's " +
    "done. Collect what you need conversationally first: business name, owner name and email, plan, whether they've paid, " +
    "what the business does and its services. Website, hours, languages, tone and channels are optional.",
  parameters: {
    type: "object",
    properties: {
      businessName: { type: "string" },
      assistantName: { type: "string", description: "What the client wants to call their AI (their bot answers to it), if they said" },
      ownerName: { type: "string" },
      ownerEmail: { type: "string" },
      plan: { type: "string", enum: [...PAID_PLANS] },
      paid: { type: "boolean", description: "True if they've paid, so the bot can be built now" },
      industry: { type: "string" },
      description: { type: "string", description: "What the business does, in a few sentences" },
      services: { type: "string", description: "Services or products, with prices if known" },
      website: { type: "string" },
      businessHours: { type: "string" },
      languages: { type: "string" },
      tone: { type: "string", description: "How the bot should sound" },
      escalation: { type: "string", description: "When the bot should hand over to a person" },
      channels: { type: "array", items: { type: "string", enum: [...CHANNELS] } },
      whatsappNumber: { type: "string", description: "The number their customers WhatsApp, with country code" },
      inviteNow: { type: "boolean", description: "Email the owner their invitation now. Default false: they're invited when the bot goes live." },
    },
    required: ["businessName", "ownerName", "ownerEmail", "plan", "paid", "services"],
  },
  async describe(ctx, args) {
    if (ctx.mode !== "admin") throw new Error("Only the Auvryx admin can set up clients.");
    const business = text(args, "businessName", { required: true, max: 160 })!;
    const email = text(args, "ownerEmail", { required: true, max: 200 })!;
    if (!EMAIL.test(email)) throw new Error("That owner email doesn't look right.");
    const plan = oneOf(args, "plan", PAID_PLANS, true)!;
    websiteUrl(args);
    const paid = args.paid === true;
    const invite = args.inviteNow === true ? `invite ${text(args, "ownerName", { required: true, max: 120 })} at ${email} as the owner now` : `record ${email} as the owner (invited when the bot goes live)`;
    return `Set up ${business} on the ${plan} plan${paid ? " as paid" : " (awaiting payment)"}, ${invite}, ` +
      `and ${paid ? "start building their first bot in the background" : "hold the bot build until they pay"}.`;
  },
  async run(ctx, args) {
    if (ctx.mode !== "admin") throw new Error("Only the Auvryx admin can set up clients.");
    const businessName = text(args, "businessName", { required: true, max: 160 })!;
    const ownerName = text(args, "ownerName", { required: true, max: 120 })!;
    const ownerEmail = text(args, "ownerEmail", { required: true, max: 200 })!.toLowerCase();
    if (!EMAIL.test(ownerEmail)) throw new Error("That owner email doesn't look right.");
    const plan = oneOf(args, "plan", PAID_PLANS, true)!;
    const paid = args.paid === true;
    const website = websiteUrl(args);
    const now = new Date().toISOString();
    const field = (key: string, fallback: string, max = 4000) => text(args, key, { max }) || fallback;

    const whatsappRaw = text(args, "whatsappNumber", { max: 30 })?.replace(/[^\d+]/g, "");
    if (whatsappRaw && !/^\+\d{8,15}$/.test(whatsappRaw)) throw new Error("Give the WhatsApp number with its country code, like +263771234567.");
    const whatsapp = whatsappRaw || undefined;
    const assistantName = cleanAssistantName(text(args, "assistantName", { max: 40 }));
    const workspaceId = await createClientWorkspace(businessName);
    if (assistantName) await setAssistantName(workspaceId, assistantName);
    await updateWorkspaceSubscription({ workspaceId, plan, status: paid ? "active" : "free" });
    const profile: CompanyProfile = {
      workspaceId,
      businessName,
      industry: field("industry", ""),
      description: [field("description", ""), website ? `Website: ${website}` : ""].filter(Boolean).join("\n"),
      services: field("services", ""),
      businessHours: field("businessHours", "Mon–Fri 8am–5pm"),
      languages: field("languages", "English"),
      tone: field("tone", "Warm, personable, professional, and naturally expressive"),
      escalation: field("escalation", "Collect contact details for a human follow-up."),
      timezone: "Africa/Harare",
      businessSchedule: defaultSchedule(),
      whatsappPhone: whatsapp,
      updatedAt: now,
    };
    await upsertCompanyProfile(profile);
    const request: BotRequest = {
      id: `br_${crypto.randomUUID()}`,
      workspaceId,
      businessName,
      industry: profile.industry,
      description: profile.description,
      services: profile.services,
      businessHours: profile.businessHours,
      languages: profile.languages,
      tone: profile.tone,
      escalation: profile.escalation,
      timezone: profile.timezone,
      businessSchedule: profile.businessSchedule,
      channels: channelsOf(args),
      whatsappPhone: profile.whatsappPhone,
      contactName: ownerName,
      contactEmail: ownerEmail,
      status: paid ? "submitted" : "payment_required",
      adminNotes: "Set up by the Auvryx operations AI.",
      createdAt: now,
      updatedAt: now,
    };
    await createBotRequest(request);
    const invite = args.inviteNow === true
      ? await inviteOwner({ workspaceId, email: ownerEmail, name: ownerName, businessName, invitedBy: ctx.userId })
      : null;
    await addAuditEvent(workspaceId, ctx.email, "client.onboarded_by_assistant", { plan, paid, ownerEmail });

    let jobId: string | undefined;
    if (paid) {
      jobId = await startJob(ctx, "build_bot", `Build ${businessName}'s bot`, async () => {
        const built = await buildBotForRequest(request.id);
        const site = await learnWebsite(workspaceId, businessName, website);
        return {
          result: `${businessName}'s bot, ${built.agent.name}, is built and in testing.${site} Next: test it, connect its channels, then go live (launch_checklist has the steps; requestId ${request.id}).`,
          href: `/dashboard/admin/requests/${request.id}`,
        };
      });
    } else if (website) {
      await startJob(ctx, "read_website", `Read ${businessName}'s website`, async () => ({
        result: (await learnWebsite(workspaceId, businessName, website)).trim() || "Done.",
        href: `/dashboard/admin/requests/${request.id}`,
      }));
    }
    return {
      data: {
        workspaceId,
        requestId: request.id,
        ownerInvite: invite ? { link: invite.link, emailed: invite.emailed } : "not sent yet: it goes out with go_live",
        botBuild: paid ? "started in the background; you'll be told when it's done" : "waiting for payment",
        jobId,
      },
      cards: [
        { title: businessName, subtitle: `${plan} · ${paid ? "paid" : "awaiting payment"}${invite ? " · owner invited" : ""}`, href: `/dashboard/admin/requests/${request.id}` },
      ],
    };
  },
};

const buildBot: AssistantTool = {
  name: "build_bot",
  kind: "write",
  description: "Build (or rebuild) a client's bot from their bot request, in the background. You'll be told when it's done. Get requestId from bot_requests.",
  parameters: { type: "object", properties: { requestId: { type: "string" } }, required: ["requestId"] },
  async describe(ctx, args) {
    if (ctx.mode !== "admin") throw new Error("Only the Auvryx admin can build bots.");
    const request = await getAdminBotRequest(text(args, "requestId", { required: true, max: 100 })!);
    if (!request) throw new Error("Bot request not found.");
    return `${request.agentId ? "Rebuild" : "Build"} ${request.businessName}'s bot in the background.`;
  },
  async run(ctx, args) {
    if (ctx.mode !== "admin") throw new Error("Only the Auvryx admin can build bots.");
    const request = await getAdminBotRequest(text(args, "requestId", { required: true, max: 100 })!);
    if (!request) throw new Error("Bot request not found.");
    const jobId = await startJob(ctx, "build_bot", `Build ${request.businessName}'s bot`, async () => {
      const built = await buildBotForRequest(request.id);
      return { result: `${request.businessName}'s bot, ${built.agent.name}, is built and in testing. Next: test it, connect its channels, then go live (launch_checklist has the steps; requestId ${request.id}).`, href: `/dashboard/admin/requests/${request.id}` };
    });
    return { data: { started: true, jobId, note: "Running in the background." }, cards: [{ title: request.businessName, subtitle: "Bot build started", href: `/dashboard/admin/requests/${request.id}` }] };
  },
};

const PROFILE_FIELDS = ["businessName", "industry", "description", "services", "businessHours", "languages", "tone", "escalation"] as const;

const updateProfile: AssistantTool = {
  name: "update_company_profile",
  kind: "write",
  description: "Change the business profile the bots work from: name, industry, description, services and prices, hours, languages, tone, handover rules. Only pass what changes.",
  parameters: {
    type: "object",
    properties: Object.fromEntries(PROFILE_FIELDS.map((key) => [key, { type: "string" }])),
  },
  async describe(ctx, args) {
    requireManager(ctx);
    const workspaceId = await scope(ctx, args);
    const changed = PROFILE_FIELDS.filter((key) => text(args, key, { max: 4000 }));
    if (!changed.length) throw new Error("Nothing to change.");
    return `Update ${await getWorkspaceName(workspaceId)}'s business profile: ${changed.map((k) => `${k} → "${String(args[k]).slice(0, 80)}"`).join("; ")}.`;
  },
  async run(ctx, args) {
    requireManager(ctx);
    const workspaceId = await scope(ctx, args);
    const current = await getCompanyProfile(workspaceId);
    const next: CompanyProfile = {
      workspaceId,
      businessName: "", industry: "", description: "", services: "", businessHours: "", languages: "English", tone: "", escalation: "",
      ...current,
      updatedAt: new Date().toISOString(),
    };
    for (const key of PROFILE_FIELDS) {
      const value = text(args, key, { max: 4000 });
      if (value) next[key] = value;
    }
    await upsertCompanyProfile(next);
    await addAuditEvent(workspaceId, ctx.email, "profile.updated_by_assistant", { fields: PROFILE_FIELDS.filter((k) => args[k]) });
    return { data: { updated: true }, cards: [{ title: "Business profile updated", href: ctx.mode === "admin" ? "/dashboard/admin/clients" : "/dashboard/settings" }] };
  },
};

const knowledge: AssistantTool = {
  name: "knowledge_base",
  kind: "read",
  description: "The documents, websites and notes the bots answer customers from. Returns sourceId for deleting.",
  parameters: { type: "object", properties: {} },
  async run(ctx, args) {
    const workspaceId = await scope(ctx, args);
    const rows = await listKnowledgeSources(workspaceId);
    return {
      data: rows.map((s) => ({ sourceId: s.id, name: s.name, type: s.type, status: s.status, chunks: s.chunks, updatedAt: s.updatedAt })),
      cards: rows.slice(0, 6).map((s) => ({ title: s.name, subtitle: `${s.type} · ${s.status}`, href: ctx.mode === "admin" ? "/dashboard/admin/clients" : "/dashboard/knowledge" })),
    };
  },
};

const addKnowledge: AssistantTool = {
  name: "add_knowledge",
  kind: "write",
  description: "Teach the bots something: add a note or Q&A, or read a web page into the knowledge base.",
  parameters: {
    type: "object",
    properties: {
      title: { type: "string" },
      content: { type: "string", description: "The text to add" },
      url: { type: "string", description: "A web page to read instead of text" },
    },
    required: ["title"],
  },
  async describe(ctx, args) {
    requireManager(ctx);
    const workspaceId = await scope(ctx, args);
    const title = text(args, "title", { required: true, max: 160 })!;
    const url = text(args, "url", { max: 500 });
    if (!url && !text(args, "content", { max: 20000 })) throw new Error("Give me the text or a web page to add.");
    return `Add "${title}" to ${await getWorkspaceName(workspaceId)}'s knowledge base${url ? ` from ${url}` : ""}.`;
  },
  async run(ctx, args) {
    requireManager(ctx);
    const workspaceId = await scope(ctx, args);
    const title = text(args, "title", { required: true, max: 160 })!;
    const url = text(args, "url", { max: 500 });
    const result = await ingestSource({
      workspaceId, name: title, type: url ? "URL" : "Manual Q&A",
      content: url ?? text(args, "content", { required: true, max: 20000 })!,
    });
    await addAuditEvent(workspaceId, ctx.email, "knowledge.added_by_assistant", { title });
    return { data: { sourceId: result.sourceId, chunks: result.chunks }, cards: [{ title, subtitle: "Added to the knowledge base", href: ctx.mode === "admin" ? "/dashboard/admin/clients" : "/dashboard/knowledge" }] };
  },
};

const deleteKnowledge: AssistantTool = {
  name: "delete_knowledge",
  kind: "write",
  destructive: true,
  description: "Delete a document, website or note from the knowledge base. Get sourceId from knowledge_base.",
  parameters: { type: "object", properties: { sourceId: { type: "string" } }, required: ["sourceId"] },
  async describe(ctx, args) {
    requireManager(ctx);
    const workspaceId = await scope(ctx, args);
    const id = text(args, "sourceId", { required: true, max: 100 });
    const source = (await listKnowledgeSources(workspaceId)).find((s) => s.id === id);
    if (!source) throw new Error("That knowledge source doesn't exist.");
    return `Permanently delete "${source.name}" (${source.type}, added ${source.updatedAt.slice(0, 10)}) from ${await getWorkspaceName(workspaceId)}'s knowledge base. The bots stop using it and it can't be undone.`;
  },
  async run(ctx, args) {
    requireManager(ctx);
    const workspaceId = await scope(ctx, args);
    const id = text(args, "sourceId", { required: true, max: 100 })!;
    if (!(await deleteKnowledgeSource(id, workspaceId))) throw new Error("That knowledge source doesn't exist.");
    await addAuditEvent(workspaceId, ctx.email, "knowledge.deleted_by_assistant", { sourceId: id });
    return { data: { deleted: true } };
  },
};

function exportTool(ctx: AssistantContext): AssistantTool {
  const kinds = exportKindsFor(ctx.mode);
  return {
    name: "export_records",
    kind: "read",
    description: `Download records as a spreadsheet (CSV): ${kinds.join(", ")}. The download starts on their screen.`,
    parameters: { type: "object", properties: { kind: { type: "string", enum: kinds } }, required: ["kind"] },
    async run(ctx, args) {
      const kind = oneOf(args, "kind", EXPORT_KINDS, true)!;
      if (!kinds.includes(kind)) throw new Error("That export isn't available here.");
      const platformWide = kind === "clients" || kind === "bots";
      const workspaceId = platformWide ? ctx.workspaceId : await scope(ctx, args);
      const href = `/api/assistant/export?kind=${kind}${ctx.mode === "admin" && !platformWide ? `&workspaceId=${encodeURIComponent(workspaceId)}` : ""}`;
      return { data: { downloading: kind }, ui: { kind: "download", href, label: `Download ${kind}` } };
    },
  };
}

const remember: AssistantTool = {
  name: "remember",
  kind: "read",
  description:
    "Keep a lasting note about how this person works: a decision, a rule of thumb, how they handle a type of client or " +
    "situation, a preference, a goal. Use it whenever they tell you something you should still know next week. Saves straight away.",
  parameters: { type: "object", properties: { note: { type: "string" } }, required: ["note"] },
  async run(ctx, args) {
    await addWorkNote(ctx, text(args, "note", { required: true, max: 300 })!);
    return { data: { remembered: true } };
  },
};

const webSearch: AssistantTool = {
  name: "web_search",
  kind: "read",
  description:
    "Search the web for anything current: news, markets and prices, what's happening in an industry, competitors, " +
    "regulations, a company or person in the news. Write a specific query.",
  parameters: {
    type: "object",
    properties: {
      query: { type: "string" },
      why: { type: "string", description: "What they're trying to decide or understand, so the answer is relevant" },
    },
    required: ["query"],
  },
  async run(_ctx, args) {
    const query = text(args, "query", { required: true, max: 500 })!;
    const result = await requestWebSearch(query, text(args, "why", { max: 500 }) ?? "");
    return {
      data: { answer: result.answer, sources: result.sources.map((s) => s.title) },
      cards: result.sources.slice(0, 4).map((s) => ({ title: s.title, subtitle: new URL(s.url).hostname, href: s.url })),
    };
  },
};

const backgroundWork: AssistantTool = {
  name: "background_work",
  kind: "read",
  description: "What you're doing in the background for them (bot builds, setups) and how each went.",
  parameters: { type: "object", properties: {} },
  async run(ctx) {
    const jobs = await recentJobs(ctx);
    return { data: jobs.map((j) => ({ title: j.title, status: j.status, result: j.result, started: j.createdAt, finished: j.finishedAt })) };
  },
};

/** The admin names which client a business tool works on. */
function forClient(tool: AssistantTool, required = true): AssistantTool {
  return {
    ...tool,
    description: `${tool.description} (Pass the client's workspaceId from find_clients.)`,
    parameters: {
      ...tool.parameters,
      properties: { workspaceId: { type: "string" }, ...tool.parameters.properties },
      required: [...(required ? ["workspaceId"] : []), ...(tool.parameters.required ?? [])],
    },
  };
}

export function powerToolsFor(ctx: AssistantContext): AssistantTool[] {
  const business = [updateProfile, knowledge, addKnowledge, deleteKnowledge, ...systemsTools];
  const personal = ctx.supporting ? [webSearch, backgroundWork] : [webSearch, remember, backgroundWork];
  return ctx.mode === "admin"
    ? [onboardClient, buildBot, ...business.map((t) => forClient(t)), forClient(exportTool(ctx), false), ...personal]
    : [...business, exportTool(ctx), ...personal];
}

/** For the system prompt: what's running and what just finished. */
export async function backgroundSummary(ctx: AssistantContext) {
  const { running, finished } = await jobsFor(ctx);
  const lines = [
    ...running.map((j) => `Running: ${j.title}`),
    ...finished.map((j) => `${j.status === "done" ? "Finished" : "Failed"}: ${j.title}. ${j.result}`),
  ];
  return lines.length ? lines.join("\n") : "";
}
