import type postgres from "postgres";

type Tx = postgres.TransactionSql;

/**
 * Two accounts for one business become one. Everything in `from` (people,
 * bots, conversations, invoices, knowledge…) moves into `into`, which keeps
 * its own plan, name and settings. People keep their email and password and
 * land in the merged account next time they sign in.
 */
export type MergeResult = {
  into: string;
  from: string;
  people: { email: string; role: string }[];
  moved: Record<string, number>;
  /** Settings the account being kept already had, so the other copy wasn't used. */
  keptExisting: string[];
};

const PAID = ["active", "trialing", "past_due"];

/** What is in an account, for telling which is which before merging. */
export async function accountContents(tx: Tx, workspaceId: string) {
  const [w] = await tx`
    select w.id, w.name, w.plan, w.subscription_status, w.stripe_subscription_id, w.created_at,
      (select count(*)::int from agents where workspace_id = w.id) as bots,
      (select count(*)::int from conversations where workspace_id = w.id) as conversations,
      coalesce((select json_agg(json_build_object('email', email, 'role', role, 'status', status)) from users where workspace_id = w.id), '[]'::json) as people
    from workspaces w where w.id = ${workspaceId}`;
  if (!w) throw new Error("I can't find that account. Use find_clients or duplicate_accounts for the workspaceId.");
  return {
    id: String(w.id), name: String(w.name), plan: String(w.plan), status: String(w.subscription_status),
    subscription: w.stripe_subscription_id as string | null,
    bots: Number(w.bots), conversations: Number(w.conversations),
    people: w.people as { email: string; role: string; status: string }[],
  };
}

export async function checkMerge(tx: Tx, from: string, into: string) {
  if (from === into) throw new Error("Those are the same account.");
  const source = await accountContents(tx, from);
  const target = await accountContents(tx, into);
  if (source.subscription && PAID.includes(source.status)) {
    throw new Error(`${source.name} has its own running subscription, which would keep charging them. Merge the other way round, or cancel that subscription first.`);
  }
  return { source, target };
}

export async function mergeAccounts(tx: Tx, opts: { from: string; into: string; by: string }): Promise<MergeResult> {
  const { from, into } = opts;
  await tx`select id from workspaces where id in (${from}, ${into}) order by id for update`;
  const { source, target } = await checkMerge(tx, from, into);

  const tables = (await tx<{ name: string }[]>`
    select c.relname as name from pg_class c
      join pg_attribute a on a.attrelid = c.oid and a.attname = 'workspace_id' and not a.attisdropped
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' order by 1`).map((t) => t.name);
  // Unique rules that include the workspace: where both accounts have the
  // same entry (one set of settings each, the same account code).
  const rules = await tx<{ name: string; columns: string[] }[]>`
    select c.relname as name, array_agg(a.attname::text) as columns
    from pg_index i join pg_class c on c.oid = i.indrelid
      join pg_attribute a on a.attrelid = c.oid and a.attnum = any(i.indkey)
    where c.relnamespace = 'public'::regnamespace and i.indisunique and not (0 = any(i.indkey::int[]))
    group by i.indexrelid, c.relname having bool_or(a.attname = 'workspace_id')`;

  // Keep a full copy of the account that goes away.
  const copy: Record<string, unknown[]> = { workspaces: [...await tx`select * from workspaces where id = ${from}`] };
  for (const t of tables) {
    const rows = await tx`select * from ${tx(t)} where workspace_id = ${from}`;
    if (rows.length) copy[t] = [...rows];
  }
  await tx`insert into system_snapshots (id, reason, created_by, data)
    values (${`snap_${crypto.randomUUID()}`}, ${`Merged ${source.name} (${from}) into ${target.name} (${into})`}, ${opts.by}, ${tx.json(JSON.parse(JSON.stringify(copy)))})`;

  const hasOwner = target.people.some((p) => p.role === "Owner" && p.status === "active");
  const invited = await tx`select lower(email) as email, role from team_invitations where workspace_id = ${into} and accepted_at is null and revoked_at is null and expires_at > now()`;

  // One statement, so records that point at each other move together.
  const filled = tables.filter((t) => copy[t]);
  const quote = (name: string) => `"${name.replace(/"/g, '""')}"`;
  const moves = filled.map((t, n) => {
    const clashes = rules.filter((r) => r.name === t).map((r) => r.columns.filter((c) => c !== "workspace_id"))
      .filter((columns) => !columns.includes("id"))
      .map((columns) => `and not exists (select 1 from ${quote(t)} k where k.workspace_id = $2${columns.map((c) => ` and k.${quote(c)} = s.${quote(c)}`).join("")})`);
    const ledger = t === "journal_lines"
      ? `, account_id = coalesce((select k.id from accounting_accounts o join accounting_accounts k on k.workspace_id = $2 and (k.code = o.code or k.system_key = o.system_key) where o.id = s.account_id order by (k.code = o.code) desc limit 1), s.account_id)`
      : "";
    return `m${n} as (update ${quote(t)} s set workspace_id = $2${ledger} where s.workspace_id = $1 ${clashes.join(" ")} returning 1)`;
  });
  const moved: Record<string, number> = {};
  if (moves.length) {
    const [counts] = await tx.unsafe(
      `with ${moves.join(", ")} select ${filled.map((_, n) => `(select count(*)::int from m${n}) as c${n}`).join(", ")}`, [from, into]);
    filled.forEach((t, n) => { if (counts[`c${n}`]) moved[t] = Number(counts[`c${n}`]); });
  }

  // Anything left is a setting the kept account already has. Never lose records.
  const keptExisting: string[] = [];
  for (const t of filled) {
    const [left] = await tx`select count(*)::int as n from ${tx(t)} where workspace_id = ${from}`;
    if (!left.n) continue;
    const single = rules.some((r) => r.name === t && r.columns.length === 1);
    if (!single && t !== "accounting_accounts" && t !== "assistant_rules") {
      throw new Error(`Both accounts have the same ${t.replaceAll("_", " ")}, so nothing was merged. Remove or rename the duplicate in one of them first.`);
    }
    keptExisting.push(t.replaceAll("_", " "));
    await tx`delete from ${tx(t)} where workspace_id = ${from}`;
  }

  const people: MergeResult["people"] = [];
  for (const person of source.people) {
    const invite = invited.find((i) => i.email === person.email.toLowerCase());
    const role = invite ? String(invite.role) : person.role === "Owner" && hasOwner ? "Admin" : person.role;
    await tx`update users set role = ${role} where email = ${person.email} and workspace_id = ${into}`;
    people.push({ email: person.email, role });
  }
  await tx`update team_invitations set accepted_at = now()
    where workspace_id = ${into} and accepted_at is null and revoked_at is null
      and lower(email) in (select lower(email) from users where workspace_id = ${into})`;
  await tx`delete from workspaces where id = ${from}`;
  await tx`insert into audit_events (id, workspace_id, actor_email, action, details)
    values (${`aud_${crypto.randomUUID()}`}, ${into}, ${opts.by}, 'account.merged', ${tx.json({ from, fromName: source.name, moved })})`;
  return { into: target.name, from: source.name, people, moved, keptExisting };
}
