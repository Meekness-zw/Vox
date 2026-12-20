import { createHash } from "node:crypto";
import type postgres from "postgres";
import type { SessionPayload } from "../auth/session";
import { isValidBusinessSchedule, isValidTimezone } from "../business-schedule";
import { planIncludesBusinessAi } from "../entitlements";
import {
  day,
  decide,
  initialState,
  localTime,
  requestSchema,
  review,
  ReviewError,
  type Board,
  type Change,
  type Context,
  type History,
  type Quote,
  type State,
} from "./model";

export function pilotAvailable(session: SessionPayload) {
  return (
    process.env.AUVRYX_QUOTE_REVIEW === "on" &&
    !session.actingAsWorkspace &&
    (session.role === "Owner" || session.role === "Admin")
  );
}

function fingerprint(q: Quote, ctx: Context) {
  return createHash("sha256")
    .update(JSON.stringify([ctx.workspaceId, ctx.business, ctx.timezone, ctx.schedule, q]))
    .digest("hex");
}

const denied = () => new ReviewError("Quote review is unavailable for this account.");
const stale = () => new ReviewError("This record changed. Refresh to review the latest details.");

async function context(tx: postgres.TransactionSql, session: SessionPayload): Promise<Context> {
  const { workspaceId, userId } = session;
  const [w] = await tx`select w.name,w.plan,w.subscription_status,u.role
    from workspaces w join users u on u.workspace_id=w.id
    where w.id=${workspaceId} and u.id=${userId} and u.status='active'
      and u.role in ('Owner','Admin') for share of u,w`;
  if (!w || w.role !== session.role || !planIncludesBusinessAi(w.plan, w.subscription_status)) throw denied();
  const [profile] = await tx`select timezone,business_schedule,business_name from company_profiles
    where workspace_id=${workspaceId} for share`;
  const team = await tx<{ id: string; name: string }[]>`select id,name from users
    where workspace_id=${workspaceId} and status='active' and role in ('Owner','Admin') order by name limit 100`;
  const valid =
    profile && isValidTimezone(profile.timezone) && isValidBusinessSchedule(profile.business_schedule);
  return {
    workspaceId,
    userId,
    business: profile?.business_name || w.name,
    team: [...team],
    demo: false,
    timezone: valid ? profile.timezone : "UTC",
    schedule: valid ? profile.business_schedule : [],
  };
}

