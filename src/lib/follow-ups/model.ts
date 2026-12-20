import { z } from "zod";

const hour = 3600000;
export const day = 24 * hour;
const money = z.number().int().nonnegative().max(2147483647);
const date = z.iso.date();
const details = z.strictObject({
  eventDate: date.or(z.literal("")),
  expiry: date,
  verified: z.boolean(),
  capacity: z.boolean(),
  language: z.enum(["en", "sn"]),
  delay: z.number().int().min(1).max(168),
});

export const decision = z.discriminatedUnion("type", [
  z.strictObject({ type: z.literal("edit"), details }),
  z.strictObject({ type: z.literal("approve"), message: z.string().min(1).max(1000) }),
  z.strictObject({ type: z.literal("dispatch"), reference: z.string().uuid() }),
  z.strictObject({ type: z.literal("handoff"), member: z.string().min(1).max(150) }),
  z.strictObject({ type: z.literal("deposit"), amount: money.positive() }),
  z.strictObject({ type: z.literal("refund"), amount: money.positive() }),
  z.strictObject({ type: z.literal("costs"), direct: money, minutes: z.number().int().min(0).max(10080) }),
  z.strictObject({
    type: z.enum([
      "snooze",
      "dismiss",
      "reopen",
      "cancel",
      "reply",
      "decline",
      "optOut",
      "completed",
      "cancelled",
      "complaint",
    ]),
  }),
]);
export const requestSchema = z.strictObject({
  id: z.string().min(1).max(150),
  revision: z.number().int().nonnegative(),
  snapshot: z.string().length(64),
  action: decision,
});
export type Decision = z.infer<typeof decision>;
export type Change = z.infer<typeof requestSchema>;

export type Schedule = { day: string; enabled: boolean; opens: string; closes: string }[];
export type Context = {
  business: string;
  workspaceId: string;
  userId: string;
  timezone: string;
  schedule: Schedule;
  team: { id: string; name: string }[];
  demo: boolean;
};

export type Quote = {
  id: string;
  number: string;
  customer: string;
  recipient: string;
  service: string;
  amount: number;
  currency: string;
  created: number;
  updated: number;
  lastContact: number;
  status: string;
  expiry: string;
  eventDate: string;
  source: string;
  thread: string | null;
  threadVersion: string;
  reply: boolean;
  settled: boolean;
  superseded: boolean;
  optedOut: boolean;
  bookingCount: number;
  contactKey: string;
};

export type Approval = {
  reference: string;
  by: string;
  snapshot: string;
  message: string;
  until: number;
};
export type History = { time: number; actor: string; label: string; reference?: string };
export type State = {
  revision: number;
  details: z.infer<typeof details>;
  verifiedVersion?: string;
  hold?: "dismissed" | "handoff";
  member?: string;
  snoozedUntil?: number;
  pending?: Approval;
  sent?: number;
  deposit?: number;
  refunded?: number;
  reply?: boolean;
  decline?: boolean;
  optOut?: boolean;
  completed?: boolean;
  cancelled?: boolean;
  complaint?: boolean;
  costs?: { direct: number; minutes: number };
};
export type Row = {
  quote: Quote;
  state: State;
  snapshot: string;
  history: History[];
  stage: "ready" | "queued" | "hold" | "closed";
  reason: string;
  message: string;
  canDispatch: boolean;
};
export type Board = { context: Context; rows: Row[]; now: number; limited: boolean };

export function initialState(q: Quote): State {
  return {
    revision: 0,
    details: {
      eventDate: q.eventDate,
      expiry: q.expiry,
      verified: false,
      capacity: false,
      language: "en",
      delay: 48,
    },
  };
}

export function localTime(time: number, timeZone: string) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-GB", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      weekday: "long",
      hour: "2-digit",
      minute: "2-digit",
      hourCycle: "h23",
    })
      .formatToParts(time)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    weekday: parts.weekday,
    time: `${parts.hour}:${parts.minute}`,
  };
}

