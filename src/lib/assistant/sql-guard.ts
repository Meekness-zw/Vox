import { scrub } from "../scrub";

/**
 * Remove text and comments, so words inside them aren't read as commands.
 * One pass, left to right, as Postgres reads it: a quote inside a comment, or
 * a $$ inside a quote, must not hide what follows.
 */
export function bareSql(query: string) {
  return query.replace(
    /--[^\n]*|\/\*[\s\S]*?\*\/|'(?:[^']|'')*'|"(?:[^"]|"")*"|(?<![\w$])\$((?:[A-Za-z_]\w*)?)\$[\s\S]*?\$\1\$/g,
    (part) => (part.startsWith('"') ? part : part.startsWith("-") || part.startsWith("/") ? " " : " '' "),
  );
}

const SECRET = /password|secret|token(?!s_)|_encrypted|embed_key|api_?key/i;

/** Passwords, keys and tokens are never shown to the AI, however deep they sit. */
export function hideSecrets(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(hideSecrets);
  if (value instanceof Date) return value.toISOString();
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, SECRET.test(k) && v !== null ? "[hidden]" : hideSecrets(v)]));
  }
  if (typeof value !== "string") return value;
  // A whole row turned into text still carries its secrets: go by their shape.
  const safe = scrub(value)
    .replace(/\b[0-9a-f]{32}:[0-9a-f]{128}\b/gi, "[hidden]")
    .replace(/\b[0-9a-f]{64}\b/gi, "[hidden]")
    .replace(/[A-Za-z0-9+/]{16}\.[A-Za-z0-9+/]{22}==\.[A-Za-z0-9+/=]+/g, "[hidden]");
  return safe.length > 600 ? `${safe.slice(0, 600)}…` : safe;
}

export function checkQuery(query: string) {
  const bare = bareSql(query).trim().replace(/;\s*$/, "");
  if (!/^(select|with)\b/i.test(bare)) throw new Error("Lookups must start with select. Use change_database to change something.");
  if (bare.includes(";")) throw new Error("One lookup at a time.");
  if (/\b(set_config|dblink\w*|pg_terminate_backend|pg_cancel_backend|pg_sleep\w*|pg_read_\w+|lo_\w+)\b/i.test(bare)) throw new Error("That function isn't allowed in a lookup.");
  if (/\b(vault|pgsodium|pg_authid|pg_shadow)\b/i.test(bare)) throw new Error("That part of the database holds keys and can't be looked up.");
  if (bare.match(/\b(password_hash|token_hash|identity_secret|\w+_encrypted|refresh_token|access_token)\b/i)) throw new Error("Passwords, keys and tokens can't be looked up.");
  return query.trim().replace(/;\s*$/, "");
}

export function checkChange(query: string) {
  const bare = bareSql(query);
  if (!bare.trim()) throw new Error("Write the SQL to run.");
  // \' ends a string for us but not for Postgres, so the two could disagree.
  if (/\be'/i.test(query) || /\bu&['"]/i.test(query)) throw new Error("Write plain quoted text, without E'' or U&'' strings.");
  // Either would end the test run early and make it real.
  if (/(^|;)\s*(begin|commit|rollback|abort|end|start\s+transaction|prepare\s+transaction|savepoint|release)\b/i.test(bare)) {
    throw new Error("Leave out begin, commit and rollback. It already runs as one all-or-nothing change.");
  }
  if (/\b(drop|alter|create)\s+(database|schema|role|user|extension)\b|\b(grant|revoke)\b|\bcopy\b[\s\S]*\bprogram\b|\bset\s+(session\s+)?(role|authorization)\b|\bdblink/i.test(bare)) {
    throw new Error("That changes the database server itself, not the app's data. It has to be done in Supabase by hand.");
  }
  return query.trim();
}

/** Tables whose existing rows or columns this changes, so a copy is taken first. */
export function touchedTables(query: string) {
  const bare = bareSql(query);
  const found = new Set<string>();
  const name = String.raw`(?:only\s+)?(?:public\.)?"?([a-z_][a-z0-9_]*)"?`;
  for (const pattern of [
    String.raw`\bupdate\s+${name}\s+(?:as\s+\w+\s+|\w+\s+)?set\b`, String.raw`\bdelete\s+from\s+${name}`,
    String.raw`\btruncate\s+(?:table\s+)?${name}`, String.raw`\bdrop\s+table\s+(?:if\s+exists\s+)?${name}`,
    String.raw`\balter\s+table\s+(?:if\s+exists\s+)?${name}\s[^;]*\b(?:drop|type)\b`, String.raw`\binsert\s+into\s+${name}[^;]*\bdo\s+update\b`,
  ]) for (const m of bare.matchAll(new RegExp(pattern, "gi"))) found.add(m[1].toLowerCase());
  return [...found];
}

/** Changes to the structure itself, as written: "alter table agents", "drop table notes". */
export function structureChanges(query: string) {
  const found = bareSql(query).matchAll(/\b(create|alter|drop|truncate)\s+(?:or\s+replace\s+)?((?:unique\s+)?(?:table|index|function|view|trigger|type|sequence|policy|materialized\s+view)\s+)?(?:concurrently\s+)?(?:if\s+(?:not\s+)?exists\s+)?(?:public\.)?"?([a-z_]\w*)"?/gi);
  return [...new Set([...found].filter((m) => m[2] || /truncate/i.test(m[1])).map((m) => `${m[1]} ${m[2] ?? "table "}${m[3]}`.toLowerCase().replace(/\s+/g, " ")))];
}