// Scope the document before any joins. Only a linked thread can supply a reply,
// payment or replacement signal. Never match by a customer's display name.
async function load(tx: postgres.TransactionSql, ctx: Context, id: string | null) {
  const rows = await tx`
    with docs as (
      select d.*,r.state,coalesce(nullif(d.contact_email,''), d.contact_phone,'') recipient,
        coalesce(r.state->'details'->>'eventDate',d.metadata->>'eventDate','') event_day
      from business_documents d left join quote_reviews r on r.workspace_id=d.workspace_id and r.document_id=d.id
      where d.workspace_id=${ctx.workspaceId} and d.type='quotation' and (${id}::text is null or d.id=${id})
      order by (r.state->'pending' is not null) desc,d.created_at desc,d.id limit 201
    )
    select d.id,d.number,d.contact_name,d.recipient,d.currency,d.total_cents,d.status,d.created_at,d.updated_at,
      d.event_day,d.due_date::text expiry,d.line_items->0->>'description' service,d.state,
      c.id thread,c.channel,c.state_version,d.conversation_id,
      greatest(d.created_at,c.last_message_at) last_contact,
      exists(select 1 from conversation_messages m where m.workspace_id=d.workspace_id
        and m.conversation_id=c.id and m.direction='inbound' and m.created_at>d.created_at) replied,
      exists(select 1 from client_invoices i where i.workspace_id=d.workspace_id and i.conversation_id=c.id
        and i.created_at>=d.created_at and i.status='paid') or
      exists(select 1 from business_documents b where b.workspace_id=d.workspace_id and b.conversation_id=c.id
        and b.created_at>=d.created_at and b.type in ('receipt','invoice') and b.status='paid') settled,
      exists(select 1 from business_documents b where b.workspace_id=d.workspace_id and b.conversation_id=c.id
        and b.type='quotation' and (b.created_at,b.id)>(d.created_at,d.id)) superseded,
      exists(select 1 from quote_reviews r join business_documents b on b.workspace_id=r.workspace_id and b.id=r.document_id
        where r.workspace_id=d.workspace_id and r.state->>'optOut'='true' and
        ((nullif(d.contact_email,'') is not null and lower(b.contact_email)=lower(d.contact_email))
        or (nullif(d.contact_phone,'') is not null and b.contact_phone=d.contact_phone))) opted_out,
      (select count(*)::int from appointments a where a.workspace_id=d.workspace_id and a.status='confirmed'
        and (a.starts_at at time zone ${ctx.timezone})::date::text=d.event_day) bookings,
      (select jsonb_agg(e order by e.seq desc) from
        (select seq,actor_id as actor,label,reference, floor(extract(epoch from created_at)*1000)::bigint as time
         from quote_review_events where workspace_id=d.workspace_id and document_id=d.id order by seq desc limit 30) e) history
    from docs d left join conversations c on c.workspace_id=d.workspace_id and c.id=d.conversation_id
    order by (d.state->'pending' is not null) desc,d.created_at desc,d.id`;
  const now = Date.now();
  const board: Board = {
    now,
    context: ctx,
    limited: rows.length > 200,
    rows: rows.slice(0, 200).map((r) => {
      const recipient = String(r.recipient).trim();
      const q: Quote = {
        id: r.id,
        number: r.number,
        customer: r.contact_name,
        amount: r.total_cents,
        currency: r.currency,
        service: r.service || "Quotation",
        recipient,
        contactKey: recipient.toLowerCase() || r.id,
        created: +new Date(r.created_at),
        updated: +new Date(r.updated_at),
        lastContact: +new Date(r.last_contact),
        source: r.channel || "Documents",
        thread: r.thread,
        threadVersion: String(r.state_version ?? ""),
        reply: r.replied,
        settled: r.settled,
        superseded: r.superseded,
        optedOut: r.opted_out,
        status: r.conversation_id && !r.thread ? "missing" : r.status,
        bookingCount: r.bookings,
        expiry: r.expiry || "",
        eventDate: /^\d{4}-\d{2}-\d{2}$/.test(r.event_day) ? r.event_day : "",
      };
      return review(q, r.state ?? initialState(q), ctx, fingerprint(q, ctx), now, r.history || []);
    }),
  };
  return board;
}

export async function readBoard(db: postgres.Sql | null, session: SessionPayload): Promise<Board> {
  if (!pilotAvailable(session)) throw denied();
  if (!db) {
    if (session.userId !== "u_demo" || session.workspaceId !== "ws_demo") throw denied();
    return sampleBoard();
  }
  return db.begin(async (tx) => load(tx, await context(tx, session), null));
}

export async function updateReview(db: postgres.Sql | null, session: SessionPayload, input: Change) {
  if (!db || !pilotAvailable(session)) throw denied();
  const parsed = requestSchema.safeParse(input);
  if (!parsed.success) throw new ReviewError("Check the review details and try again.");
  const { id, action, revision, snapshot } = parsed.data;
  if (session.role !== "Owner" && ["approve", "dispatch"].includes(action.type)) throw denied();
  await db.begin(async (tx) => {
    const ctx = await context(tx, session);
    const [doc] = await tx`select conversation_id from business_documents where id=${id}
      and workspace_id=${ctx.workspaceId} and type='quotation' for update`;
    if (!doc) throw denied();
    if (doc.conversation_id)
      await tx`select id from conversations where workspace_id=${ctx.workspaceId}
      and id=${doc.conversation_id} for share`;
    const board = await load(tx, ctx, id);
    const row = board.rows[0];
    if (!row || revision !== row.state.revision || (snapshot !== row.snapshot && action.type !== "dispatch"))
      throw stale();
    const { state, events } = decide(row, ctx, action, board.now);
    await tx`insert into quote_reviews(workspace_id,document_id,state)
      values (${ctx.workspaceId},${id},${tx.json(state)})
      on conflict(workspace_id,document_id) do update set state=excluded.state,updated_at=now()`;
    for (const event of events) {
      await tx`insert into quote_review_events(workspace_id,document_id,actor_id,label,reference,simulated)
        values (${ctx.workspaceId},${id},${ctx.userId},${event.label},${event.reference ?? null},
          ${action.type === "dispatch" && !!state.sent})`;
    }
  });
}

