"use server";

import { createHash, randomBytes } from "node:crypto";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { requireSession } from "@/lib/auth/session-cookies";
import { isVoxAdmin } from "@/lib/admin";
import {
  addAuditEvent,
  createTeamInvitation,
  listAgents,
  upsertAgent,
  findUserByEmail,
  revokeTeamInvitation,
  getWorkspaceWhatsAppSenderSid,
  recordWhatsAppProfileSync,
  saveCrmConnection,
  updateWidgetConfig,
  updateWorkspaceUser,
  upsertWhatsAppProfile,
} from "@/lib/repository";
import { encryptSecret } from "@/lib/token-crypto";
import { assertPublicUrl } from "@/lib/public-url";
import { safeImageUrl } from "@/lib/media-url";
import { updateWhatsAppSenderProfile } from "@/lib/twilio-admin";
import { removeConnectedSystem, saveConnectedSystem } from "@/lib/connected-systems";
import { cleanAssistantName, getChosenAssistantName, setAssistantName, swapName } from "@/lib/assistant/name";

async function requireManager() {
  const session = await requireSession();
  if (session.actingAsWorkspace && isVoxAdmin(session.email)) return session;
  const user = await findUserByEmail(session.email);
  if (!user || !["Owner", "Admin"].includes(user.role)) throw new Error("Owner or Admin access required");
  return session;
}

export async function createInvitation(formData: FormData) {
  const session = await requireManager();
  const email = String(formData.get("email") ?? "").trim().toLowerCase();
  const role = String(formData.get("role") ?? "Agent");
  if (!email || !["Admin", "Agent", "Bookkeeper"].includes(role)) throw new Error("Invalid invitation");
  const token = randomBytes(32).toString("base64url");
  const tokenHash = createHash("sha256").update(token).digest("hex");
  await createTeamInvitation({
    workspaceId: session.workspaceId,
    email,
    role,
    tokenHash,
    invitedBy: session.userId,
  });
  await addAuditEvent(session.workspaceId, session.email, "team.invited", { email, role });
  redirect(`/dashboard/settings?invite=${encodeURIComponent(token)}`);
}

export async function connectCrm(formData: FormData) {
  const session = await requireManager();
  const name = String(formData.get("name") ?? "CRM webhook").trim();
  const webhookUrl = String(formData.get("webhookUrl") ?? "").trim();
  const secret = String(formData.get("secret") ?? "").trim();
  await assertPublicUrl(webhookUrl, true);
  await saveCrmConnection({
    workspaceId: session.workspaceId,
    name,
    webhookUrl,
    secretEncrypted: secret ? encryptSecret(secret) : undefined,
  });
  await addAuditEvent(session.workspaceId, session.email, "crm.connected", { name });
  revalidatePath("/dashboard/settings");
}

