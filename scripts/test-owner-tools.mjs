// No .env, live DB, AI, Stripe or messaging credentials used.
import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { PGlite } from "@electric-sql/pglite";

delete process.env.DATABASE_URL;
process.env.STRIPE_PRICE_GROWTH = "price_growth";
process.env.AUVRYX_QUOTE_REVIEW = "on";

const root = new URL("../src/", import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === "@/lib/db") return next(root + "lib/db/index.ts", context);
    if (specifier.startsWith("@/")) return next(root + specifier.slice(2) + ".ts", context);
    if (context.parentURL?.startsWith(root) && /^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier))
      return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});
const { SCHEMA } = await import("../src/lib/db/index.ts");
const { computeKpis } = await import("../src/lib/analytics.ts");
const records = ["booked", "transferred", "answered", "lead"].map((outcome) => ({
  outcome,
  channel: "chat",
  sentiment: "neutral",
  duration_sec: 0,
}));
assert.equal(computeKpis(records).conversionRate, 25);
assert.equal(computeKpis([]).conversionRate, 0);
const { claimInvitation } = await import("../src/lib/repository.ts");
const { limitedBody } = await import("../src/lib/api-security.ts");
const request = (body) => new Request("https://example.test", { method: "POST", body });
assert.equal(await limitedBody(request("1234"), 3), null);
assert.equal((await limitedBody(request("1234"), 4)).toString(), "1234");
const { readBoard, updateReview, sampleBoard } = await import("../src/lib/follow-ups/store.ts");
const { day, decide, review, price } = await import("../src/lib/follow-ups/model.ts");
const { weekly, summary } = await import("../src/lib/follow-ups/report.ts");
const { reconcileBilling, stripeClient, paidCheckout, startCheckout } = await import("../src/lib/billing.ts");

const sample = sampleBoard();
assert.equal(summary(sample).ready.length, 3);
assert.equal(weekly(sample).assisted.converted, 1);
assert.equal(weekly(sample).usual.converted, 0);
assert.equal(weekly({ ...sample, rows: [...sample.rows, ...sample.rows] }).assisted.converted, 1);
assert.equal(price(10350, "USD"), "USD 103.50");
const first = sample.rows[0];
const ctx = sample.context;
const gate = (quote, state, context = ctx, now = sample.now) =>
  review({ ...first.quote, ...quote }, { ...first.state, ...state }, context, first.snapshot, now, []);
for (const patch of [
  { optedOut: true },
  { settled: true },
  { reply: true },
  { superseded: true },
  { status: "paid" },
  { recipient: "unknown" },
  { updated: sample.now - 31 * day },
  { lastContact: sample.now },
]) {
  assert.notEqual(gate(patch).stage, "ready");
}
for (const patch of [
  { verified: false },
  { capacity: false },
  { expiry: "2020-01-01" },
  { eventDate: "2020-01-01" },
])
  assert.notEqual(gate({}, { details: { ...first.state.details, ...patch } }).stage, "ready");
assert.equal(gate({}, {}, { ...ctx, schedule: [] }).stage, "hold");
const at = Date.parse("2026-12-21T07:00Z");
const business = { ...ctx, schedule: [{ day: "Monday", enabled: true, opens: "09:00", closes: "10:00" }] };
const local = { updated: at - 3 * day, lastContact: at - 3 * day };
const valid = { details: { ...first.state.details, expiry: "2027-01-01", eventDate: "" } };
assert.equal(gate(local, valid, business, at).stage, "ready");
assert.equal(gate(local, valid, business, at + 3600000).stage, "hold");
const approval = { type: "approve", message: first.message };
const allowed = decide(first, ctx, approval, sample.now).state;
const dispatch = { type: "dispatch", reference: allowed.pending.reference };
assert.throws(() => decide(first, ctx, { ...approval, message: "Discount approved" }, sample.now));
for (const stale of [
  gate({ reply: true }, allowed),
  gate({}, { ...allowed, pending: { ...allowed.pending, until: sample.now } }),
  gate({}, { ...allowed, pending: { ...allowed.pending, by: "other" } }),
  { ...gate({}, allowed), snapshot: "edited" },
]) {
  const result = decide(stale, ctx, dispatch, sample.now);
  assert.ok(!result.state.sent && !result.state.pending);
}
assert.equal(
  decide(gate({}, allowed), ctx, { type: "edit", details: allowed.details }, sample.now).state.pending,
  undefined,
);
assert.equal(decide(first, ctx, { type: "snooze" }, sample.now).state.snoozedUntil, sample.now + day);
assert.throws(() => decide(first, ctx, { type: "handoff", member: "foreign" }, sample.now));
assert.throws(() => decide(first, ctx, { type: "refund", amount: 500 }, sample.now));