export function sampleBoard(): Board {
  const now = Date.now();
  const ctx: Context = {
    business: "Mupani Catering",
    workspaceId: "ws_demo",
    userId: "u_demo",
    timezone: "Africa/Harare",
    demo: true,
    team: [
      { id: "u_demo", name: "Demo User" },
      { id: "manager", name: "Tariro Moyo" },
    ],
    schedule: ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((name) => ({
      day: name,
      enabled: true,
      opens: "00:00",
      closes: "24:00",
    })),
  };
  const seeds = [
    ["Farai Ncube", "Wedding buffet · 120 guests", 3600, 4, 1, "WhatsApp"],
    ["Rudo Dube", "Breakfast meeting · 35 guests", 840, 3, 3, "Email"],
    ["Nyasha Moyo", "Garden lunch · 50 guests", 1250, 5, 4, "Phone"],
    ["Tendai Zhou", "Cocktail reception · 80 guests", 2400, 3, 5, "Website"],
    ["Martha Banda", "Office lunches · 24 guests", 480, 5, 2, "Email"],
    ["David Phiri", "Board dinner · 18 guests", 720, 4, 2, "Phone"],
  ] as const;
  return {
    now,
    context: ctx,
    limited: false,
    rows: seeds.map(([customer, service, amount, age, expiry, source], i) => {
      const created = now - age * day;
      const recipient = customer.split(" ")[0].toLowerCase() + "@example.test";
      const q: Quote = {
        id: `sample-${i}`,
        number: `QUO-${1048 - i}`,
        customer,
        service,
        amount: amount * 100,
        currency: "USD",
        created,
        updated: created,
        lastContact: created,
        source,
        recipient,
        contactKey: recipient,
        status: "sent",
        expiry: localTime(now + expiry * day, ctx.timezone).date,
        eventDate: localTime(now + (expiry + 8) * day, ctx.timezone).date,
        thread: null,
        threadVersion: "",
        reply: false,
        settled: false,
        superseded: false,
        optedOut: false,
        bookingCount: i === 3 ? 2 : 0,
      };
      const state: State = initialState(q);
      const snapshot = fingerprint(q, ctx);
      state.details.verified = true;
      state.details.capacity = !q.bookingCount;
      state.details.language = i === 2 ? "sn" : "en";
      state.verifiedVersion = snapshot;
      const history: History[] = [];
      if (i >= 4) {
        state.costs = { direct: i === 4 ? 4200 : 0, minutes: i === 4 ? 5 : 12 };
        if (i === 4) {
          state.sent = now - day * 2;
          state.reply = true;
          state.deposit = 24000;
          history.push(
            { actor: ctx.userId, label: "Deposit recorded · USD 240.00", time: now - day },
            { actor: ctx.userId, label: "Customer replied", time: now - day * 1.5 },
            { actor: ctx.userId, label: "Reminder simulated", time: state.sent },
          );
        } else {
          state.hold = "dismissed";
          history.push({ actor: ctx.userId, label: "Dismissed", time: now - day });
        }
      }
      return review(q, state, ctx, snapshot, now, history);
    }),
  };
}
