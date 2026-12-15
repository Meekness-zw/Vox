import { delegateTool } from "./delegation";
import {
  addAuditEvent,
  getAgentById,
  getBusinessDocumentById,
  getClientInvoiceById,
  getCompanyProfile,
  getInboxConversation,
  getOperationsSnapshot,
  getWorkspaceName,
  getWorkspaceSubscription,
  getWorkspaceUsage,
  listAdminBotRequests,
  listAdminBots,
  listAdminClients,
  listAgents,
  listAppointmentsInRange,
  listBotRequests,
  listBusinessDocuments,
  listClientInvoices,
  listConversationMessages,
  listInboxConversations,
  listWorkspaceUsers,
  updateAdminAgentState,
  updateBotRequest,
  updateWorkspaceSubscription,
  updateWorkspaceUser,
  upsertAgent,
  workspaceExists,
  getAdminBotRequest,
} from "@/lib/repository";
import { getBookkeepingSummary, listBookkeepingEntries, recordCashbookTransaction } from "@/lib/business-operations";
import { bookAppointment, getAvailability } from "@/lib/calendar";
import { createInvoice } from "@/lib/invoices";
import { createBusinessDocument } from "@/lib/business-documents";
import { formatMinorMoney } from "@/lib/currency";
import type { Agent, BotBillingStatus, BotRequestStatus, BusinessDocumentType, SubscriptionStatus } from "@/lib/types";
import type { AssistantContext, AssistantTool, ToolResult } from "./types";
import { powerToolsFor } from "./power-tools";
import { launchToolsFor } from "./launch-tools";
import { opsToolsFor } from "./ops-tools";

/* ---- Argument helpers --------------------------------------------------- */

export function text(args: Record<string, unknown>, key: string, opts: { required?: boolean; max?: number } = {}) {
  const raw = args[key];
  const value = typeof raw === "string" ? raw.trim() : typeof raw === "number" ? String(raw) : "";
  if (opts.required && !value) throw new Error(`${key} is required.`);
  if (value.length > (opts.max ?? 500)) throw new Error(`${key} is too long.`);
  return value || undefined;
}

export function oneOf<T extends string>(args: Record<string, unknown>, key: string, allowed: readonly T[], required = false) {
  const value = text(args, key, { required });
  if (value === undefined) return undefined;
  if (!(allowed as readonly string[]).includes(value)) throw new Error(`${key} must be one of: ${allowed.join(", ")}.`);
  return value as T;
}

export function int(args: Record<string, unknown>, key: string, fallback: number, min: number, max: number) {
  const raw = args[key];
  const value = raw === undefined || raw === null || raw === "" ? fallback : Number(raw);
  if (!Number.isFinite(value)) throw new Error(`${key} must be a number.`);
  return Math.min(max, Math.max(min, Math.round(value)));
}

function isoDate(args: Record<string, unknown>, key: string, fallback?: string) {
  const value = text(args, key) ?? fallback;
  if (value === undefined) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new Error(`${key} must be a date like 2026-12-31.`);
  return value;
}

const today = () => new Date().toISOString().slice(0, 10);
const addDays = (date: string, days: number) => {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};
const usd = (cents: number) => formatMinorMoney(cents, "USD");
const clip = (value: string | undefined, max = 280) => (value && value.length > max ? `${value.slice(0, max)}…` : value ?? "");
const matches = (search: string | undefined, ...fields: (string | undefined)[]) =>
  !search || fields.some((field) => field?.toLowerCase().includes(search.toLowerCase()));

function lineItems(args: Record<string, unknown>) {
  const raw = args.lineItems;
  if (!Array.isArray(raw) || !raw.length) throw new Error("At least one line item is required.");
  if (raw.length > 50) throw new Error("Use at most 50 line items.");
  return raw.map((entry) => {
    const item = (entry ?? {}) as Record<string, unknown>;
    const description = text(item, "description", { required: true, max: 500 })!;
    const quantity = Number(item.quantity ?? 1);
    const unitPrice = Number(item.unitPrice);
    if (!Number.isFinite(quantity) || quantity <= 0 || quantity > 1_000_000) throw new Error("Each quantity must be positive.");
    if (!Number.isFinite(unitPrice) || unitPrice < 0 || unitPrice > 100_000_000) throw new Error("Each unit price must be a positive amount.");
    return { description, quantity, unitPriceCents: Math.round(unitPrice * 100) };
  });
}

export function invoiceCents(args: Record<string, unknown>) {
  return lineItems(args).reduce((total,item) => total + item.quantity * item.unitPriceCents,0);
}

const lineItemsSchema = {
  type: "array",
  description: "What is being charged for.",
  items: {
    type: "object",
    properties: {
      description: { type: "string" },
      quantity: { type: "number", minimum: 0.01 },
      unitPrice: { type: "number", minimum: 0, description: "Price per unit in normal currency units, e.g. 12.50" },
    },
    required: ["description", "quantity", "unitPrice"],
  },
};

