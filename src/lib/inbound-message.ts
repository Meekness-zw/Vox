import { generateReply, type SimpleMessage } from "./agent-runtime";
import { retrieveContext } from "./rag";
import { buildConversation } from "./conversation";
import {
  appendConversationMessage,
  appendBotMessageIfAutomationActive,
  ensureInboxConversation,
  getConversationAutomationState,
  getConversationById,
  listConversationMessages,
  requestHumanHandoff,
  upsertConversation,
} from "./repository";
import { handoffAcknowledgement, hasConfirmedHumanHandoff } from "./handoff-detection";
import type { Agent, Conversation } from "./types";

/** Text channels where a customer messages the business and the bot replies. */
export type MessagingChannel = Extract<Conversation["channel"], "sms" | "whatsapp" | "instagram" | "messenger">;

const MAX_THREAD_TURNS = 40;
export const MAX_MESSAGE_LENGTH = 4_000;

const THREAD_PREFIX: Record<MessagingChannel, string> = {
  sms: "sms",
  whatsapp: "wa",
  instagram: "ig",
  messenger: "fb",
};

/** One conversation per customer, per channel, per workspace. */
export function messagingThreadId(channel: MessagingChannel, workspaceId: string, from: string) {
  const contact = from.replace(/[^a-zA-Z0-9]/g, "").slice(0, 40);
  return `${THREAD_PREFIX[channel]}_${workspaceId}_${contact}`;
}

/** The bot engine and its tools know phone-style channels; social DMs read like chat. */
function engineChannel(channel: MessagingChannel): "sms" | "whatsapp" | "chat" {
  return channel === "sms" || channel === "whatsapp" ? channel : "chat";
}

function publicHistory(rows: Awaited<ReturnType<typeof listConversationMessages>>): SimpleMessage[] {
  return rows
    .filter((message) => message.authorType !== "system")
    .map((message) => ({
      role: message.authorType === "customer" ? "user" as const : "assistant" as const,
      content: message.body,
    }))
    .filter((message) => message.content.trim().length > 0)
    .slice(-MAX_THREAD_TURNS);
}

export type InboundResult =
  /** The bot (or the hand-off notice) has something to send back. */
  | { kind: "reply"; text: string; messageId: string }
  /** Nothing to send: a duplicate delivery, or a person is handling the chat. */
  | { kind: "silent" };

/**
 * Everything that happens when a customer messages the business, whatever the
 * channel: thread the message into the Team Inbox, hand over to a person when
 * asked (or when media needs a human eye), otherwise let the agent answer with
 * the workspace's knowledge. The caller delivers the reply on its own channel.
 * Idempotent per `eventId`, so provider retries never double-reply.
 */
export async function processInboundMessage(input: {
  workspaceId: string;
  agent: Agent;
  channel: MessagingChannel;
  /** Customer address: phone number, or Instagram/Messenger user id. */
  from: string;
  /** Business address: phone number, or Page / Instagram account id. */
  to: string;
  /** Shown in the inbox instead of an opaque social id when known. */
  contactName?: string;
  body: string;
  hasMedia: boolean;
  eventId: string;
  providerMessageId: string;
}): Promise<InboundResult> {
  const { workspaceId, agent, channel, from, to, eventId } = input;
  const conversationId = messagingThreadId(channel, workspaceId, from);
  const contact = input.contactName ? `${input.contactName} (${from})` : from;
  const existing = await getConversationById(conversationId, workspaceId);
  const startedAt = existing?.startedAt ?? new Date().toISOString();

  await ensureInboxConversation({
    id: conversationId,
    workspaceId,
    agentId: agent.id,
    channel,
    contact: existing?.contact ?? contact,
    businessAddress: to,
    startedAt,
  });
  const inbound = await appendConversationMessage({
    workspaceId,
    conversationId,
    authorType: "customer",
    body: input.body,
    channel,
    direction: "inbound",
    deliveryStatus: "delivered",
    providerMessageSid: input.providerMessageId,
    idempotencyKey: eventId,
  });
  if (!inbound.created) return { kind: "silent" };

  const state = await getConversationAutomationState(conversationId, workspaceId);
  if (!state || state.inboxStatus !== "ai_active" || state.botMode !== "active") return { kind: "silent" };

  const rows = await listConversationMessages(conversationId, workspaceId, {
    limit: MAX_THREAD_TURNS,
    latest: true,
    customerVisibleOnly: true,
  });
  const history = publicHistory(rows);
  const saveTranscript = (reply: string) => upsertConversation(buildConversation({
    id: conversationId,
    agentId: agent.id,
    channel,
    contact: existing?.contact ?? contact,
    startedAt,
    durationSec: Math.max(0, Math.round((Date.now() - new Date(startedAt).getTime()) / 1000)),
    messages: [...history, { role: "assistant" as const, content: reply }],
  }), workspaceId);

  if (input.hasMedia || hasConfirmedHumanHandoff(history)) {
    await requestHumanHandoff({
      workspaceId,
      conversationId,
      reason: input.hasMedia
        ? "Customer sent media that requires human review."
        : "Customer explicitly requested a human team member.",
      priority: input.hasMedia ? "normal" : "high",
    });
    const reply = handoffAcknowledgement(input.body, engineChannel(channel));
    const ack = await appendConversationMessage({
      workspaceId,
      conversationId,
      authorType: "bot",
      body: reply,
      channel,
      direction: "outbound",
      deliveryStatus: "sent",
      idempotencyKey: `${eventId}:handoff-ack`,
    });
    await saveTranscript(reply);
    return { kind: "reply", text: reply, messageId: ack.message.id };
  }

  const latestCustomerMessage = [...history].reverse()
    .find((message) => message.role === "user")?.content ?? input.body;
  const context = await retrieveContext(workspaceId, latestCustomerMessage);
  const reply = await generateReply(agent, history, context?.text, {
    workspaceId,
    agentId: agent.id,
    channel: engineChannel(channel),
    conversationId,
    contactPhone: channel === "sms" || channel === "whatsapp" ? from : undefined,
  });
  const outgoing = await appendBotMessageIfAutomationActive({
    workspaceId,
    conversationId,
    body: reply,
    channel,
    deliveryStatus: "sent",
    idempotencyKey: `${eventId}:bot-reply`,
    expectedStateVersion: state.stateVersion,
  });
  // A person took over while the reply was being written: stay quiet.
  if (!outgoing.created || !outgoing.message) return { kind: "silent" };
  await saveTranscript(reply);
  return { kind: "reply", text: reply, messageId: outgoing.message.id };
}
