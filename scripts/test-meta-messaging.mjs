/**
 * End-to-end test of client social inboxes (Instagram DMs and Messenger),
 * with this script standing in for Meta. No real Meta account is needed.
 *
 * It creates three throwaway client workspaces in the database, sends signed
 * webhook deliveries to a running Auvryx server, checks what each client
 * would see, and deletes everything it created.
 *
 * Run the server with the same test values this script uses:
 *   META_APP_SECRET=test-meta-secret TOKEN_ENCRYPTION_KEY=test-encryption-key \
 *   META_GRAPH_BASE_URL=http://127.0.0.1:4319 npx next dev -p 3005
 * then:
 *   VOX_TEST_BASE_URL=http://127.0.0.1:3005 npm run test:meta
 */
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { createServer } from "node:http";

if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL is required.");
process.env.META_APP_SECRET ||= "test-meta-secret";
process.env.TOKEN_ENCRYPTION_KEY ||= "test-encryption-key";
const appSecret = process.env.META_APP_SECRET;
const baseUrl = (process.env.VOX_TEST_BASE_URL || "http://127.0.0.1:3005").replace(/\/$/, "");
const mockPort = Number(process.env.META_MOCK_PORT || 4319);

const { sql } = await import("../src/lib/db/index.ts");
const { encryptSecret } = await import("../src/lib/token-crypto.ts");

const suffix = crypto.randomUUID().replaceAll("-", "").slice(0, 16);
const id = (name) => `${name}_${suffix}`;

// Three clients: A has replies on, B has replies off, C is on Starter.
const clients = {
  a: { workspace: id("ws_meta_a"), plan: "growth" },
  b: { workspace: id("ws_meta_b"), plan: "growth" },
  c: { workspace: id("ws_meta_c"), plan: "starter" },
};
const accounts = {
  aInstagram: { client: "a", provider: "instagram", accountId: id("ig_a"), pageId: id("page_a"), autoReply: true },
  aRevoked: { client: "a", provider: "facebook", accountId: id("page_a_revoked"), autoReply: true },
  bMessenger: { client: "b", provider: "facebook", accountId: id("page_b"), autoReply: false, metaUserId: id("metauser_b") },
  cInstagram: { client: "c", provider: "instagram", accountId: id("ig_c"), pageId: id("page_c"), autoReply: true },
};

// --- A stand-in for Meta's Graph API --------------------------------------
const sent = [];
const mock = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => {
    const url = new URL(req.url, "http://mock");
    res.setHeader("content-type", "application/json");
    if (req.method === "POST" && url.pathname.endsWith("/messages")) {
      const pageId = url.pathname.split("/").at(-2);
      if (pageId === accounts.aRevoked.accountId) {
        res.statusCode = 400;
        res.end(JSON.stringify({ error: { message: "Error validating access token: The user has not authorized application.", code: 190 } }));
        return;
      }
      sent.push({ pageId, ...JSON.parse(body || "{}") });
      res.end(JSON.stringify({ recipient_id: "x", message_id: `m_sent_${sent.length}` }));
      return;
    }
    if (req.method === "GET") {
      res.end(JSON.stringify({ name: "Test Customer", username: "test.customer" }));
      return;
    }
    res.statusCode = 404;
    res.end("{}");
  });
});
await new Promise((resolve) => mock.listen(mockPort, "127.0.0.1", resolve));

// --- Helpers --------------------------------------------------------------
function sign(raw) {
  return `sha256=${createHmac("sha256", appSecret).update(raw, "utf8").digest("hex")}`;
}

async function deliver(object, accountId, senderId, mid, text, { signed = true } = {}) {
  const raw = JSON.stringify({
    object,
    entry: [{ id: accountId, time: Date.now(), messaging: [{
      sender: { id: senderId }, recipient: { id: accountId }, timestamp: Date.now(),
      message: { mid, text },
    }] }],
  });
  const headers = { "content-type": "application/json" };
  if (signed) headers["x-hub-signature-256"] = sign(raw);
  return fetch(`${baseUrl}/api/meta/webhook`, { method: "POST", headers, body: raw });
}