const itemsTotal = (items: ReturnType<typeof lineItems>) =>
  items.reduce((sum, item) => sum + Math.round(item.quantity * item.unitPriceCents), 0);

/* ---- Which workspace a tool works on ------------------------------------- */

/**
 * A client's tools always work on their own workspace, whatever the AI
 * asks for. The admin names the client with workspaceId.
 */
export async function scope(ctx: AssistantContext, args: Record<string, unknown>) {
  if (ctx.mode === "client") return ctx.workspaceId;
  const workspaceId = text(args, "workspaceId", { required: true, max: 100 })!;
  if (!(await workspaceExists(workspaceId))) throw new Error(`No client workspace ${workspaceId}. Use find_clients first.`);
  return workspaceId;
}

/** Where a pulled-up record opens. Admins land on the client's admin page. */
function link(ctx: AssistantContext, workspaceId: string, clientHref: string) {
  return ctx.mode === "admin" ? "/dashboard/admin/clients" : clientHref;
}

async function firstActiveAgent(workspaceId: string): Promise<Agent> {
  const agents = await listAgents(workspaceId);
  const agent = agents.find((a) => a.status === "active") ?? agents[0];
  if (!agent) throw new Error("This business has no AI agent yet.");
  return agent;
}

/* ---- Business records (client tools; admins add a workspaceId) ----------- */