export function price(cents: number, currency: string) {
  return `${currency} ${(cents / 100).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

function draft(q: Quote, s: State, ctx: Context) {
  const total = price(q.amount, q.currency);
  return s.details.language === "sn"
    ? `Mhoroi ${q.customer}, tiri ve${ctx.business}. Tinoda kuziva kana muine mibvunzo pamusoro pemutengo watakakutumirai (${q.number}, ${total}). Tinogona kukubatsirai here?`
    : `Hi ${q.customer}, this is ${ctx.business}. Did you have any questions about quote ${q.number} for ${total}? We’d be happy to talk through the details.`;
}

function status(
  q: Quote,
  s: State,
  ctx: Context,
  snapshot: string,
  now: number,
): Pick<Row, "stage" | "reason"> {
  const closed = (reason: string) => ({ stage: "closed" as const, reason });
  const hold = (reason: string) => ({ stage: "hold" as const, reason });
  const { expiry, eventDate, delay, capacity, verified } = s.details;
  const local = localTime(now, ctx.timezone);
  if (s.optOut || q.optedOut) return closed("Opted out");
  if (s.cancelled) return closed("Job cancelled");
  if (s.completed) return closed("Job completed");
  if (s.refunded) return closed("Refund recorded");
  if (s.deposit) return closed("Deposit recorded");
  if (s.decline) return closed("Quote declined");
  if (s.complaint) return closed("Complaint recorded");
  if (q.settled || !["issued", "sent"].includes(q.status)) return closed("Quote no longer open");
  if (q.superseded) return closed("Newer quote in this conversation");
  if (q.reply || s.reply) return closed("Customer replied");
  if (s.sent) return closed("Reminder simulated");
  if (s.hold === "dismissed") return closed("Dismissed");
  if (s.hold === "handoff") return hold("With a team member");
  if (expiry && expiry < local.date) return closed("Quote expired");
  if (eventDate && eventDate < local.date) return closed("Event has passed");
  if (now - q.updated > 30 * day) return hold("Quote is over 30 days old. Reissue before following up.");
  if (
    !q.customer.trim() ||
    !/^[A-Z]{3}$/.test(q.currency) ||
    q.amount <= 0 ||
    !(/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(q.recipient) || /^\+[1-9]\d{6,14}$/.test(q.recipient))
  ) {
    return hold("Reissue with a valid recipient, currency and total");
  }
  if (!expiry || !verified || !capacity || s.verifiedVersion !== snapshot)
    return hold("Check recipient, expiry and capacity");
  if (s.snoozedUntil && s.snoozedUntil > now) return hold("Snoozed for 24 hours");
  const remaining = q.lastContact + delay * hour - now;
  if (remaining > 0) return hold(`Waiting ${Math.ceil(remaining / hour)}h since last contact`);
  const hours = ctx.schedule.find((d) => d.day === local.weekday);
  if (!hours) return hold("Set business hours in your company profile");
  if (!hours.enabled || local.time < hours.opens || local.time >= hours.closes)
    return hold("Outside business hours");
  return { stage: "ready", reason: `${Math.floor((now - q.lastContact) / hour)}h since last contact` };
}

export function review(
  q: Quote,
  s: State,
  ctx: Context,
  snapshot: string,
  now: number,
  history: History[],
): Row {
  const gate = status(q, s, ctx, snapshot, now);
  const message = draft(q, s, ctx);
  if (s.pending) {
    const invalid =
      gate.stage !== "ready"
        ? gate.reason
        : s.pending.until <= now
          ? "Approval expired"
          : s.pending.snapshot !== snapshot || s.pending.message !== message
            ? "Quote changed"
            : s.pending.by !== ctx.userId
              ? "Different approver"
              : "";
    return {
      quote: q,
      state: s,
      snapshot,
      history,
      message,
      canDispatch: !invalid,
      stage: "queued",
      reason: invalid || "Ready to simulate",
    };
  }
  return { quote: q, state: s, snapshot, history, message, canDispatch: false, ...gate };
}

export class ReviewError extends Error {}

export function decide(row: Row, ctx: Context, action: Decision, now: number) {
  const q = row.quote;
  const s = { ...row.state, revision: row.state.revision + 1 };
  const events: History[] = [];
  const log = (label: string, reference?: string) =>
    events.push({ time: now, actor: ctx.userId, label, reference });
  const reject = (message: string): never => {
    throw new ReviewError(message);
  };
  const current = review(q, row.state, ctx, row.snapshot, now, row.history);
  const pending = s.pending;
  if (action.type === "dispatch") {
    if (!pending || action.reference !== pending.reference)
      throw new ReviewError("This approval is no longer available.");
    if (current.canDispatch) {
      s.sent = now;
      log("Simulated once. No customer contacted.", pending.reference);
    } else log(`Reminder cancelled · ${current.reason}`, pending.reference);
    delete s.pending;
    return { state: s, events };
  }
  if (action.type === "approve") {
    if (current.stage !== "ready" || current.message !== action.message)
      reject("Review the latest quote and message first.");
    s.pending = {
      reference: crypto.randomUUID(),
      by: ctx.userId,
      snapshot: row.snapshot,
      message: current.message,
      until: now + 15 * 60000,
    };
    log("Approved for simulation", s.pending.reference);
    return { state: s, events };
  }
  if (pending) {
    log("Reminder cancelled", pending.reference);
    delete s.pending;
  }
  switch (action.type) {
    case "cancel":
      if (!pending) reject("No reminder to cancel.");
      break;
    case "edit":
      if (q.expiry && action.details.expiry > q.expiry) reject("The original expiry cannot be extended.");
      s.details = action.details;
      s.verifiedVersion = row.snapshot;
      log(
        !ctx.demo && action.details.eventDate !== q.eventDate
          ? "Event date changed. Recheck capacity for the new date."
          : "Review details updated",
      );
      break;
    case "snooze":
      s.snoozedUntil = now + day;
      log("Snoozed for 24 hours");
      break;
    case "dismiss":
      s.hold = "dismissed";
      log("Dismissed");
      break;
    case "reopen":
      delete s.hold;
      delete s.member;
      delete s.snoozedUntil;
      log("Returned to review");
      break;
    case "handoff": {
      if (current.stage === "closed") reject("This quote is closed.");
      const member = ctx.team.find((m) => m.id === action.member && m.id !== ctx.userId);
      if (!member) throw new ReviewError("Choose an active manager.");
      s.member = member.id;
      s.hold = "handoff";
      log(`Handed to ${member.name}`);
      break;
    }
    case "deposit":
      if (
        s.deposit ||
        action.amount > q.amount ||
        s.decline ||
        s.cancelled ||
        q.settled ||
        ["paid", "void"].includes(q.status)
      )
        reject("Check the deposit and quote status.");
      s.deposit = action.amount;
      log(`Deposit recorded · ${price(action.amount, q.currency)}`);
      break;
    case "refund":
      if (action.amount > (s.deposit ?? 0) - (s.refunded ?? 0)) reject("Refund exceeds the remaining deposit.");
      s.refunded = (s.refunded ?? 0) + action.amount;
      log(`Refund recorded · ${price(action.amount, q.currency)}`);
      break;
    case "costs":
      s.costs = { direct: action.direct, minutes: action.minutes };
      log("Costs and staff time updated");
      break;
    default: {
      const labels = {
        reply: "Customer replied",
        decline: "Quote declined",
        optOut: "Opted out",
        completed: "Job completed",
        cancelled: "Job cancelled",
        complaint: "Complaint recorded",
      };
      if (
        s[action.type] ||
        (action.type === "completed" && (s.cancelled || s.decline)) ||
        (action.type === "cancelled" && s.completed) ||
        (action.type === "decline" && (s.deposit || s.completed))
      )
        reject("This outcome conflicts with the record.");
      s[action.type] = true;
      log(labels[action.type]);
    }
  }
  return { state: s, events };
}
