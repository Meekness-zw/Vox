import assert from "node:assert/strict";
import { registerHooks } from "node:module";

const root = new URL("../src/", import.meta.url).href;
registerHooks({
  resolve(specifier, context, next) {
    if (specifier.startsWith("@/")) return next(root + specifier.slice(2) + ".ts", context);
    if (/^\.\.?\//.test(specifier) && !/\.\w+$/.test(specifier)) return next(specifier + ".ts", context);
    return next(specifier, context);
  },
});
const { bareSql, checkChange, checkQuery, hideSecrets, structureChanges, touchedTables } = await import("../src/lib/assistant/sql-guard.ts");
const { scrub } = await import("../src/lib/scrub.ts");

// Lookups only read, and never show secrets.
assert.equal(checkQuery("select 1;"), "select 1");
assert.ok(checkQuery("with a as (select 1) select * from a"));
for (const bad of ["delete from users", "select 1; delete from users", "select password_hash from users", "select set_config('a','b',false)", "select * from vault.decrypted_secrets"])
  assert.throws(() => checkQuery(bad), undefined, bad);
assert.deepEqual(hideSecrets({ email: "a@b.c", password_hash: "x", nested: [{ access_token_encrypted: "y", name: "ok" }] }),
  { email: "a@b.c", password_hash: "[hidden]", nested: [{ access_token_encrypted: "[hidden]", name: "ok" }] });
assert.doesNotMatch(hideSecrets(`(u_1,${"a".repeat(32)}:${"b".repeat(128)})`), /bbbb/);
assert.doesNotMatch(scrub("postgres://me:hunter2@db.host/x Bearer abcdefghijkl sk-proj-abcdefghijklmnopqrst"), /hunter2|abcdefgh/);

// A trial run can't be ended early and made real, however it is disguised.
for (const bad of [
  "commit", "update a set b=1; COMMIT", "select '$$'; commit; select '$$'", "select 1 as a$$; commit; select 1 as b$$",
  "/* ' */ commit; -- '", "$a1$ ' $a1$; commit; select ''", "select E'\\'; commit; --'", "drop schema public cascade", "grant all on users to anon", "",
]) assert.throws(() => checkChange(bad), undefined, bad);
assert.ok(checkChange("do $$ begin update a set b = 1; end $$;"));
assert.ok(checkChange("insert into notes (t) values ('please; commit to this')"));
assert.equal(bareSql("a -- x\nb").trim(), "a  \nb");
assert.deepEqual(touchedTables("update agents set a=1 where id='x'; alter table public.users drop column z; create table n (id text)"), ["agents", "users"]);

assert.deepEqual(structureChanges("alter table public.agents add column x text; DROP TABLE if exists notes; create unique index if not exists i on a (b); truncate logs; select 'drop table z'"),
  ["alter table agents", "drop table notes", "create unique index i", "truncate table logs"]);

console.log("Right-hand checks passed.");