async function messages(workspaceId, conversationId) {
  return sql`select author_type, body, delivery_status from conversation_messages
    where workspace_id=${workspaceId} and conversation_id=${conversationId} order by sequence_no`;
}

/** Replies are written after Meta gets its 200, so wait for them. */
async function waitFor(check, label, timeoutMs = 45_000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const value = await check();
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 4_000));

function signedRequest(payload) {
  const body = Buffer.from(JSON.stringify({ algorithm: "HMAC-SHA256", issued_at: Math.floor(Date.now() / 1000), ...payload })).toString("base64url");
  const signature = createHmac("sha256", appSecret).update(body).digest("base64url");
  return `${signature}.${body}`;
}

const pass = (label) => console.log(`  ✓ ${label}`);

// --- Setup ----------------------------------------------------------------
try {
  await sql.begin(async (tx) => {
    for (const client of Object.values(clients)) {
      await tx`insert into workspaces(id,name,plan,subscription_status)
        values(${client.workspace},'Meta inbox test',${client.plan},'active')`;
      await tx`insert into agents(id,workspace_id,name,type,status,language,personality,system_prompt,greeting,business_hours,escalation)
        values(${`ag_${client.workspace}`},${client.workspace},'Test Assistant','chat','active','English',
          'Friendly','Help the customer.','Hello','Always open','Offer a human when needed.')`;
    }
    for (const account of Object.values(accounts)) {
      const metadata = {
        messagingSubscribed: true,
        ...(account.pageId ? { facebookPageId: account.pageId } : {}),
        ...(account.metaUserId ? { metaUserId: account.metaUserId } : {}),
      };
      await tx`insert into social_connections
        (id,workspace_id,provider,account_type,provider_account_id,account_name,access_token_encrypted,
          scopes,metadata,connected_by,status,auto_reply_enabled)
        values(${id(`soc_${account.accountId}`)},${clients[account.client].workspace},${account.provider},
          ${account.provider === "instagram" ? "business" : "page"},${account.accountId},'Test account',
          ${encryptSecret("test-page-token")},${sql.json([])},${sql.json(metadata)},'test','active',${account.autoReply})`;
    }
  });

  console.log("Client social inboxes");

  // Signatures
  const unsigned = await deliver("instagram", accounts.aInstagram.accountId, "cust1", id("mid_unsigned"), "hi", { signed: false });
  assert.equal(unsigned.status, 403);
  pass("rejects deliveries not signed by Meta");

  // Replies on: the client's bot answers, in the client's own inbox
  const customer = id("cust1");
  const mid = id("mid_1");
  const res = await deliver("instagram", accounts.aInstagram.accountId, customer, mid, "What are your opening hours?");
  assert.equal(res.status, 200);
  const threadA = `ig_${clients.a.workspace}_${customer.replace(/[^a-zA-Z0-9]/g, "").slice(0, 40)}`;
  const rows = await waitFor(async () => {
    const list = await messages(clients.a.workspace, threadA);
    return list.some((row) => row.author_type === "bot") ? list : null;
  }, "bot reply in client A's inbox");
  assert.deepEqual(rows.map((row) => row.author_type), ["customer", "bot"]);
  await waitFor(async () => sent.some((s) => s.recipient?.id === customer), "reply sent through Meta");
  const reply = sent.find((s) => s.recipient?.id === customer);
  assert.equal(reply.pageId, accounts.aInstagram.pageId, "Instagram replies go out through the linked Page");
  assert.equal(reply.messaging_type, "RESPONSE");
  const [conversation] = await sql`select channel, contact from conversations where id=${threadA} and workspace_id=${clients.a.workspace}`;
  assert.equal(conversation.channel, "instagram");
  assert.match(conversation.contact, /@test\.customer/);
  pass("client with replies on: bot answers and the chat appears in their Team Inbox");

  // Meta retries the same delivery
  await deliver("instagram", accounts.aInstagram.accountId, customer, mid, "What are your opening hours?");
  await settle();
  assert.equal((await messages(clients.a.workspace, threadA)).length, 2);
  assert.equal(sent.filter((s) => s.recipient?.id === customer).length, 1);
  pass("a repeated delivery is answered only once");

  // Customer asks for a person
  await deliver("instagram", accounts.aInstagram.accountId, customer, id("mid_2"), "Please connect me to a real person");
  const [state] = await waitFor(async () => {
    const result = await sql`select inbox_status, bot_mode from conversations where id=${threadA}`;
    return result[0]?.inbox_status === "needs_human" ? result : null;
  }, "hand-off to the client's team");
  assert.equal(state.bot_mode, "paused");
  pass("asking for a person hands the chat to the client's team");

  // Replies off: nothing happens
  await deliver("page", accounts.bMessenger.accountId, id("cust2"), id("mid_3"), "Hello?");
  await settle();
  const [{ n: bCount }] = await sql`select count(*)::int n from conversations where workspace_id=${clients.b.workspace}`;
  assert.equal(bCount, 0);
  pass("client with replies off: messages are left alone");

  // Starter plan: nothing happens
  await deliver("instagram", accounts.cInstagram.accountId, id("cust3"), id("mid_4"), "Hello?");
  await settle();
  const [{ n: cCount }] = await sql`select count(*)::int n from conversations where workspace_id=${clients.c.workspace}`;
  assert.equal(cCount, 0);
  assert.ok(!sent.some((s) => s.pageId === accounts.cInstagram.pageId));
  pass("client on Starter: no replies");

  // Client removed access on Facebook
  await deliver("page", accounts.aRevoked.accountId, id("cust4"), id("mid_5"), "Are you open today?");
  const [revoked] = await waitFor(async () => {
    const result = await sql`select status from social_connections where provider_account_id=${accounts.aRevoked.accountId}`;
    return result[0]?.status === "error" ? result : null;
  }, "connection flagged as needing reconnection");
  assert.equal(revoked.status, "error");
  pass("revoked access: the account is flagged 'needs reconnecting'");

  // Meta's data deletion callback
  const deletion = await fetch(`${baseUrl}/api/meta/data-deletion`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ signed_request: signedRequest({ user_id: accounts.bMessenger.metaUserId }) }),
  });
  assert.equal(deletion.status, 200);
  const { url, confirmation_code: code } = await deletion.json();
  assert.match(code, /^[a-f0-9]{24}$/);
  const [gone] = await sql`select status, access_token_encrypted from social_connections where provider_account_id=${accounts.bMessenger.accountId}`;
  assert.equal(gone.status, "revoked");
  assert.equal(gone.access_token_encrypted, "");
  const statusPage = await fetch(new URL(new URL(url).pathname + new URL(url).search, baseUrl)).then((r) => r.text());
  assert.match(statusPage, new RegExp(code));
  assert.match(statusPage, /was completed/);
  const forged = await fetch(`${baseUrl}/api/meta/data-deletion`, {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ signed_request: `forged.${Buffer.from("{}").toString("base64url")}` }),
  });
  assert.equal(forged.status, 400);
  pass("data deletion: access erased, confirmation page works, forged requests refused");

  console.log("\nAll client social inbox checks passed.");
} finally {
  const workspaceIds = Object.values(clients).map((client) => client.workspace);
  await sql`delete from social_connections where workspace_id = any(${workspaceIds})`;
  await sql`delete from meta_data_deletion_requests where meta_user_id like ${`%_${suffix}`}`;
  await sql`delete from webhook_events where id like ${`meta:%_${suffix}`}`;
  await sql`delete from workspaces where id = any(${workspaceIds})`;
  await sql.end();
  mock.close();
}