// Run the application queries and constraints in an isolated PostgreSQL instance.
// Vector search isn't used here. PGlite runs transactions serially.
const pg = new PGlite();
const db = {
  begin: (work) =>
    pg.transaction((tx) => {
      async function tag(strings, ...values) {
        const query = strings.reduce((text, part, i) => text + (i ? "$" + i : "") + part, "");
        return (await tx.query(query, values)).rows;
      }
      tag.json = (value) => JSON.stringify(value);
      return work(tag);
    }),
};
const query = async (sql, values) => (await pg.query(sql, values)).rows;
const count = async (table) => (await query(`select count(*)::int as n from ${table}`))[0].n;
const schema = SCHEMA.replace("create extension if not exists vector;", "")
  .replace("embedding vector(1536)", "embedding real[]")
  .replace(/^create index if not exists knowledge_chunks_vec_idx.*$/m, "");
try {
  await pg.exec(schema);
  await pg.exec(schema);
  await pg.exec(`
    insert into workspaces(id,name,plan,subscription_status) values ('a','Atlas','growth','active'),('b','Birch','pro','active'),('p','Pending','free','free');
    insert into users(id,workspace_id,email,name,password_hash,role) values
      ('owner','a','owner@example.test','Owner','x','Owner'),('admin','a','manager@example.test','Manager','x','Admin'),
      ('staff','a','staff@example.test','Staff','x','Agent'),('other','b','other@example.test','Other','x','Owner');
    insert into business_documents(id,workspace_id,type,number,status,contact_name,contact_email,total_cents,due_date,created_at,updated_at) values
      ('a1','a','quotation','Q1','issued','Amy','amy@example.test',10000,current_date+7,now()-interval '4 days',now()-interval '4 days'),
      ('a2','a','quotation','Q2','issued','Ben','ben@example.test',20000,current_date+7,now()-interval '3 days',now()-interval '3 days'),
      ('b1','b','quotation','Q1','issued','Chris','chris@example.test',50000,current_date+1,now(),now());
  `);
  const schedule = ctx.schedule.map((d) => ({ ...d, closes: "23:59" }));
  // Keep wall-clock checks deterministic, including during the last minute of a day.
  const timezone = new Date().getUTCHours() === 23 ? "Africa/Harare" : "UTC";
  await query(
    `insert into company_profiles(workspace_id,business_name,industry,description,services,business_hours,languages,tone,escalation,timezone,business_schedule)
    values ('a','Atlas','','','','','','','',$1,$2::jsonb)`,
    [timezone, JSON.stringify(schedule)],
  );
  const owner = { workspaceId: "a", userId: "owner", role: "Owner" };
  const other = { workspaceId: "b", userId: "other", role: "Owner" };
  const get = async (id) => (await readBoard(db, owner)).rows.find((r) => r.quote.id === id);
  const input = (r, action) => ({ id: r.quote.id, revision: r.state.revision, snapshot: r.snapshot, action });
  const change = (r, action, user = owner) => updateReview(db, user, input(r, action));
  const verify = (r) =>
    change(r, { type: "edit", details: { ...r.state.details, verified: true, capacity: true } });
  const approve = (r) => change(r, { type: "approve", message: r.message });
  const simulate = (r) => change(r, { type: "dispatch", reference: r.state.pending.reference });
  const r = await get("a1");
  assert.equal(r.stage, "hold");
  assert.deepEqual(
    (await readBoard(db, other)).rows.map((r) => r.quote.id),
    ["b1"],
  );
  for (const actor of [
    { ...owner, userId: "staff" },
    { ...owner, role: "Agent", userId: "staff" },
    { ...owner, actingAsWorkspace: true },
    { ...owner, userId: "other" },
  ]) {
    await assert.rejects(readBoard(db, actor));
    await assert.rejects(change(r, { type: "dismiss" }, actor));
  }
  await assert.rejects(change(r, { type: "dismiss" }, other));
  await assert.rejects(change(r, { type: "approve", message: r.message, workspaceId: "b" }));
  process.env.AUVRYX_QUOTE_REVIEW = "off";
  await assert.rejects(readBoard(db, owner));
  await assert.rejects(verify(r));
  process.env.AUVRYX_QUOTE_REVIEW = "on";
  assert.equal(await count("quote_reviews"), 0);
  assert.equal(await count("quote_review_events"), 0);

  await verify(r);
  const ready = await get("a1");
  assert.equal(ready.stage, "ready");
  await assert.rejects(
    change(ready, { type: "approve", message: ready.message }, { ...owner, userId: "admin", role: "Admin" }),
  );
  await approve(ready);
  const queued = await get("a1");
  await change(queued, { type: "deposit", amount: 2000 });
  await assert.rejects(simulate(queued));
  const deposited = await get("a1");
  assert.equal(deposited.state.pending, undefined);
  assert.equal(deposited.state.sent, undefined);
  assert.ok(deposited.history.some((e) => e.label.includes("cancelled")));
  await change(deposited, { type: "refund", amount: 500 });
  await assert.rejects(change(await get("a1"), { type: "refund", amount: 1600 }));
  assert.equal(summary(await readBoard(db, owner)).net, "USD 15.00");
  await verify(await get("a2"));
  await approve(await get("a2"));
  const before = await get("a2");
  await pg.exec("update users set status='suspended' where id='owner'");
  await assert.rejects(simulate(before));
  await assert.rejects(readBoard(db, owner));
  await pg.exec(
    "update users set status='active' where id='owner'; update workspaces set plan='starter' where id='a'",
  );
  await assert.rejects(simulate(before));
  await pg.exec(
    "update workspaces set plan='growth' where id='a'; update business_documents set total_cents=22000 where id='a2'",
  );
  await simulate(before);
  assert.equal((await get("a2")).state.sent, undefined);
  await verify(await get("a2"));
  await approve(await get("a2"));
  const second = await get("a2");
  const results = await Promise.allSettled([simulate(second), simulate(second)]);
  assert.equal(results.filter((r) => r.status === "fulfilled").length, 1);
  assert.equal((await query("select * from quote_review_events where simulated")).length, 1);
  assert.ok((await get("a2")).state.sent);
  assert.equal(await count("sms_messages"), 0);
  assert.equal(await count("conversation_messages"), 0);
  assert.equal(await count("journal_entries"), 0);
  await pg.exec(`
    insert into agents(id,workspace_id,name,type,status,language,personality,system_prompt,greeting,business_hours,escalation)
      values ('agent','a','Reception','chat','active','English','','','','','');
    insert into conversations(id,workspace_id,agent_id,channel,contact,started_at,sentiment,outcome,summary)
      values ('thread','a','agent','chat','Cara',now()-interval '5 days','neutral','lead','');
    insert into business_documents(id,workspace_id,type,number,status,contact_name,contact_email,total_cents,
      due_date,created_at,updated_at,conversation_id) values
      ('a3','a','quotation','Q3','sent','Cara','cara@example.test',25000,current_date+7,
        now()-interval '3 days',now()-interval '3 days','thread'),
      ('a4','a','quotation','Q4','sent','Cara','cara@example.test',25000,current_date+7,
        now()-interval '3 days',now()-interval '3 days',null);`);
  await verify(await get("a3"));
  // A new thread defaults last_message_at to now even with an older started_at.
  await assert.rejects(approve(await get("a3")));
  await pg.exec("update conversations set last_message_at=started_at where id='thread'");
  await verify(await get("a3"));
  await approve(await get("a3"));
  const waiting = await get("a3");
  await pg.exec(`insert into conversation_messages(id,workspace_id,conversation_id,channel,direction,author_type,body)
    values ('msg','a','thread','chat','inbound','customer','Yes please')`);
  await simulate(waiting);
  const replied = await get("a3");
  assert.equal(replied.reason, "Customer replied");
  assert.equal(replied.state.pending, undefined);
  assert.equal(replied.state.sent, undefined);
  await verify(await get("a4"));
  await approve(await get("a4"));
  const beforeOptOut = await get("a4");
  await change(replied, { type: "optOut" });
  await simulate(beforeOptOut);
  assert.equal((await get("a4")).reason, "Opted out");
  assert.equal((await query("select * from quote_review_events where simulated")).length, 1);
  assert.equal(await count("conversation_messages"), 1);
  console.log(
    "Owner queue, tenant isolation, reply, opt-out, approval cancellation, replay and outcome checks passed.",
  );

  await pg.exec(`insert into team_invitations(id,workspace_id,email,role,token_hash,invited_by,expires_at)
    values ('invite','a','new@example.test','Agent','current','owner',now()+interval '1 day'),
      ('old','a','old@example.test','Agent','old','owner',now()-interval '1 day'),
      ('revoked','a','gone@example.test','Agent','revoked','owner',now()+interval '1 day');
    update team_invitations set revoked_at=now() where id='revoked'`);
  const claim = (id, token) => db.begin((tx) => claimInvitation(tx, id, token));
  await assert.rejects(claim("old", "old"));
  await assert.rejects(claim("revoked", "revoked"));
  await assert.rejects(claim("invite", "rotated"));
  assert.equal(await claim("invite", "current"), "Agent");
  await assert.rejects(claim("invite", "current"));
  console.log("Expired, revoked, rotated and single-use invitation checks passed.");
  await billingTests();
} catch (e) {
  console.error(e.message, e.position, e.stack?.split("\n").slice(1, 7).join("\n"));
  process.exitCode = 1;
} finally {
  await pg.close();
}

