import {
  claimWebhookEvent,
  completeWebhookEvent,
  getAgentById,
  getRoutingForNumber,
  releaseWebhookEvent,
} from "./repository";
import { bodyTooLarge } from "./api-security";
import { messageReply, twimlResponse } from "./voice/twiml";
import { formDataToParams, isValidTwilioRequest, publicWebhookUrl } from "./twilio-signature";
import { MAX_MESSAGE_LENGTH, processInboundMessage } from "./inbound-message";

type TwilioChannel = "sms" | "whatsapp";

function normalizeAddress(value: FormDataEntryValue | null) {
  return String(value ?? "").replace(/^whatsapp:/i, "").trim();
}

function validProviderSid(value: string) {
  return /^[A-Z]{2}[0-9a-fA-F]{32}$/.test(value);
}

/** Shared, tenant-routed Twilio inbound flow for SMS and WhatsApp. */
export async function handleTwilioInboundMessage(req: Request, channel: TwilioChannel) {
  if (bodyTooLarge(req, 256_000)) {
    return new Response("Request is too large", { status: 413 });
  }
  const form = await req.formData();
  if (!isValidTwilioRequest({
    signatureHeader: req.headers.get("x-twilio-signature"),
    url: publicWebhookUrl(req),
    params: formDataToParams(form),
  })) {
    return new Response("Invalid signature", { status: 403 });
  }

  const from = normalizeAddress(form.get("From"));
  const to = normalizeAddress(form.get("To"));
  const rawBody = String(form.get("Body") ?? "").trim();
  const messageSid = String(form.get("MessageSid") ?? "").trim();
  const mediaCount = Math.max(0, Number(form.get("NumMedia") ?? 0) || 0);
  const body = rawBody || (mediaCount ? "[Customer sent media that requires human review]" : "");

  if (!from || !to || !validProviderSid(messageSid)) {
    return new Response("Invalid Twilio message", { status: 400 });
  }
  if (!body || body.length > MAX_MESSAGE_LENGTH) {
    return messageReply("Sorry, I couldn't read that message. Please send a shorter text message.");
  }

  const eventId = `twilio:${channel}:${messageSid}`;
  const claim = await claimWebhookEvent(eventId, `twilio_${channel}`);
  if (!claim.claimed) {
    return claim.responseText ? messageReply(claim.responseText) : twimlResponse("");
  }

  try {
    const route = await getRoutingForNumber(to, channel);
    if (!route) {
      const reply = "Sorry, this number isn't set up yet. Please try again later.";
      await completeWebhookEvent(eventId, reply);
      return messageReply(reply);
    }

    const agent = await getAgentById(route.agentId, route.workspaceId);
    if (!agent || agent.status !== "active") {
      const reply = "Sorry, the assistant is unavailable right now. Please try again later.";
      await completeWebhookEvent(eventId, reply);
      return messageReply(reply);
    }

    const result = await processInboundMessage({
      workspaceId: route.workspaceId,
      agent,
      channel,
      from,
      to,
      body,
      hasMedia: mediaCount > 0,
      eventId,
      providerMessageId: messageSid,
    });
    if (result.kind === "silent") {
      await completeWebhookEvent(eventId);
      return twimlResponse("");
    }
    await completeWebhookEvent(eventId, result.text);
    return messageReply(result.text);
  } catch (error) {
    await releaseWebhookEvent(eventId);
    throw error;
  }
}
