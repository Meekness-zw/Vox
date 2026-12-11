import { after } from "next/server";
import { workspaceHasBusinessAi } from "@/lib/entitlements";
import { MAX_MESSAGE_LENGTH, processInboundMessage } from "@/lib/inbound-message";
import {
  fetchMetaContactName,
  findMessagingConnection,
  isValidMetaSignature,
  messagingAgentFor,
  sendMetaMessage,
  type MetaChannel,
} from "@/lib/meta-messaging";
import {
  claimWebhookEvent,
  completeWebhookEvent,
  releaseWebhookEvent,
  updateConversationMessageDelivery,
} from "@/lib/repository";

export const maxDuration = 60;

/**
 * Meta webhook for Instagram DMs and Facebook Messenger.
 *
 * In the Meta app dashboard, point both the "Page" and "Instagram" webhooks
 * here, with META_WEBHOOK_VERIFY_TOKEN as the verify token, and subscribe to
 * the "messages" field. Pages subscribe themselves when a client connects.
 */

/** Meta's one-off handshake when the webhook URL is saved. */
export async function GET(req: Request) {
  const params = new URL(req.url).searchParams;
  const expected = process.env.META_WEBHOOK_VERIFY_TOKEN?.trim();
  if (
    expected &&
    params.get("hub.mode") === "subscribe" &&
    params.get("hub.verify_token") === expected
  ) {
    return new Response(params.get("hub.challenge") ?? "", { status: 200 });
  }
  return new Response("Forbidden", { status: 403 });
}

type MessagingEvent = {
  sender?: { id?: string };
  recipient?: { id?: string };
  message?: {
    mid?: string;
    text?: string;
    is_echo?: boolean;
    is_deleted?: boolean;
    attachments?: unknown[];
  };
};
type WebhookBody = {
  object?: string;
  entry?: { id?: string; messaging?: MessagingEvent[] }[];
};

export async function POST(req: Request) {
  const raw = await req.text();
  if (raw.length > 512_000) return new Response("Too large", { status: 413 });
  if (!isValidMetaSignature(raw, req.headers.get("x-hub-signature-256"))) {
    return new Response("Invalid signature", { status: 403 });
  }

  let body: WebhookBody;
  try {
    body = JSON.parse(raw) as WebhookBody;
  } catch {
    return new Response("Invalid JSON", { status: 400 });
  }
  if (body.object !== "page" && body.object !== "instagram") return new Response("OK");
  const channel: MetaChannel = body.object === "instagram" ? "instagram" : "messenger";

  const events = (body.entry ?? []).flatMap((entry) =>
    (entry.messaging ?? []).map((event) => ({ accountId: entry.id ?? event.recipient?.id ?? "", event }))
  );

  // Meta wants a fast 200 or it retries; writing a reply can take a few
  // seconds, so answer after responding. Retries are de-duplicated by mid.
  after(async () => {
    for (const { accountId, event } of events) {
      try {
        await handleEvent(channel, accountId, event);
      } catch (error) {
        console.error("Meta message handling failed", error);
      }
    }
  });
  return new Response("EVENT_RECEIVED");
}

async function handleEvent(channel: MetaChannel, accountId: string, event: MessagingEvent) {
  const message = event.message;
  const from = event.sender?.id ?? "";
  // Ignore our own replies echoed back, deletions, reactions and read receipts.
  if (!message?.mid || message.is_echo || message.is_deleted || !from || !accountId) return;

  const hasMedia = Array.isArray(message.attachments) && message.attachments.length > 0;
  const text = (message.text ?? "").trim();
  const body = text || (hasMedia ? "[Customer sent media that requires human review]" : "");
  if (!body) return;

  const connection = await findMessagingConnection(
    channel === "instagram" ? "instagram" : "facebook",
    accountId
  );
  if (!connection) return; // Not a connected account (or disconnected).
  // Social inboxes are part of the Business AI (Growth and above).
  if (!(await workspaceHasBusinessAi(connection.workspaceId))) return;

  const eventId = `meta:${channel}:${message.mid}`;
  const claim = await claimWebhookEvent(eventId, `meta_${channel}`);
  if (!claim.claimed) return;

  try {
    if (body.length > MAX_MESSAGE_LENGTH) {
      await sendMetaMessage({ connection, recipientId: from, text: "Sorry, that message is too long for me. Could you send a shorter one?" });
      await completeWebhookEvent(eventId);
      return;
    }
    const agent = await messagingAgentFor(connection.workspaceId);
    if (!agent) {
      await completeWebhookEvent(eventId); // No active bot: leave it for the team.
      return;
    }

    const result = await processInboundMessage({
      workspaceId: connection.workspaceId,
      agent,
      channel,
      from,
      to: connection.accountId,
      contactName: await fetchMetaContactName(connection, from),
      body,
      hasMedia,
      eventId,
      providerMessageId: message.mid,
    });
    if (result.kind === "reply") {
      try {
        const sentId = await sendMetaMessage({ connection, recipientId: from, text: result.text });
        await updateConversationMessageDelivery({
          messageId: result.messageId,
          providerMessageSid: sentId || undefined,
          status: "delivered",
        });
      } catch (error) {
        await updateConversationMessageDelivery({
          messageId: result.messageId,
          status: "failed",
          error: error instanceof Error ? error.message.slice(0, 500) : "Delivery failed",
        });
      }
    }
    await completeWebhookEvent(eventId, result.kind === "reply" ? result.text : undefined);
  } catch (error) {
    await releaseWebhookEvent(eventId);
    throw error;
  }
}
