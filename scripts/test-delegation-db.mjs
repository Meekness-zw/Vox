// Run with tsx and PGlite from a temporary directory. See docs/delegation.md.
import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
async function test() {
  const pg = new PGlite();
  process.env.DATABASE_URL = "test";
  process.env.VOX_ADMIN_EMAILS = "admin@unit.invalid";
  function sql(strings, ...values) {
    if (!strings.raw) return { insert: strings };
    const params = [];
    const next = (p) => {
      params.push(p);
      return "$" + params.length;
    };
    const text = strings.reduce((s, v, i) => {
      if (!i) return v;
      const a = values[i - 1];
      return (
        s +
        (a?.insert
          ? "(" +
            Object.keys(a.insert[0]).join(",") +
            ") values " +
            a.insert
              .map((r) => "(" + Object.values(r).map(next).join(",") + ")")
              .join(",")
          : next(a)) +
        v
      );
    }, "");
    return pg.query(text, params).then((r) => r.rows);
  }
  globalThis.__voxSql = sql;
  const { SCHEMA } = await import(process.cwd() + "/src/lib/db/index.ts");
  await pg.exec(
    SCHEMA.slice(
      SCHEMA.indexOf("create table if not exists workspaces"),
      SCHEMA.indexOf("create table if not exists sms_messages"),
    ),
  );
  await pg.exec(
    SCHEMA.slice(
      SCHEMA.indexOf("create table if not exists assistant_jobs"),
      SCHEMA.indexOf(
        "on assistant_jobs (user_id, announced_at, created_at desc);",
      ),
    ) + "on assistant_jobs (user_id, announced_at, created_at desc);",
  );
  const d = await import(process.cwd() + "/src/lib/assistant/delegation.ts");
  await pg.exec(
    "insert into workspaces(id,name) values ('w','Workspace'); insert into users (id,workspace_id,email,password_hash,name) values ('u','w','admin@unit.invalid','unused','Test'); create table agents(id text,workspace_id text,status text); insert into agents values ('b','w','active')",
  );
  const ctx = { workspaceId: "w", agentId: "b" };
  const held = await d.customerAction(
    { name: "create_invoice", arguments: { contactName: "customer" } },
    ctx,
    2300,
  );
  assert(held.pendingApproval);
  await assert.rejects(
    d.customerAction(
      { name: "create_invoice", arguments: { contactName: "customer" } },
      ctx,
      2300,
    ),
    /already submitted/,
  );
  const [row] = await d.history("w", "u", true);
  assert.equal(row.payload.args.contactName, "customer");
  assert.equal((await d.history("w", "u")).length, 0);
  await d.executeStep(row.id, { workspace: "other", user: "u", manager: true });
  assert.equal((await d.history("w", "u", true))[0].state, "approval");
  await pg.exec(
    `insert into assistant_rules values ('w','customer','{"create_invoice":"never"}')`,
  );
  await d.executeStep(row.id, { workspace: "w", user: "u", manager: true });
  assert.equal((await d.history("w", "u", true))[0].state, "blocked");
  assert.deepEqual((await d.history("w", "u", true))[0].payload, {});
  await d.customerAction(
    { name: "create_business_document", arguments: { type: "quotation" } },
    ctx,
  );
  await sql`update assistant_steps set updated_at=now()-interval '8 days' where state='approval'`;
  await d.processDue();
  const expired = (await d.history("w", "u", true)).find(
    (s) => s.tool === "create_business_document",
  );
  assert.equal(expired.state, "cancelled");
  assert.deepEqual(expired.payload, {});
  const user = { workspaceId: "w", userId: "u", mode: "admin" };
  const step = { tool: "reminder", args: {}, summary: "time" };
  const auto = await d.automaticStep(user, step);
  assert.equal(auto.data.state, "succeeded");
  const [r] = await d.history("w", "u");
  await sql`update assistant_steps set state='queued',payload='{"tool":"reminder","args":{},"summary":"time"}' where id=${r.id}`;
  await sql`insert into assistant_steps (id,workspace_id,user_id,audience,assignment,position,title,tool,payload,summary,state)
 select 'two',workspace_id,user_id,audience,assignment,1,title,tool,payload,summary,'queued' from assistant_steps where id=${r.id}`;
  await d.executeStep("two");
  assert.equal((await d.history("w", "u"))[0].state, "queued");
  await Promise.all([d.processDue(), d.processDue()]);
  assert.deepEqual(
    (await d.history("w", "u")).map((r) => r.state),
    ["succeeded", "succeeded"],
  );
  await sql`update assistant_steps set state=case when position=0 then 'partial' else 'queued' end where user_id='u'`;
  await d.processDue();
  assert.equal(
    (await d.history("w", "u")).find((r) => r.id === "two").state,
    "blocked",
  );
  await pg.exec(
    "create table appointments(workspace_id text, starts_at timestamptz, status text); create table client_invoices(workspace_id text, status text, sent_at timestamptz);",
  );
  await pg.exec(
    `insert into assistant_rules values ('w','private','{"briefOwner":"u"}'),('w','bot:b','{"book_appointment":"never"}')`,
  );
  assert.equal((await d.customerRules("w", "b")).book_appointment, "never");
  await d.dailyBriefings();
  await d.dailyBriefings();
  const [brief] =
    await sql`select count(*)::int n from assistant_jobs where kind='briefing'`;
  assert(brief.n <= 1);
  await d.logConfirmed(user, "failure", "system_change", "Update", {
    status: 403,
    ok: false,
  });
  assert.equal(
    (await d.history("w", "u")).find((r) => r.id === "failure").state,
    "failed",
  );
  const [reminders] =
    await sql`select count(*)::int n from assistant_jobs where kind='reminder'`;
  assert.equal(reminders.n, 2);
  await sql`update users set status='inactive' where id='u'`;
  const blocked = await d.automaticStep(user, {
    ...step,
    summary: "After deactivation",
  });
  assert.equal(blocked.data.state, "blocked");
  console.log("Queue integration passed");
  await pg.close();
}
test().catch((e) => {
  console.error(e);
  process.exit(1);
});
