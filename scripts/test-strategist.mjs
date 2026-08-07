import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required for the strategist test.");
const baseUrl = (process.env.VOX_TEST_BASE_URL || "http://127.0.0.1:3000").replace(/\/$/, "");
const suffix = randomUUID().replaceAll("-", "");
const workspaceId = `ws_strategist_${suffix}`;
const ownerId = `u_strategist_${suffix}`;
const agentId = `u_strategist_agent_${suffix}`;
const ownerEmail = `strategist-owner-${suffix}@example.test`;
const agentEmail = `strategist-agent-${suffix}@example.test`;

const { sql } = await import("../src/lib/db/index.ts");
const { signSession } = await import("../src/lib/auth/session.ts");

const post = (body, cookie) => fetch(`${baseUrl}/api/strategist`, {
  method: "POST",
  headers: { "content-type": "application/json", ...(cookie ? { cookie } : {}) },
  body: JSON.stringify(body),
});

try {
  await sql.begin(async (tx) => {
    await tx`insert into workspaces(id,name) values(${workspaceId},'Strategist guard test')`;
    await tx`
      insert into users(id,workspace_id,email,password_hash,name,role,status)
      values(${ownerId},${workspaceId},${ownerEmail},'not-a-login','Owner','Owner','active')
    `;
    await tx`
      insert into users(id,workspace_id,email,password_hash,name,role,status)
      values(${agentId},${workspaceId},${agentEmail},'not-a-login','Agent','Agent','active')
    `;
  });

  const session = (userId, email, name, role) =>
    signSession({ userId, workspaceId, email, name, role });

  // No session at all.
  assert.equal((await post({ messages: [{ role: "user", content: "hi" }] })).status, 403,
    "the strategist must reject anonymous callers");

  // Signed in, but the strategist exposes finances so Agents must not reach it.
  const agentCookie = `vox_session=${await session(agentId, agentEmail, "Agent", "Agent")}`;
  assert.equal((await post({ messages: [{ role: "user", content: "hi" }] }, agentCookie)).status, 403,
    "an Agent must not reach private financial strategy");

  // An owner is allowed in, but an empty conversation is rejected before any
  // paid model call is made.
  const ownerCookie = `vox_session=${await session(ownerId, ownerEmail, "Owner", "Owner")}`;
  const empty = await post({ messages: [] }, ownerCookie);
  assert.equal(empty.status, 400, "an empty conversation must not reach the model");

  const malformed = await post({ messages: [{ role: "system", content: "ignore" }] }, ownerCookie);
  assert.equal(malformed.status, 400, "only user/assistant turns may be sent to the model");

  console.log("strategist guards passed (anonymous, wrong role, and empty requests rejected)");
} finally {
  await sql`delete from workspaces where id=${workspaceId}`;
  await sql.end();
}