export async function saveWidgetSettings(formData: FormData) {
  const session = await requireManager();
  const allowedDomains = [...new Set(String(formData.get("allowedDomains") ?? "")
    .split(/[\n,]/)
    .map((value) => {
      const raw = value.trim().toLowerCase();
      if (!raw) return "";
      try { return new URL(/^https?:\/\//.test(raw) ? raw : `https://${raw}`).hostname; }
      catch { return ""; }
    })
    .filter((domain) => domain === "localhost" || /^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain))
  )].slice(0, 50);
  await updateWidgetConfig({
    workspaceId: session.workspaceId,
    allowedDomains,
    title: String(formData.get("title") ?? "Chat with us").trim(),
    welcomeMessage: String(formData.get("welcomeMessage") ?? "Hi! How can I help?").trim(),
  });
  await addAuditEvent(session.workspaceId, session.email, "widget.updated", { allowedDomains });
  revalidatePath("/dashboard/settings");
}

export async function revokeInvitation(formData: FormData) {
  const session = await requireManager();
  const id = String(formData.get("id") ?? "");
  await revokeTeamInvitation(id, session.workspaceId);
  await addAuditEvent(session.workspaceId, session.email, "team.invitation_revoked", { id });
  revalidatePath("/dashboard/settings");
}

export async function manageTeamMember(formData: FormData) {
  const session = await requireManager();
  const userId = String(formData.get("userId") ?? "");
  const intent = String(formData.get("intent") ?? "role");
  if (userId === session.userId) throw new Error("You cannot deactivate your own account.");
  if (intent === "deactivate") {
    await updateWorkspaceUser({ workspaceId: session.workspaceId, userId, status: "suspended" });
    await addAuditEvent(session.workspaceId, session.email, "team.member_deactivated", { userId });
  } else {
    const role = String(formData.get("role") ?? "Agent");
    if (!["Admin", "Agent", "Bookkeeper"].includes(role)) throw new Error("Invalid role");
    await updateWorkspaceUser({ workspaceId: session.workspaceId, userId, role });
    await addAuditEvent(session.workspaceId, session.email, "team.role_updated", { userId, role });
  }
  revalidatePath("/dashboard/settings");
}

/**
 * Saves the workspace's WhatsApp business identity and, when the workspace
 * already owns an approved sender, pushes it to Twilio. The save always
 * succeeds: a workspace still on the shared sandbox has nothing to sync to, so
 * the details are stored and applied later when its own sender goes live.
 */
export async function saveWhatsAppProfile(formData: FormData) {
  const session = await requireManager();

  const displayName = String(formData.get("displayName") ?? "").trim().slice(0, 120);
  const logoUrlRaw = String(formData.get("logoUrl") ?? "").trim();
  const websiteRaw = String(formData.get("website") ?? "").trim();
  const logoUrl = logoUrlRaw ? safeImageUrl(logoUrlRaw) : "";
  if (logoUrlRaw && !logoUrl) {
    throw new Error("The logo must be a public https image URL.");
  }
  if (websiteRaw && !/^https:\/\/[^\s]+\.[^\s]+$/i.test(websiteRaw)) {
    throw new Error("The website must be a public https URL.");
  }

  const saved = await upsertWhatsAppProfile(session.workspaceId, {
    displayName,
    logoUrl: logoUrl || "",
    about: String(formData.get("about") ?? "").trim().slice(0, 139),
    description: String(formData.get("description") ?? "").trim().slice(0, 512),
    website: websiteRaw.slice(0, 256),
    vertical: String(formData.get("vertical") ?? "").trim().slice(0, 60),
  });
  await addAuditEvent(session.workspaceId, session.email, "whatsapp_profile.updated", {
    displayName,
  });

  const senderSid = await getWorkspaceWhatsAppSenderSid(session.workspaceId);
  if (!senderSid) {
    await recordWhatsAppProfileSync(session.workspaceId, { status: "no_sender" });
    revalidatePath("/dashboard/settings");
    return;
  }

  try {
    await updateWhatsAppSenderProfile(senderSid, {
      displayName: saved?.displayName,
      logoUrl: saved?.logoUrl,
      about: saved?.about,
      description: saved?.description,
      website: saved?.website,
      vertical: saved?.vertical,
    });
    await recordWhatsAppProfileSync(session.workspaceId, { status: "synced", senderSid });
  } catch (error) {
    await recordWhatsAppProfileSync(session.workspaceId, {
      status: "failed",
      senderSid,
      error: error instanceof Error ? error.message : "WhatsApp rejected the profile update.",
    });
  }
  revalidatePath("/dashboard/settings");
}

/**
 * Name the business's AI. The bot is renamed too (greeting and instructions
 * included), so customers and the team meet the same assistant by name.
 */
export async function saveAssistantName(formData: FormData) {
  const session = await requireManager();
  const name = cleanAssistantName(formData.get("assistantName"));
  const agents = await listAgents(session.workspaceId);
  const previous = (await getChosenAssistantName(session.workspaceId)) ?? (agents.length === 1 ? agents[0].name : "");
  await setAssistantName(session.workspaceId, name);
  if (name && previous) {
    for (const agent of agents.filter((a) => a.name === previous || agents.length === 1)) {
      const from = agent.name;
      await upsertAgent({
        ...agent,
        name,
        personality: swapName(agent.personality, from, name),
        systemPrompt: swapName(agent.systemPrompt, from, name),
        greeting: swapName(agent.greeting, from, name),
      }, session.workspaceId);
    }
  }
  await addAuditEvent(session.workspaceId, session.email, "assistant.renamed", { name: name ?? "(default)" }).catch(() => undefined);
  revalidatePath("/dashboard", "layout");
}

/** Connect one of the business's other systems (its API) for their AI. */
export async function addConnectedSystem(formData: FormData) {
  const session = await requireManager();
  const str = (key: string) => String(formData.get(key) ?? "");
  await saveConnectedSystem(session.workspaceId, {
    name: str("name"),
    baseUrl: str("baseUrl"),
    about: str("about"),
    authHeader: str("authHeader"),
    secret: str("secret"),
    allowChanges: formData.get("allowChanges") === "on",
  });
  await addAuditEvent(session.workspaceId, session.email, "connected_system.added", { name: str("name").slice(0, 80) }).catch(() => undefined);
  revalidatePath("/dashboard/settings");
}

export async function deleteConnectedSystem(formData: FormData) {
  const session = await requireManager();
  await removeConnectedSystem(session.workspaceId, String(formData.get("id") ?? ""));
  await addAuditEvent(session.workspaceId, session.email, "connected_system.removed", {}).catch(() => undefined);
  revalidatePath("/dashboard/settings");
}
