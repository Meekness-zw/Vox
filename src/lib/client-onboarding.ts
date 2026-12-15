import { createHash, randomBytes } from "node:crypto";
import { getChosenAssistantName, swapName } from "@/lib/assistant/name";
import { Resend } from "resend";
import { sql } from "@/lib/db";
import { ingestSource } from "@/lib/rag";
import { plans } from "@/lib/pricing";
import { requestPythonBuild } from "@/lib/python-bot";
import {
  createTeamInvitation,
  findUserByEmail,
  getAdminBotRequest,
  getWorkspaceSubscription,
  setInvitationToken,
  updateAgentBilling,
  updateBotRequest,
  upsertAgent,
} from "@/lib/repository";
import type { Agent } from "@/lib/types";

/**
 * Setting up a new client: their workspace, an invitation for the owner,
 * and building their first bot from the bot request. Shared by the admin
 * pages and the operations AI, so both do exactly the same thing.
 */

const appUrl = () => (process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://vox-tawny.vercel.app").replace(/\/$/, "");

/** A new client workspace with no users yet; the owner joins by invitation. */
export async function createClientWorkspace(businessName: string): Promise<string> {
  if (!sql) throw new Error("The database is not connected.");
  const id = `ws_${crypto.randomUUID()}`;
  await sql`insert into workspaces (id, name) values (${id}, ${businessName.slice(0, 160)})`;
  return id;
}

/**
 * Invite someone to own a workspace. Returns the link; it is also emailed
 * when Resend is set up.
 */
export async function inviteOwner(input: {
  workspaceId: string; email: string; name: string; businessName: string; invitedBy: string;
}): Promise<{ link: string; emailed: boolean }> {
  const email = input.email.trim().toLowerCase();
  if (await findUserByEmail(email)) throw new Error(`${email} already has an Auvryx account.`);
  const token = randomBytes(32).toString("base64url");
  await createTeamInvitation({
    workspaceId: input.workspaceId,
    email,
    role: "Owner",
    tokenHash: createHash("sha256").update(token).digest("hex"),
    invitedBy: input.invitedBy,
  });
  const link = `${appUrl()}/invite/${token}`;
  let emailed = false;
  if (process.env.RESEND_API_KEY) {
    try {
      const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
        from: process.env.INVITE_FROM_EMAIL ?? process.env.INVOICE_FROM_EMAIL ?? "hello@auvryx.com",
        to: email,
        subject: `Your Auvryx account for ${input.businessName}`,
        text: [
          `Hi ${input.name || "there"},`,
          "",
          `Your Auvryx account for ${input.businessName} is ready. Set your password and sign in here:`,
          link,
          "",
          "The link works for 7 days.",
        ].join("\n"),
      });
      emailed = !error;
    } catch {
      emailed = false;
    }
  }
  return { link, emailed };
}

/**
 * They were invited but went to sign up instead. Email them a fresh link, so
 * they join the account that has their bot rather than starting an empty one.
 */
export async function resendInvitation(invite: { id: string; email: string; business: string }): Promise<boolean> {
  if (!process.env.RESEND_API_KEY) return false;
  const token = randomBytes(32).toString("base64url");
  try {
    const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: process.env.INVITE_FROM_EMAIL ?? process.env.INVOICE_FROM_EMAIL ?? "hello@auvryx.com",
      to: invite.email,
      subject: `Your Auvryx account for ${invite.business}`,
      text: [
        "Hi,", "", `Your Auvryx account for ${invite.business} is already set up and waiting for you. Choose your password and sign in here:`,
        `${appUrl()}/invite/${token}`, "", "If you didn't ask for this, you can ignore it.",
      ].join("\n"),
    });
    if (error) return false;
    // Only now does the new link replace the old one.
    await setInvitationToken(invite.id, createHash("sha256").update(token).digest("hex"));
    return true;
  } catch {
    return false;
  }
}

/**
 * Build the first version of a requested bot: name, personality, greeting,
 * instructions and starting knowledge. Leaves it in testing, not live.
 */
export async function buildBotForRequest(requestId: string): Promise<{ agent: Agent; businessName: string; workspaceId: string }> {
  const request = await getAdminBotRequest(requestId);
  if (!request) throw new Error("Bot request not found.");
  const subscription = await getWorkspaceSubscription(request.workspaceId);
  if (subscription.status !== "active") {
    throw new Error("This client has not paid for a custom bot yet. Activate the subscription before building.");
  }
  await updateBotRequest({ id: requestId, status: "building", adminNotes: "Auvryx is generating the first bot configuration." });
  try {
    const built = await requestPythonBuild({
      businessName: request.businessName,
      industry: request.industry,
      description: request.description,
      services: request.services,
      businessHours: request.businessHours,
      languages: request.languages,
      tone: request.tone,
      escalation: request.escalation,
    });
    // The client named their assistant: the bot answers to that name, everywhere.
    const chosen = await getChosenAssistantName(request.workspaceId);
    const rename = (value: string) => (chosen ? swapName(value, built.name, chosen) : value);
    const agentId = request.agentId ?? `ag_${crypto.randomUUID()}`;
    const agent: Agent = {
      id: agentId,
      name: chosen || built.name,
      type: request.channels.includes("Phone calls") ? "voice" : "chat",
      status: "draft",
      language: request.languages,
      voice: "Micheal — calm, professional",
      personality: rename(built.personality),
      systemPrompt: rename(built.systemPrompt),
      greeting: rename(built.greeting),
      businessHours: request.businessHours,
      escalation: request.escalation,
      createdAt: new Date().toISOString(),
    };
    await upsertAgent(agent, request.workspaceId);
    const selectedPlan = plans.find((plan) => plan.id === subscription.plan);
    await updateAgentBilling({
      agentId,
      billingStatus: "paid",
      priceCents: (selectedPlan?.price ?? 0) * 100,
      paidThrough: subscription.dueAt,
    });
    if (sql) {
      await ingestSource({ workspaceId: request.workspaceId, name: `${request.businessName} onboarding`, type: "Manual Q&A", content: built.knowledge });
    }
    await updateBotRequest({ id: requestId, status: "testing", agentId, adminNotes: "First build complete. Auvryx is testing and refining the bot." });
    return { agent, businessName: request.businessName, workspaceId: request.workspaceId };
  } catch (error) {
    const message = error instanceof Error ? error.message : "The bot build failed.";
    await updateBotRequest({ id: requestId, status: "changes_requested", adminNotes: `Build failed: ${message.slice(0, 500)}` });
    throw error;
  }
}

/** Open Monday to Friday by default; the owner adjusts it later or in orientation. */
export function defaultSchedule() {
  return ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"].map((day) => ({
    day,
    enabled: !["Saturday", "Sunday"].includes(day),
    opens: "08:00",
    closes: "17:00",
  }));
}
