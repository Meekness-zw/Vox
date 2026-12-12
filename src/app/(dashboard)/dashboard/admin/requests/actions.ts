"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { isVoxAdmin } from "@/lib/admin";
import { requireSession } from "@/lib/auth/session-cookies";
import { isDbEnabled } from "@/lib/db";
import { addAuditEvent, getAdminBotRequest, getAgentById, updateBotRequest, updateManagedBusinessSchedule, upsertAgent } from "@/lib/repository";
import { buyVoiceNumber, connectVoiceNumber, refreshWhatsApp, startWhatsApp, verifyWhatsApp } from "@/lib/client-channels";
import { buildBotForRequest } from "@/lib/client-onboarding";
import type { BotRequestStatus } from "@/lib/types";
import { isValidBusinessSchedule, isValidTimezone } from "@/lib/business-schedule";

async function adminSession() {
  const session = await requireSession();
  if (!isVoxAdmin(session.email)) throw new Error("Vox administrator access required.");
  if (!isDbEnabled) throw new Error("The admin dashboard requires DATABASE_URL.");
  return session;
}

export async function buildRequestedBot(formData: FormData) {
  await adminSession();
  const id = String(formData.get("id") ?? "");
  await buildBotForRequest(id);
  redirect(`/dashboard/admin/requests/${id}`);
}

export async function updateRequestWorkflow(formData: FormData) {
  await adminSession();
  const id = String(formData.get("id") ?? "");
  const status = String(formData.get("status") ?? "under_review") as BotRequestStatus;
  const adminNotes = String(formData.get("adminNotes") ?? "").trim();
  const request = await getAdminBotRequest(id);
  if (!request) throw new Error("Bot request not found.");
  if (!("payment_required submitted under_review building testing changes_requested approved live".split(" ") as string[]).includes(status)) {
    throw new Error("Invalid workflow status.");
  }
  if (status === "live") {
    if (!request.agentId) throw new Error("Build the bot before publishing it.");
    const agent = await getAgentById(request.agentId, request.workspaceId);
    if (!agent) throw new Error("Generated agent not found.");
    await upsertAgent({ ...agent, status: "active" }, request.workspaceId);
  }
  await updateBotRequest({ id, status, agentId: request.agentId, adminNotes });
  revalidatePath(`/dashboard/admin/requests/${id}`);
  revalidatePath("/dashboard/admin/requests");
}

export async function provisionClientNumbers(formData: FormData) {
  const session = await adminSession();
  const id = String(formData.get("id") ?? "");
  await connectVoiceNumber(id, String(formData.get("routingPhone") ?? ""), session.email);
  revalidatePath(`/dashboard/admin/requests/${id}`);
}

export async function purchaseClientVoiceNumber(formData: FormData) {
  const session = await adminSession();
  const id = String(formData.get("id") ?? "");
  await buyVoiceNumber(id, String(formData.get("country") ?? "US"), String(formData.get("areaCode") ?? ""), session.email);
  revalidatePath(`/dashboard/admin/requests/${id}`);
}

export async function startClientWhatsAppOnboarding(formData: FormData) {
  const session = await adminSession();
  const id = String(formData.get("id") ?? "");
  const method = String(formData.get("verificationMethod") ?? "sms") as "sms" | "voice";
  await startWhatsApp(id, String(formData.get("wabaId") ?? "").trim(), method, session.email);
  revalidatePath(`/dashboard/admin/requests/${id}`);
}

export async function verifyClientWhatsAppSender(formData: FormData) {
  const session = await adminSession();
  const id = String(formData.get("id") ?? "");
  await verifyWhatsApp(id, String(formData.get("verificationCode") ?? ""), session.email);
  revalidatePath(`/dashboard/admin/requests/${id}`);
}

export async function refreshClientWhatsAppSender(formData: FormData) {
  const session = await adminSession();
  const id = String(formData.get("id") ?? "");
  await refreshWhatsApp(id, String(formData.get("senderSid") ?? ""), session.email);
  revalidatePath(`/dashboard/admin/requests/${id}`);
}

export async function updateClientBusinessSchedule(formData: FormData) {
  const session = await adminSession();
  const id = String(formData.get("id") ?? "");
  const businessHours = String(formData.get("businessHours") ?? "").trim();
  const timezone = String(formData.get("timezone") ?? "Africa/Harare").trim();
  let businessSchedule: Array<{ day: string; enabled: boolean; opens: string; closes: string }> = [];
  try { businessSchedule = JSON.parse(String(formData.get("businessSchedule") ?? "[]")); } catch {}
  const request = await getAdminBotRequest(id);
  if (!request) throw new Error("Bot request not found.");
  if (!isValidTimezone(timezone)) {
    throw new Error("Select a valid business timezone.");
  }
  if (!businessHours || !isValidBusinessSchedule(businessSchedule)) {
    throw new Error("Check the selected business days and times.");
  }
  await updateManagedBusinessSchedule({
    requestId: id,
    workspaceId: request.workspaceId,
    businessHours,
    timezone,
    businessSchedule,
  });
  await addAuditEvent(request.workspaceId, session.email, "calendar.business_schedule_updated", { timezone, businessSchedule });
  revalidatePath(`/dashboard/admin/requests/${id}`);
}