const businessTools: AssistantTool[] = [
  {
    name: "conversations",
    kind: "read",
    description: "Recent customer conversations from calls, chat, WhatsApp, SMS, Instagram and Messenger. Use for 'what's been going on', 'who called', 'anything needing attention'.",
    parameters: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["needs_human", "human_active", "ai_active", "resolved"], description: "needs_human = waiting for the team" },
        channel: { type: "string", enum: ["voice", "chat", "sms", "whatsapp", "instagram", "messenger"] },
        search: { type: "string", description: "Customer name, number or words in the conversation" },
        sinceDays: { type: "integer", minimum: 1, maximum: 365 },
        limit: { type: "integer", minimum: 1, maximum: 25 },
      },
    },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const status = text(args, "status");
      const channel = text(args, "channel");
      const search = text(args, "search", { max: 100 });
      const since = Date.now() - int(args, "sinceDays", 30, 1, 365) * 86_400_000;
      const rows = (await listInboxConversations(workspaceId, ctx.userId))
        .filter((c) => (!status || c.inboxStatus === status) && (!channel || c.channel === channel))
        .filter((c) => new Date(c.lastMessageAt || c.startedAt).getTime() >= since)
        .filter((c) => matches(search, c.contact, c.lastMessagePreview, c.summary))
        .slice(0, int(args, "limit", 10, 1, 25));
      return {
        data: rows.map((c) => ({
          id: c.id, channel: c.channel, customer: c.contact, status: c.inboxStatus,
          lastMessageAt: c.lastMessageAt, lastMessage: clip(c.lastMessagePreview, 200),
          summary: clip(c.summary, 300), outcome: c.outcome, handoffReason: c.handoffReason,
        })),
        cards: rows.slice(0, 6).map((c) => ({
          title: c.contact,
          subtitle: `${c.channel} · ${c.inboxStatus.replaceAll("_", " ")} · ${clip(c.lastMessagePreview, 60)}`,
          href: link(ctx, workspaceId, `/dashboard/conversations?conversation=${encodeURIComponent(c.id)}`),
        })),
      };
    },
  },
  {
    name: "conversation_transcript",
    kind: "read",
    description: "The messages of one conversation, by id from the conversations tool.",
    parameters: {
      type: "object",
      properties: { conversationId: { type: "string" } },
      required: ["conversationId"],
    },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const id = text(args, "conversationId", { required: true, max: 200 })!;
      const conversation = await getInboxConversation(id, workspaceId, ctx.userId);
      if (!conversation) throw new Error("Conversation not found.");
      const messages = await listConversationMessages(id, workspaceId, { limit: 40, latest: true, customerVisibleOnly: false });
      return {
        data: {
          customer: conversation.contact, channel: conversation.channel, status: conversation.inboxStatus,
          messages: messages.map((m) => ({ from: m.authorType, at: m.createdAt, text: clip(m.body, 500) })),
        },
        cards: [{
          title: conversation.contact,
          subtitle: `${conversation.channel} conversation · ${messages.length} messages`,
          href: link(ctx, workspaceId, `/dashboard/conversations?conversation=${encodeURIComponent(id)}`),
        }],
      };
    },
  },
  {
    name: "appointments",
    kind: "read",
    description: "Booked appointments between two dates (default: today and the next 7 days).",
    parameters: {
      type: "object",
      properties: { from: { type: "string", description: "YYYY-MM-DD" }, to: { type: "string", description: "YYYY-MM-DD" } },
    },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const from = isoDate(args, "from", today())!;
      const to = isoDate(args, "to", addDays(from, 7))!;
      const rows = (await listAppointmentsInRange(workspaceId, `${from}T00:00:00Z`, `${to}T23:59:59Z`))
        .sort((a, b) => a.startsAt.localeCompare(b.startsAt))
        .slice(0, 40);
      return {
        data: rows.map((a) => ({ customer: a.contactName, service: a.service, startsAt: a.startsAt, status: a.status })),
        cards: rows.slice(0, 6).map((a) => ({
          title: `${a.contactName} · ${a.service}`,
          subtitle: new Date(a.startsAt).toUTCString(),
          href: link(ctx, workspaceId, "/dashboard/appointments"),
        })),
      };
    },
  },
  {
    name: "check_availability",
    kind: "read",
    description: "Open appointment slots on a date, before booking one.",
    parameters: {
      type: "object",
      properties: { date: { type: "string", description: "YYYY-MM-DD" }, minutes: { type: "integer", minimum: 10, maximum: 480 } },
      required: ["date"],
    },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const result = await getAvailability(workspaceId, isoDate(args, "date")!, int(args, "minutes", 30, 10, 480));
      return { data: { timezone: result.timezone, openSlots: result.slots.slice(0, 12) } };
    },
  },
  {
    name: "invoices",
    kind: "read",
    description: "Invoices the business has issued, newest first.",
    parameters: {
      type: "object",
      properties: {
        status: { type: "string", enum: ["draft", "sent", "paid", "void"] },
        search: { type: "string", description: "Customer name or email" },
        limit: { type: "integer", minimum: 1, maximum: 25 },
      },
    },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const status = text(args, "status");
      const search = text(args, "search", { max: 100 });
      const rows = (await listClientInvoices(workspaceId))
        .filter((i) => (!status || i.status === status) && matches(search, i.contactName, i.contactEmail))
        .slice(0, int(args, "limit", 10, 1, 25));
      return {
        data: rows.map((i) => ({ id: i.id, customer: i.contactName, total: usd(i.totalCents), status: i.status, createdAt: i.createdAt })),
        cards: rows.slice(0, 6).map((i) => ({
          title: `${i.contactName} · ${usd(i.totalCents)}`,
          subtitle: `Invoice · ${i.status} · ${i.createdAt.slice(0, 10)}`,
          href: link(ctx, workspaceId, `/api/invoices/${i.id}/pdf`),
        })),
      };
    },
  },
  {
    name: "invoice_details",
    kind: "read",
    description: "Everything on one invoice, by id.",
    parameters: { type: "object", properties: { invoiceId: { type: "string" } }, required: ["invoiceId"] },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const invoice = await getClientInvoiceById(text(args, "invoiceId", { required: true, max: 100 })!, workspaceId);
      if (!invoice) throw new Error("Invoice not found.");
      return {
        data: {
          customer: invoice.contactName, email: invoice.contactEmail, status: invoice.status,
          total: usd(invoice.totalCents), createdAt: invoice.createdAt, notes: clip(invoice.notes),
          items: invoice.lineItems.map((item) => ({ description: item.description, quantity: item.quantity, unitPrice: usd(item.unitPriceCents) })),
        },
        cards: [{ title: `Invoice for ${invoice.contactName}`, subtitle: usd(invoice.totalCents), href: link(ctx, workspaceId, `/api/invoices/${invoice.id}/pdf`) }],
      };
    },
  },
  {
    name: "documents",
    kind: "read",
    description: "Business documents: receipts, quotations, delivery orders, purchase orders, credit notes.",
    parameters: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["invoice", "receipt", "quotation", "delivery_order", "purchase_order", "credit_note"] },
        search: { type: "string", description: "Customer name or document number" },
        limit: { type: "integer", minimum: 1, maximum: 25 },
      },
    },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const type = text(args, "type");
      const search = text(args, "search", { max: 100 });
      const rows = (await listBusinessDocuments(workspaceId))
        .filter((d) => (!type || d.type === type) && matches(search, d.contactName, d.number))
        .slice(0, int(args, "limit", 10, 1, 25));
      return {
        data: rows.map((d) => ({ id: d.id, type: d.type, number: d.number, customer: d.contactName, total: formatMinorMoney(d.totalCents, d.currency), status: d.status })),
        cards: rows.slice(0, 6).map((d) => ({
          title: `${d.number} · ${d.contactName}`,
          subtitle: `${d.type.replaceAll("_", " ")} · ${formatMinorMoney(d.totalCents, d.currency)}`,
          href: link(ctx, workspaceId, `/api/documents/${d.id}/pdf`),
        })),
      };
    },
  },
  {
    name: "document_details",
    kind: "read",
    description: "Everything on one business document, by id.",
    parameters: { type: "object", properties: { documentId: { type: "string" } }, required: ["documentId"] },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const doc = await getBusinessDocumentById(text(args, "documentId", { required: true, max: 100 })!, workspaceId);
      if (!doc) throw new Error("Document not found.");
      return {
        data: {
          type: doc.type, number: doc.number, status: doc.status, customer: doc.contactName,
          total: formatMinorMoney(doc.totalCents, doc.currency), notes: clip(doc.notes),
          items: doc.lineItems.map((item) => ({ description: item.description, quantity: item.quantity, unitPrice: formatMinorMoney(item.unitPriceCents, doc.currency) })),
        },
        cards: [{ title: `${doc.number} · ${doc.contactName}`, subtitle: doc.type.replaceAll("_", " "), href: link(ctx, workspaceId, `/api/documents/${doc.id}/pdf`) }],
      };
    },
  },
  {
    name: "cashbook",
    kind: "read",
    description: "Money: cash balance, revenue, expenses, profit, and recent income and expense entries.",
    parameters: {
      type: "object",
      properties: {
        from: { type: "string", description: "YYYY-MM-DD" },
        to: { type: "string", description: "YYYY-MM-DD" },
        limit: { type: "integer", minimum: 1, maximum: 40 },
      },
    },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const from = isoDate(args, "from");
      const to = isoDate(args, "to");
      const [summary, entries] = await Promise.all([getBookkeepingSummary(workspaceId), listBookkeepingEntries(workspaceId)]);
      const rows = entries
        .filter((e) => (!from || e.entryDate >= from) && (!to || e.entryDate <= to))
        .slice(0, int(args, "limit", 15, 1, 40));
      const money = (cents: number) => formatMinorMoney(cents, summary.currency);
      return {
        data: {
          cash: money(summary.cashCents), revenue: money(summary.revenueCents),
          expenses: money(summary.expenseCents), profit: money(summary.profitCents),
          entries: rows.map((e) => ({ date: e.entryDate, type: e.direction, amount: money(e.amountCents), description: clip(e.description, 120) })),
        },
        cards: [{ title: `Cash ${money(summary.cashCents)}`, subtitle: `Profit ${money(summary.profitCents)}`, href: link(ctx, workspaceId, "/dashboard/business") }],
      };
    },
  },

  /* ---- Tasks: run only after the user confirms ---- */
  {
    name: "create_invoice",
    kind: "write",
    description: "Create an invoice and email it to the customer. Get the name, email, items and prices from the user first.",
    parameters: {
      type: "object",
      properties: {
        contactName: { type: "string" },
        contactEmail: { type: "string" },
        lineItems: lineItemsSchema,
        notes: { type: "string" },
      },
      required: ["contactName", "contactEmail", "lineItems"],
    },
    async describe(ctx, args) {
      await scope(ctx, args);
      const items = lineItems(args);
      const email = text(args, "contactEmail", { required: true, max: 320 })!;
      return `Create an invoice for ${text(args, "contactName", { required: true, max: 200 })} (${email}) for ${usd(itemsTotal(items))}, ${items.length} item${items.length === 1 ? "" : "s"}, and email it to them.`;
    },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const result = await createInvoice({
        workspaceId,
        contactName: text(args, "contactName", { required: true, max: 200 })!,
        contactEmail: text(args, "contactEmail", { required: true, max: 320 })!,
        lineItems: lineItems(args),
        notes: text(args, "notes", { max: 2000 }),
        businessName: await getWorkspaceName(workspaceId),
      });
      return {
        data: { invoiceId: result.invoice.id, total: usd(result.invoice.totalCents), emailed: result.emailed },
        cards: [{ title: `Invoice for ${result.invoice.contactName}`, subtitle: usd(result.invoice.totalCents), href: link(ctx, workspaceId, `/api/invoices/${result.invoice.id}/pdf`) }],
      };
    },
  },
  {
    name: "create_business_document",
    kind: "write",
    description: "Create a receipt, quotation, delivery order, purchase order or credit note.",
    parameters: {
      type: "object",
      properties: {
        type: { type: "string", enum: ["receipt", "quotation", "delivery_order", "purchase_order", "credit_note"] },
        contactName: { type: "string" },
        contactEmail: { type: "string" },
        contactPhone: { type: "string" },
        lineItems: lineItemsSchema,
        taxRatePercent: { type: "number", minimum: 0, maximum: 100 },
        notes: { type: "string" },
      },
      required: ["type", "contactName", "lineItems"],
    },
    async describe(ctx, args) {
      await scope(ctx, args);
      const type = oneOf(args, "type", ["receipt", "quotation", "delivery_order", "purchase_order", "credit_note"] as const, true)!;
      const items = lineItems(args);
      return `Create a ${type.replaceAll("_", " ")} for ${text(args, "contactName", { required: true, max: 200 })}, ${items.length} item${items.length === 1 ? "" : "s"} totalling ${usd(itemsTotal(items))} before tax.`;
    },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const doc = await createBusinessDocument({
        workspaceId,
        type: oneOf(args, "type", ["receipt", "quotation", "delivery_order", "purchase_order", "credit_note"] as const, true)! as BusinessDocumentType,
        contactName: text(args, "contactName", { required: true, max: 200 })!,
        contactEmail: text(args, "contactEmail", { max: 320 }),
        contactPhone: text(args, "contactPhone", { max: 40 }),
        lineItems: lineItems(args),
        taxRatePercent: Number(args.taxRatePercent ?? 0) || 0,
        notes: text(args, "notes", { max: 2000 }),
      });
      return {
        data: { documentId: doc.id, number: doc.number, total: formatMinorMoney(doc.totalCents, doc.currency) },
        cards: [{ title: `${doc.number} · ${doc.contactName}`, subtitle: formatMinorMoney(doc.totalCents, doc.currency), href: link(ctx, workspaceId, `/api/documents/${doc.id}/pdf`) }],
      };
    },
  },
  {
    name: "record_cashbook_entry",
    kind: "write",
    description: "Record money in or out in the cashbook (a sale, a payment received, or an expense).",
    parameters: {
      type: "object",
      properties: {
        direction: { type: "string", enum: ["income", "expense"] },
        amount: { type: "number", minimum: 0.01, description: "In normal currency units, e.g. 45.00" },
        description: { type: "string" },
        date: { type: "string", description: "YYYY-MM-DD, default today" },
        reference: { type: "string" },
      },
      required: ["direction", "amount", "description"],
    },
    async describe(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const { currency } = await getBookkeepingSummary(workspaceId);
      const direction = oneOf(args, "direction", ["income", "expense"] as const, true)!;
      const amount = Number(args.amount);
      if (!Number.isFinite(amount) || amount <= 0) throw new Error("amount must be positive.");
      return `Record ${direction === "income" ? "income" : "an expense"} of ${formatMinorMoney(Math.round(amount * 100), currency)} on ${isoDate(args, "date", today())}: "${text(args, "description", { required: true })}".`;
    },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const { currency } = await getBookkeepingSummary(workspaceId);
      const amountCents = Math.round(Number(args.amount) * 100);
      await recordCashbookTransaction({
        workspaceId,
        direction: oneOf(args, "direction", ["income", "expense"] as const, true)!,
        entryDate: isoDate(args, "date", today())!,
        amountCents,
        currency,
        description: text(args, "description", { required: true })!,
        reference: text(args, "reference", { max: 100 }),
        sourceId: `assistant-${crypto.randomUUID()}`,
        createdBy: ctx.email,
      });
      return {
        data: { recorded: true, amount: formatMinorMoney(amountCents, currency) },
        cards: [{ title: "Cashbook updated", subtitle: formatMinorMoney(amountCents, currency), href: link(ctx, workspaceId, "/dashboard/business") }],
      };
    },
  },
  {
    name: "book_appointment",
    kind: "write",
    description: "Book an appointment. Check availability first and agree the time with the user.",
    parameters: {
      type: "object",
      properties: {
        contactName: { type: "string" },
        contactPhone: { type: "string" },
        contactEmail: { type: "string" },
        service: { type: "string" },
        startsAt: { type: "string", description: "ISO 8601 date and time" },
        durationMinutes: { type: "integer", minimum: 10, maximum: 480 },
      },
      required: ["contactName", "service", "startsAt"],
    },
    async describe(ctx, args) {
      await scope(ctx, args);
      const startsAt = text(args, "startsAt", { required: true, max: 40 })!;
      if (Number.isNaN(Date.parse(startsAt))) throw new Error("startsAt must be a date and time.");
      return `Book ${text(args, "contactName", { required: true, max: 200 })} for ${text(args, "service", { required: true, max: 200 })} at ${new Date(startsAt).toUTCString()} (${int(args, "durationMinutes", 30, 10, 480)} minutes).`;
    },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const agent = await firstActiveAgent(workspaceId);
      const appointment = await bookAppointment({
        workspaceId,
        agentId: agent.id,
        contactName: text(args, "contactName", { required: true, max: 200 })!,
        contactPhone: text(args, "contactPhone", { max: 40 }),
        contactEmail: text(args, "contactEmail", { max: 320 }),
        service: text(args, "service", { required: true, max: 200 })!,
        startsAt: text(args, "startsAt", { required: true, max: 40 })!,
        durationMinutes: int(args, "durationMinutes", 30, 10, 480),
      });
      return {
        data: { appointmentId: appointment.id, startsAt: appointment.startsAt, addedToGoogleCalendar: Boolean(appointment.googleEventId) },
        cards: [{ title: `Booked: ${appointment.contactName}`, subtitle: new Date(appointment.startsAt).toUTCString(), href: link(ctx, workspaceId, "/dashboard/appointments") }],
      };
    },
  },
];