async function billingTests() {
  const order = {
    id: "order",
    workspace_id: "p",
    plan: "growth",
    price_id: "price_growth",
    amount_cents: 43900,
    currency: "usd",
    live: false,
    session_id: "cs_example",
  };
  const monthly = {
    id: order.price_id,
    currency: "usd",
    unit_amount: 43900,
    livemode: false,
    recurring: { interval: "month", interval_count: 1 },
  };
  const open = { id: "cs_open", status: "open", url: "https://example.test/checkout", livemode: false };
  let creates = 0;
  const stripe = {
    prices: { retrieve: async () => ({ ...monthly, active: true }) },
    checkout: {
      sessions: {
        create: async () => {
          creates++;
          return open;
        },
        retrieve: async () => open,
      },
    },
  };
  const input = {
    workspaceId: "a",
    userId: "owner",
    amount: 43900,
    plan: "growth",
    priceId: monthly.id,
    live: false,
    billingUrl: "https://example.test/billing",
    email: "owner@example.test",
  };
  assert.equal((await startCheckout(db, stripe, { ...input, userId: "other" })).status, 403);
  assert.equal((await startCheckout(db, stripe, { ...input, userId: "staff" })).status, 403);
  assert.equal((await startCheckout(db, stripe, { ...input, botRequestId: "foreign" })).status, 404);
  assert.equal(await count("billing_orders"), 0);
  await Promise.all([startCheckout(db, stripe, input), startCheckout(db, stripe, input)]);
  assert.equal(creates, 1);
  assert.equal(await count("billing_orders"), 1);
  open.status = "complete";
  assert.equal((await startCheckout(db, stripe, input)).status, 409);

  const checkout = {
    id: order.session_id,
    status: "complete",
    mode: "subscription",
    payment_status: "paid",
    livemode: false,
    amount_total: 43900,
    amount_subtotal: 43900,
    currency: "usd",
    subscription: "sub_example",
    client_reference_id: "p",
    customer: "cus_example",
    invoice: "inv_1",
    metadata: { workspace_id: "p", plan_id: "growth", order_id: order.id },
    line_items: { data: [{ quantity: 1, price: monthly }], has_more: false },
  };
  assert.equal(paidCheckout(order, checkout), true);
  for (const bad of [
    { payment_status: "unpaid" },
    { amount_total: 200 },
    { client_reference_id: "b" },
    { metadata: {} },
    { currency: "zar" },
    { livemode: true },
    { subscription: null },
  ]) {
    assert.equal(paidCheckout(order, { ...checkout, ...bad }), false);
  }
  const sdk = stripeClient("sk_test_fictional");
  const payload = JSON.stringify({ id: "evt_example", data: { object: { id: "cs_example" } } });
  const secret = "test-signing-key";
  const header = sdk.webhooks.generateTestHeaderString({ payload, secret });
  assert.equal(sdk.webhooks.constructEvent(Buffer.from(payload), header, secret).id, "evt_example");
  assert.throws(() => sdk.webhooks.constructEvent(Buffer.from(payload + " "), header, secret));
  assert.throws(() =>
    sdk.webhooks.constructEvent(
      Buffer.from(payload),
      sdk.webhooks.generateTestHeaderString({ payload, secret, timestamp: 1 }),
      secret,
    ),
  );
  const end = Math.floor(Date.now() / 1000) + 28 * 86400;
  const invoice = {
    id: "inv_1",
    customer: checkout.customer,
    status: "paid",
    livemode: false,
    currency: "usd",
    amount_paid: 43900,
    subtotal: 43900,
    total: 43900,
    amount_remaining: 0,
    parent: { subscription_details: { subscription: checkout.subscription } },
    lines: { data: [{ pricing: { price_details: { price: monthly.id } }, period: { end } }] },
  };
  const sub = {
    id: checkout.subscription,
    customer: checkout.customer,
    livemode: false,
    status: "active",
    latest_invoice: invoice,
    metadata: checkout.metadata,
    items: { data: [{ quantity: 1, price: monthly, current_period_end: end }] },
  };
  const mock = {
    checkout: { sessions: { retrieve: async () => checkout } },
    subscriptions: { retrieve: async () => sub },
  };
  const event = {
    id: "evt_1",
    type: "checkout.session.completed",
    livemode: false,
    data: { object: { id: checkout.id } },
  };
  const state = async () =>
    (await query("select subscription_status from workspaces where id='p'"))[0].subscription_status;
  await pg.exec(`insert into billing_orders(id,workspace_id,actor_id,plan,price_id,amount_cents,live,session_id)
    values ('order','p','owner','growth','price_growth',43900,false,'cs_example')`);
  checkout.payment_status = "unpaid";
  await reconcileBilling(db, mock, event);
  assert.equal(await state(), "free");
  checkout.payment_status = "paid";
  event.id = "evt_2";
  event.type = "checkout.session.async_payment_succeeded";
  await assert.rejects(
    reconcileBilling(
      db,
      {
        ...mock,
        subscriptions: {
          retrieve: async () => {
            throw Error("outage");
          },
        },
      },
      event,
    ),
  );
  assert.equal(await state(), "free");
  assert.equal(await count("billing_grants"), 0);
  await Promise.all([reconcileBilling(db, mock, event), reconcileBilling(db, mock, event)]);
  assert.equal(await state(), "active");
  assert.equal(await count("billing_grants"), 1);
  invoice.id = "inv_2";
  invoice.lines.data[0].period.end = sub.items.data[0].current_period_end += 28 * 86400;
  const renewal = { id: "evt_3", type: "invoice.paid", livemode: false, data: { object: invoice } };
  await reconcileBilling(db, mock, renewal);
  await reconcileBilling(db, mock, { ...renewal, id: "evt_4", type: "invoice.payment_failed" });
  assert.equal(await count("billing_grants"), 2);
  assert.equal(await state(), "active");
  sub.status = "canceled";
  await reconcileBilling(db, mock, { ...renewal, id: "evt_5" });
  assert.equal(await state(), "cancelled");
  console.log(
    "Stripe signature, wrong totals, delayed payment, outage, duplicate, renewal and cancellation checks passed.",
  );
}
