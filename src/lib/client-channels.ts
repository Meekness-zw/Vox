import {
  addAuditEvent,
  getAdminBotRequest,
  getCompanyProfile,
  updateBotRequestNumber,
  updateWhatsAppOnboarding,
  upsertCompanyProfile,
  upsertPhoneNumber,
} from "@/lib/repository";
import {
  configureOwnedVoiceNumber,
  configureWhatsAppWebhook,
  getWhatsAppSender,
  purchaseVoiceNumber,
  releaseVoiceNumber,
  startWhatsAppSender,
  verifyWhatsAppSender,
} from "@/lib/twilio-admin";

/**
 * Connecting a client's bot to phone and WhatsApp. Shared by the admin pages
 * and the operations AI, so both do exactly the same thing.
 */

async function setRoutingPhone(workspaceId: string, routingPhone: string) {
  const profile = await getCompanyProfile(workspaceId);
  if (profile) await upsertCompanyProfile({ ...profile, routingPhone, updatedAt: new Date().toISOString() });
}

/** Point a Twilio number the platform already owns at the client's bot. */
export async function connectVoiceNumber(requestId: string, number: string, actorEmail: string) {
  const routingPhone = number.replace(/[^\d+]/g, "");
  const request = await getAdminBotRequest(requestId);
  if (!request?.agentId) throw new Error("Build the bot before assigning numbers.");
  if (!/^\+\d{8,15}$/.test(routingPhone)) throw new Error("Enter a valid Twilio number with its country code, like +263771234567.");
  const owned = await configureOwnedVoiceNumber(routingPhone, `Vox · ${request.businessName}`, request.channels.includes("SMS"));
  if (request.channels.includes("SMS") && owned.capabilities?.sms === false) {
    throw new Error("This Twilio number cannot send SMS. Choose an SMS-capable number for this bot.");
  }
  await upsertPhoneNumber({ id: `pn_${crypto.randomUUID()}`, number: routingPhone, channel: "voice", agentId: request.agentId }, request.workspaceId);
  await updateBotRequestNumber({ id: requestId, channel: "voice", number: routingPhone });
  await setRoutingPhone(request.workspaceId, routingPhone);
  await addAuditEvent(request.workspaceId, actorEmail, "twilio.voice_number_connected", { routingPhone });
  return routingPhone;
}

/** Buy a new phone number for the client's bot. Costs money every month. */
export async function buyVoiceNumber(requestId: string, country: string, areaCode: string, actorEmail: string) {
  const request = await getAdminBotRequest(requestId);
  if (!request?.agentId) throw new Error("Build the bot before purchasing a number.");
  if (request.routingPhone) throw new Error("This bot already has a voice number assigned.");
  const purchased = await purchaseVoiceNumber({
    country,
    areaCode,
    friendlyName: `Vox · ${request.businessName}`,
    smsEnabled: request.channels.includes("SMS"),
  });
  const routingPhone = purchased.phone_number;
  try {
    await upsertPhoneNumber({ id: `pn_${crypto.randomUUID()}`, number: routingPhone, channel: "voice", agentId: request.agentId }, request.workspaceId);
    await updateBotRequestNumber({ id: requestId, channel: "voice", number: routingPhone });
    await setRoutingPhone(request.workspaceId, routingPhone);
    await addAuditEvent(request.workspaceId, actorEmail, "twilio.voice_number_purchased", { routingPhone, country });
  } catch (error) {
    await releaseVoiceNumber(purchased.sid).catch(() => undefined);
    throw new Error("The number was purchased but could not be assigned, so Vox released it. Please try again.", { cause: error });
  }
  return routingPhone;
}

async function activateWhatsAppRoute(requestId: string, senderSid: string, actorEmail: string) {
  const request = await getAdminBotRequest(requestId);
  if (!request?.agentId || !request.whatsappPhone) throw new Error("Build the bot and add its WhatsApp number first.");
  const sender = await configureWhatsAppWebhook(senderSid);
  const senderPhone = sender.sender_id.replace(/^whatsapp:/, "");
  if (senderPhone !== request.whatsappPhone) {
    throw new Error("That Twilio WhatsApp sender belongs to a different phone number.");
  }
  if (sender.status.toUpperCase() !== "ONLINE") {
    await updateWhatsAppOnboarding({ id: requestId, senderSid, senderStatus: sender.status });
    throw new Error(`WhatsApp sender is ${sender.status}. Wait for Meta/Twilio approval, then refresh its status.`);
  }
  await upsertPhoneNumber({ id: `pn_${crypto.randomUUID()}`, number: request.whatsappPhone, channel: "whatsapp", agentId: request.agentId }, request.workspaceId);
  await updateBotRequestNumber({ id: requestId, channel: "whatsapp", number: request.whatsappPhone });
  await updateWhatsAppOnboarding({ id: requestId, senderSid, senderStatus: sender.status });
  const profile = await getCompanyProfile(request.workspaceId);
  if (profile) await upsertCompanyProfile({ ...profile, whatsappPhone: request.whatsappPhone, updatedAt: new Date().toISOString() });
  await addAuditEvent(request.workspaceId, actorEmail, "twilio.whatsapp_sender_connected", { senderSid, whatsappPhone: request.whatsappPhone });
}

/** Register the client's number as a WhatsApp sender. Meta then sends them a code. */
export async function startWhatsApp(requestId: string, wabaId: string, verificationMethod: "sms" | "voice", actorEmail: string) {
  const request = await getAdminBotRequest(requestId);
  if (!request?.agentId || !request.whatsappPhone) throw new Error("Build the bot and provide the client's WhatsApp number first.");
  if (!/^\d{5,30}$/.test(wabaId)) throw new Error("Enter the Meta WhatsApp Business Account ID (digits only).");
  if (!(["sms", "voice"] as const).includes(verificationMethod)) throw new Error("Select SMS or voice verification.");
  const sender = await startWhatsAppSender({
    phoneNumber: request.whatsappPhone,
    wabaId,
    displayName: request.businessName,
    verificationMethod,
  });
  await updateWhatsAppOnboarding({ id: requestId, senderSid: sender.sid, senderStatus: sender.status });
  await addAuditEvent(request.workspaceId, actorEmail, "twilio.whatsapp_registration_started", { senderSid: sender.sid, status: sender.status });
  return sender.status;
}

/** The verification code Meta sent to the client's phone. */
export async function verifyWhatsApp(requestId: string, code: string, actorEmail: string) {
  const request = await getAdminBotRequest(requestId);
  if (!request?.whatsappSenderSid) throw new Error("Start WhatsApp registration first.");
  const sender = await verifyWhatsAppSender(request.whatsappSenderSid, code.trim());
  await updateWhatsAppOnboarding({ id: requestId, senderSid: sender.sid, senderStatus: sender.status });
  if (sender.status.toUpperCase() === "ONLINE") await activateWhatsAppRoute(requestId, sender.sid, actorEmail);
  return sender.status;
}

/** Check whether Meta has approved the WhatsApp sender, and connect it once it has. */
export async function refreshWhatsApp(requestId: string, enteredSid: string, actorEmail: string) {
  const request = await getAdminBotRequest(requestId);
  const senderSid = enteredSid.trim() || request?.whatsappSenderSid;
  if (!request || !senderSid) throw new Error("Enter or register a WhatsApp sender SID first.");
  const sender = await getWhatsAppSender(senderSid);
  await updateWhatsAppOnboarding({ id: requestId, senderSid: sender.sid, senderStatus: sender.status });
  if (sender.status.toUpperCase() === "ONLINE") await activateWhatsAppRoute(requestId, sender.sid, actorEmail);
  return sender.status;
}