/* ---- Platform tools (admin only) ----------------------------------------- */

const PLANS = ["free", "starter", "growth", "pro", "enterprise"] as const;
const SUB_STATUSES = ["free", "active", "past_due", "cancelled"] as const;
const REQUEST_STATUSES = ["payment_required", "submitted", "under_review", "building", "testing", "changes_requested", "approved", "live"] as const;
const BILLING = ["trial", "paid", "unpaid", "past_due", "cancelled"] as const;

const adminOnlyTools: AssistantTool[] = [
  {
    name: "platform_overview",
    kind: "read",
    description: "Auvryx as a whole: clients by plan, paying clients, bot builds waiting, failures, live calls.",
    parameters: { type: "object", properties: {} },
    async run() {
      const [ops, clients, requests] = await Promise.all([getOperationsSnapshot(), listAdminClients(), listAdminBotRequests()]);
      const byPlan: Record<string, number> = {};
      for (const c of clients) byPlan[c.plan] = (byPlan[c.plan] ?? 0) + 1;
      const waiting = requests.filter((r) => !["live", "payment_required"].includes(r.status));
      return {
        data: {
          clients: clients.length,
          payingClients: clients.filter((c) => c.subscriptionStatus === "active" || c.subscriptionStatus === "past_due").length,
          pastDue: clients.filter((c) => c.subscriptionStatus === "past_due").map((c) => c.workspaceName),
          byPlan,
          botRequestsInProgress: waiting.map((r) => ({ id: r.id, business: r.businessName, status: r.status })),
          activeUsers: ops.users, activeBots: ops.agents, liveCalls: ops.activeCalls,
          failedSms: ops.failedSms, failedCrmDeliveries: ops.failedCrm,
        },
        cards: [
          { title: `${clients.length} clients`, subtitle: Object.entries(byPlan).map(([plan, n]) => `${n} ${plan}`).join(" · "), href: "/dashboard/admin/clients" },
          { title: `${waiting.length} bot builds in progress`, href: "/dashboard/admin/requests" },
        ],
      };
    },
  },
  {
    name: "find_clients",
    kind: "read",
    description: "Search client workspaces by business, owner name or email, plan or payment status. Returns workspaceId for other tools.",
    parameters: {
      type: "object",
      properties: {
        search: { type: "string" },
        plan: { type: "string", enum: [...PLANS] },
        status: { type: "string", enum: [...SUB_STATUSES] },
      },
    },
    async run(_ctx, args) {
      const search = text(args, "search", { max: 100 });
      const plan = text(args, "plan");
      const status = text(args, "status");
      const rows = (await listAdminClients())
        .filter((c) => (!plan || c.plan === plan) && (!status || c.subscriptionStatus === status))
        .filter((c) => matches(search, c.workspaceName, c.ownerName, c.ownerEmail, c.workspaceId))
        .slice(0, 20);
      return {
        data: rows.map((c) => ({
          workspaceId: c.workspaceId, business: c.workspaceName, owner: c.ownerName, email: c.ownerEmail,
          plan: c.plan, status: c.subscriptionStatus, dueAt: c.subscriptionDueAt, users: c.users, bots: c.bots, joined: c.createdAt.slice(0, 10),
        })),
        cards: rows.slice(0, 6).map((c) => ({ title: c.workspaceName, subtitle: `${c.plan} · ${c.subscriptionStatus} · ${c.ownerEmail}`, href: "/dashboard/admin/clients" })),
      };
    },
  },
  {
    name: "client_details",
    kind: "read",
    description: "One client in full: plan, payment, team, bots, usage this month, bot requests, business profile.",
    parameters: { type: "object", properties: { workspaceId: { type: "string" } }, required: ["workspaceId"] },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
      const [name, subscription, users, agents, usage, requests, profile] = await Promise.all([
        getWorkspaceName(workspaceId), getWorkspaceSubscription(workspaceId), listWorkspaceUsers(workspaceId),
        listAgents(workspaceId), getWorkspaceUsage(workspaceId, since), listBotRequests(workspaceId), getCompanyProfile(workspaceId),
      ]);
      return {
        data: {
          workspaceId, business: name, plan: subscription.plan, status: subscription.status, dueAt: subscription.dueAt,
          team: users.map((u) => ({ userId: u.id, name: u.name, email: u.email, role: u.role, status: u.status })),
          bots: agents.map((a) => ({ agentId: a.id, name: a.name, type: a.type, status: a.status })),
          usageLast30Days: usage,
          botRequests: requests.map((r) => ({ id: r.id, status: r.status, createdAt: r.createdAt })),
          industry: profile?.industry, description: clip(profile?.description, 300),
        },
        cards: [{ title: name, subtitle: `${subscription.plan} · ${subscription.status}`, href: "/dashboard/admin/clients" }],
      };
    },
  },
  {
    name: "bot_requests",
    kind: "read",
    description: "Clients' bot build requests and where each is in the build queue.",
    parameters: { type: "object", properties: { status: { type: "string", enum: [...REQUEST_STATUSES] } } },
    async run(_ctx, args) {
      const status = text(args, "status");
      const rows = (await listAdminBotRequests()).filter((r) => !status || r.status === status).slice(0, 25);
      return {
        data: rows.map((r) => ({ id: r.id, workspaceId: r.workspaceId, business: r.businessName, status: r.status, createdAt: r.createdAt, hasBot: Boolean(r.agentId) })),
        cards: rows.slice(0, 6).map((r) => ({ title: r.businessName, subtitle: r.status.replaceAll("_", " "), href: `/dashboard/admin/requests/${r.id}` })),
      };
    },
  },
  {
    name: "bots",
    kind: "read",
    description: "Every client bot with its status, billing, price and activity.",
    parameters: { type: "object", properties: { search: { type: "string" } } },
    async run(_ctx, args) {
      const search = text(args, "search", { max: 100 });
      const rows = (await listAdminBots()).filter((b) => matches(search, b.name, b.workspaceName, b.clientEmail)).slice(0, 25);
      return {
        data: rows.map((b) => ({
          agentId: b.id, workspaceId: b.workspaceId, client: b.workspaceName, bot: b.name, type: b.type, status: b.status,
          billing: b.billingStatus, monthlyPrice: usd(b.priceCents), paidThrough: b.paidThrough, conversations: b.conversations, appointments: b.appointments,
        })),
        cards: rows.slice(0, 6).map((b) => ({ title: `${b.name} · ${b.workspaceName}`, subtitle: `${b.status} · ${b.billingStatus}`, href: "/dashboard/admin/bots" })),
      };
    },
  },
  {
    name: "set_client_plan",
    kind: "write",
    description: "Change a client's plan and payment status in Auvryx. This does not change their Stripe billing.",
    parameters: {
      type: "object",
      properties: {
        workspaceId: { type: "string" },
        plan: { type: "string", enum: [...PLANS] },
        status: { type: "string", enum: [...SUB_STATUSES] },
      },
      required: ["workspaceId", "plan", "status"],
    },
    async describe(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const [name, current] = await Promise.all([getWorkspaceName(workspaceId), getWorkspaceSubscription(workspaceId)]);
      const plan = oneOf(args, "plan", PLANS, true)!;
      const status = oneOf(args, "status", SUB_STATUSES, true)!;
      return `Change ${name} from ${current.plan} (${current.status}) to ${plan} (${status}). Stripe billing is not changed.`;
    },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const previous = await getWorkspaceSubscription(workspaceId);
      const plan = oneOf(args, "plan", PLANS, true)!;
      const status = oneOf(args, "status", SUB_STATUSES, true)! as SubscriptionStatus;
      await updateWorkspaceSubscription({ workspaceId, plan, status, dueAt: previous.dueAt });
      await addAuditEvent(workspaceId, ctx.email, "subscription.changed_by_assistant", { from: previous, to: { plan, status } });
      return { data: { workspaceId, plan, status }, cards: [{ title: "Plan updated", subtitle: `${plan} · ${status}`, href: "/dashboard/admin/clients" }] };
    },
  },
  {
    name: "update_bot_request",
    kind: "write",
    description: "Move a client's bot request along the build queue. 'live' switches the client's bot on.",
    parameters: {
      type: "object",
      properties: {
        requestId: { type: "string" },
        status: { type: "string", enum: [...REQUEST_STATUSES] },
        note: { type: "string", description: "Admin note shown on the request" },
      },
      required: ["requestId", "status"],
    },
    async describe(_ctx, args) {
      const request = await getAdminBotRequest(text(args, "requestId", { required: true, max: 100 })!);
      if (!request) throw new Error("Bot request not found.");
      const status = oneOf(args, "status", REQUEST_STATUSES, true)!;
      if (status === "live" && !request.agentId) throw new Error("That bot hasn't been built yet, so it can't go live.");
      return `Move ${request.businessName}'s bot request from ${request.status.replaceAll("_", " ")} to ${status.replaceAll("_", " ")}${status === "live" ? ", which switches their bot on" : ""}.`;
    },
    async run(ctx, args) {
      const request = await getAdminBotRequest(text(args, "requestId", { required: true, max: 100 })!);
      if (!request) throw new Error("Bot request not found.");
      const status = oneOf(args, "status", REQUEST_STATUSES, true)! as BotRequestStatus;
      if (status === "live") {
        if (!request.agentId) throw new Error("Build the bot before publishing it.");
        const agent = await getAgentById(request.agentId, request.workspaceId);
        if (!agent) throw new Error("Generated agent not found.");
        await upsertAgent({ ...agent, status: "active" }, request.workspaceId);
      }
      await updateBotRequest({ id: request.id, status, agentId: request.agentId, adminNotes: text(args, "note", { max: 2000 }) ?? request.adminNotes });
      await addAuditEvent(request.workspaceId, ctx.email, "bot_request.updated_by_assistant", { requestId: request.id, status });
      return { data: { requestId: request.id, status }, cards: [{ title: request.businessName, subtitle: status.replaceAll("_", " "), href: `/dashboard/admin/requests/${request.id}` }] };
    },
  },
  {
    name: "set_user_status",
    kind: "write",
    destructive: true,
    description: "Suspend or reactivate a client's team member (not the owner). Get userId from client_details.",
    parameters: {
      type: "object",
      properties: {
        workspaceId: { type: "string" },
        userId: { type: "string" },
        status: { type: "string", enum: ["active", "suspended"] },
      },
      required: ["workspaceId", "userId", "status"],
    },
    async describe(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const userId = text(args, "userId", { required: true, max: 100 });
      const user = (await listWorkspaceUsers(workspaceId)).find((u) => u.id === userId);
      if (!user) throw new Error("That person isn't an active member of this client.");
      if (user.role === "Owner") throw new Error("The owner can't be suspended.");
      const status = oneOf(args, "status", ["active", "suspended"] as const, true)!;
      return `${status === "suspended" ? "Suspend" : "Reactivate"} ${user.name} (${user.email}) at ${await getWorkspaceName(workspaceId)}.`;
    },
    async run(ctx, args) {
      const workspaceId = await scope(ctx, args);
      const userId = text(args, "userId", { required: true, max: 100 })!;
      const status = oneOf(args, "status", ["active", "suspended"] as const, true)!;
      await updateWorkspaceUser({ workspaceId, userId, status });
      await addAuditEvent(workspaceId, ctx.email, "user.status_changed_by_assistant", { userId, status });
      return { data: { userId, status }, cards: [{ title: "Team member updated", subtitle: status, href: "/dashboard/admin/clients" }] };
    },
  },
  {
    name: "set_bot_state",
    kind: "write",
    description: "Turn a client's bot on or off, or change its billing status or monthly price. Get agentId from the bots tool.",
    parameters: {
      type: "object",
      properties: {
        agentId: { type: "string" },
        status: { type: "string", enum: ["active", "paused", "draft"] },
        billingStatus: { type: "string", enum: [...BILLING] },
        monthlyPrice: { type: "number", minimum: 0 },
      },
      required: ["agentId"],
    },
    async describe(_ctx, args) {
      const bot = (await listAdminBots()).find((b) => b.id === text(args, "agentId", { required: true, max: 100 }));
      if (!bot) throw new Error("Bot not found.");
      const status = oneOf(args, "status", ["active", "paused", "draft"] as const) ?? bot.status;
      const billing = oneOf(args, "billingStatus", BILLING) ?? bot.billingStatus;
      const price = args.monthlyPrice === undefined ? bot.priceCents : Math.round(Number(args.monthlyPrice) * 100);
      return `Set ${bot.name} (${bot.workspaceName}) to ${status}, billing ${billing}, ${usd(price)} a month.`;
    },
    async run(ctx, args) {
      const bot = (await listAdminBots()).find((b) => b.id === text(args, "agentId", { required: true, max: 100 }));
      if (!bot) throw new Error("Bot not found.");
      const status = (oneOf(args, "status", ["active", "paused", "draft"] as const) ?? bot.status) as Agent["status"];
      const billingStatus = (oneOf(args, "billingStatus", BILLING) ?? bot.billingStatus) as BotBillingStatus;
      const priceCents = args.monthlyPrice === undefined ? bot.priceCents : Math.round(Number(args.monthlyPrice) * 100);
      if (!Number.isFinite(priceCents) || priceCents < 0 || priceCents > 100_000_000) throw new Error("Invalid monthly price.");
      await updateAdminAgentState({ agentId: bot.id, status, billingStatus, priceCents, paidThrough: bot.paidThrough });
      await addAuditEvent(bot.workspaceId, ctx.email, "bot.updated_by_assistant", { agentId: bot.id, status, billingStatus, priceCents });
      return { data: { agentId: bot.id, status, billingStatus, monthlyPrice: usd(priceCents) }, cards: [{ title: bot.name, subtitle: `${status} · ${billingStatus}`, href: "/dashboard/admin/bots" }] };
    },
  },
];

/** Give a business tool a workspaceId argument for the admin. */
function forAdmin(tool: AssistantTool): AssistantTool {
  return {
    ...tool,
    description: `${tool.description} (For one client: pass their workspaceId.)`,
    parameters: {
      ...tool.parameters,
      properties: { workspaceId: { type: "string", description: "The client's workspaceId from find_clients" }, ...tool.parameters.properties },
      required: ["workspaceId", ...(tool.parameters.required ?? [])],
    },
  };
}

export function toolsFor(ctx: AssistantContext): AssistantTool[] {
  const tools = ctx.mode === "admin"
    ? [...adminOnlyTools, ...businessTools.map(forAdmin), ...powerToolsFor(ctx), ...launchToolsFor(ctx), ...opsToolsFor(ctx)]
    : [...businessTools, ...powerToolsFor(ctx)];
  return ctx.supporting || ctx.embedded ? tools : [...tools, delegateTool(tools)];
}

export type { ToolResult };
