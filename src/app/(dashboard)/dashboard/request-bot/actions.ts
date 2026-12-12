"use server";

import { redirect } from "next/navigation";
import { requireWorkspaceManager } from "@/lib/auth/session-cookies";
import { cleanAssistantName, setAssistantName } from "@/lib/assistant/name";
import { createBotRequestWithCompanyProfile, getWorkspaceSubscription } from "@/lib/repository";
import type { BotRequest } from "@/lib/types";
import { isValidBusinessSchedule, isValidTimezone } from "@/lib/business-schedule";
import {
  composeBotBrief,
  MAX_DESCRIPTION,
  MAX_SERVICES,
  REQUIRED_BRIEF_ANSWERS,
} from "@/lib/bot-brief";

export type RequestState = { error?: string };

export async function submitBotRequest(
  _state: RequestState,
  formData: FormData
): Promise<RequestState> {
  const session = await requireWorkspaceManager();
  const value = (name: string) => String(formData.get(name) ?? "").trim();

  // The brief is captured as narrow, specific questions rather than one free
  // text box, then composed into the labelled sections the bot builder reads.
  const required: Array<[string, string]> = [
    ["businessName", "the business name"],
    ["industry", "the industry"],
    ...REQUIRED_BRIEF_ANSWERS,
    ["escalation", "when the bot should hand over to a person"],
  ];
  const missing = required.filter(([name]) => !value(name));
  if (missing.length) {
    return { error: `Please answer: ${missing.map(([, label]) => label).join(", ")}.` };
  }
  if (!value("businessHours")) {
    return { error: "Please set your opening hours." };
  }

  const { description, services } = composeBotBrief({
    oneLiner: value("oneLiner"),
    customers: value("customers"),
    location: value("location"),
    differentiator: value("differentiator"),
    faqs: value("faqs"),
    policies: value("policies"),
    neverSay: value("neverSay"),
    services: value("services"),
    payments: value("payments"),
    fulfilment: value("fulfilment"),
    booking: value("booking"),
  });
  const now = new Date().toISOString();
  const phone = (name: string) => {
    const normalized = value(name).replace(/[^\d+]/g, "");
    return /^\+\d{8,15}$/.test(normalized) ? normalized : "";
  };
  let businessSchedule: BotRequest["businessSchedule"] = [];
  try { businessSchedule = JSON.parse(value("businessSchedule")); } catch {}
  const timezone = value("timezone") || "Africa/Harare";
  if (!isValidTimezone(timezone)) {
    return { error: "Please select a valid business timezone." };
  }
  if (!isValidBusinessSchedule(businessSchedule)) {
    return { error: "Please check the selected business days and opening times." };
  }
  const channels = formData.getAll("channels").map(String);
  if (!channels.length || channels.some((channel) => !["WhatsApp", "Website chat", "Phone calls", "SMS"].includes(channel))) {
    return { error: "Please select at least one valid bot channel." };
  }
  const limits: Array<[string, number]> = [["businessName", 120], ["industry", 120], ["businessHours", 1_000], ["languages", 200], ["tone", 1_000], ["escalation", 2_000]];
  if (limits.some(([field, maximum]) => value(field).length > maximum)) return { error: "One or more company information fields are too long." };
  // The composed sections must still fit the stored company profile.
  if (description.length > MAX_DESCRIPTION || services.length > MAX_SERVICES) {
    return { error: "Your answers are too long. Please shorten the longest sections." };
  }
  if (!phone("companyPhone") || !phone("transferPhone") || !phone("whatsappPhone")) {
    return { error: "Please enter valid company, transfer, and WhatsApp numbers with country codes." };
  }
  let assistantName: string | null;
  try {
    assistantName = cleanAssistantName(value("assistantName"));
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Please check your assistant's name." };
  }
  const subscription = await getWorkspaceSubscription(session.workspaceId);
  const isPaid = subscription.status === "active";
  const request: BotRequest = {
    id: `br_${crypto.randomUUID()}`,
    workspaceId: session.workspaceId,
    businessName: value("businessName"),
    industry: value("industry"),
    description,
    services,
    businessHours: value("businessHours"),
    languages: value("languages") || "English",
    tone: value("tone") || "Warm, personable, professional, and naturally expressive",
    escalation: value("escalation") || "Take contact details and notify a human team member.",
    companyPhone: phone("companyPhone"),
    transferPhone: phone("transferPhone"),
    whatsappPhone: phone("whatsappPhone"),
    timezone,
    businessSchedule,
    channels,
    contactName: session.name,
    contactEmail: session.email,
    status: isPaid ? "submitted" : "payment_required",
    adminNotes: "",
    createdAt: now,
    updatedAt: now,
  };
  await createBotRequestWithCompanyProfile(request, {
    workspaceId: session.workspaceId,
    businessName: request.businessName,
    industry: request.industry,
    description: request.description,
    services: request.services,
    businessHours: request.businessHours,
    languages: request.languages,
    tone: request.tone,
    escalation: request.escalation,
    companyPhone: request.companyPhone,
    transferPhone: request.transferPhone,
    whatsappPhone: request.whatsappPhone,
    timezone,
    businessSchedule,
    updatedAt: now,
  });
  if (assistantName) await setAssistantName(session.workspaceId, assistantName);
  redirect(isPaid
    ? "/dashboard/request-bot?submitted=1"
    : `/dashboard/billing?required=1&botRequest=${request.id}`);
}
