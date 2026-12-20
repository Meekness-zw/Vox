import assert from "node:assert/strict";

process.env.SESSION_SECRET = "test-secret-that-is-long-and-not-used-in-production";
const { signSession, verifySession } = await import("../src/lib/auth/session.ts");
const { isValidBusinessSchedule, isValidTimezone } = await import("../src/lib/business-schedule.ts");
const { signWidgetEmbed, verifyWidgetEmbed, widgetDomainAllowed } = await import("../src/lib/widget-auth.ts");
const { currencyFractionDigits, majorToMinor } = await import("../src/lib/currency.ts");
const { safeImageUrl, isAcceptableImageUrl } = await import("../src/lib/media-url.ts");
const { composeBotBrief, REQUIRED_BRIEF_ANSWERS } = await import("../src/lib/bot-brief.ts");
const {
  hasConfirmedHumanHandoff,
  handoffAcknowledgement,
  isAffirmativeHandoffReply,
  isDirectHumanRequest,
  isHumanHandoffOffer,
} = await import("../src/lib/handoff-detection.ts");

const token = await signSession({
  userId: "u_test", workspaceId: "ws_test", email: "owner@example.com", name: "Owner",
});
assert.equal((await verifySession(token))?.workspaceId, "ws_test");
const replacement = token.endsWith("x") ? "y" : "x";
assert.equal(await verifySession(`${token.slice(0, -1)}${replacement}`), null);
assert.equal(await verifySession("not-a-session"), null);
assert.equal(await verifySession(token + ".extra"), null);
assert.equal(await verifySession(await signSession({
  userId: "u_test", workspaceId: "ws_test", email: "owner@example.com", name: "Owner",
}, 0)), null);

const schedule = ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]
  .map((day) => ({ day, enabled: day !== "Sunday", opens: "09:00", closes: "17:00" }));
assert.equal(isValidBusinessSchedule(schedule), true);
assert.equal(isValidBusinessSchedule([...schedule.slice(0, 6), schedule[0]]), false);
assert.equal(isValidBusinessSchedule(schedule.map((entry) => ({ ...entry, opens: "18:00" }))), false);
assert.equal(isValidTimezone("Africa/Harare"), true);
assert.equal(isValidTimezone("Not/A_Timezone"), false);

assert.equal(widgetDomainAllowed("shop.example.com", ["example.com"]), true);
assert.equal(widgetDomainAllowed("example.com.attacker.test", ["example.com"]), false);
const proof = signWidgetEmbed("wgt_test", "shop.example.com");
assert.equal(verifyWidgetEmbed(proof, "wgt_test", ["example.com"]), true);
assert.equal(verifyWidgetEmbed(proof, "wgt_other", ["example.com"]), false);

assert.equal(currencyFractionDigits("USD"), 2);
assert.equal(currencyFractionDigits("JPY"), 0);
assert.equal(currencyFractionDigits("KWD"), 3);
assert.equal(majorToMinor(12.34, "USD"), 1234);
assert.equal(majorToMinor(12, "JPY"), 12);
assert.equal(majorToMinor(12.345, "KWD"), 12345);
assert.throws(() => majorToMinor(12.345, "USD"), /too many decimal places/);

assert.equal(isDirectHumanRequest("Please connect me to a real person"), true);
assert.equal(isDirectHumanRequest("Ndibatanidzei nemunhu ndapota"), true);
assert.equal(isDirectHumanRequest("I don't want to speak to a human"), false);
assert.equal(isHumanHandoffOffer("Would you like me to connect you to a team member?"), true);
assert.equal(isAffirmativeHandoffReply("Yes, please connect me"), true);
assert.equal(isAffirmativeHandoffReply("Kwete"), false);
assert.equal(hasConfirmedHumanHandoff([
  { role: "assistant", content: "Would you like me to connect you to a team member?" },
  { role: "user", content: "Hongu ndapota" },
]), true);
assert.equal(hasConfirmedHumanHandoff([
  { role: "assistant", content: "Would you like to book Tuesday?" },
  { role: "user", content: "Yes please" },
]), false);
for (const prefix of ["[Interrupted]", "[Not spoken]"]) {
  assert.equal(hasConfirmedHumanHandoff([
    { role: "assistant", content: `${prefix} Would you like me to connect you to a team member?` },
    { role: "user", content: "Yes" },
  ]), false);
}
assert.match(handoffAcknowledgement("Yes, please connect me", "whatsapp"), /^Thanks/);
assert.match(handoffAcknowledgement("Hongu ndibatanidzei", "whatsapp"), /^Hongu/);
assert.equal(hasConfirmedHumanHandoff([
  { role: "assistant", content: "I can help with Human Resources opening hours." },
  { role: "user", content: "Yes" },
]), false);

assert.equal(safeImageUrl("https://cdn.example.com/logo.png"), "https://cdn.example.com/logo.png");
assert.equal(safeImageUrl("http://cdn.example.com/logo.png"), null, "plain http must be rejected");
assert.equal(safeImageUrl("javascript:alert(1)"), null);
assert.equal(safeImageUrl("data:image/png;base64,AAAA"), null);
assert.equal(safeImageUrl("https://user:pass@cdn.example.com/l.png"), null, "credentials must be rejected");
assert.equal(safeImageUrl("https://localhost/logo.png"), null);
assert.equal(safeImageUrl("https://127.0.0.1/logo.png"), null);
assert.equal(safeImageUrl("https://169.254.169.254/latest/meta-data"), null, "link-local must be rejected");
assert.equal(safeImageUrl("https://192.168.1.10/logo.png"), null);
assert.equal(safeImageUrl("https://intranet/logo.png"), null, "hostname without a dot must be rejected");
assert.equal(safeImageUrl(""), null);
assert.equal(safeImageUrl(undefined), null);
assert.equal(isAcceptableImageUrl(""), true, "blank means no image, not invalid");
assert.equal(isAcceptableImageUrl("https://cdn.example.com/a.png"), true);
assert.equal(isAcceptableImageUrl("ftp://cdn.example.com/a.png"), false);

const brief = composeBotBrief({
  oneLiner: "We service and repair vehicles in Harare.",
  customers: "Private car owners and taxi drivers.",
  location: "42 Samora Machel Ave, Harare.",
  differentiator: "",
  faqs: "Q: Do you work on Hiace?\nA: Yes.",
  policies: "",
  neverSay: "Never quote gearbox work before inspection.",
  services: "Full service — from $80",
  payments: "EcoCash, USD cash.",
  fulfilment: "   ",
  booking: "Send the make, model and problem.",
});
// Answered sections appear under fixed headings the bot builder reads back.
assert.match(brief.description, /^WHAT WE DO\nWe service and repair vehicles in Harare\./);
assert.match(brief.description, /WHO WE SERVE\nPrivate car owners/);
assert.match(brief.description, /QUESTIONS CUSTOMERS ASK MOST\nQ: Do you work on Hiace\?/);
assert.match(brief.description, /THE BOT MUST NEVER\nNever quote gearbox work/);
assert.match(brief.services, /^SERVICES AND PRICES\nFull service — from \$80/);
assert.match(brief.services, /HOW CUSTOMERS PAY\nEcoCash, USD cash\./);
assert.match(brief.services, /HOW TO BOOK OR ORDER\nSend the make, model and problem\./);
// Blank and whitespace-only optional answers must not leave an empty heading.
assert.equal(brief.description.includes("WHY CUSTOMERS CHOOSE US"), false);
assert.equal(brief.description.includes("REFUNDS"), false);
assert.equal(brief.services.includes("DELIVERY OR COLLECTION"), false);
assert.equal(/\n\n\n/.test(brief.description), false, "no blank gaps between sections");
assert.equal(REQUIRED_BRIEF_ANSWERS.length, 7);
assert.equal(REQUIRED_BRIEF_ANSWERS.every(([, label]) => typeof label === "string" && label), true);

console.log("core TypeScript assertions passed");
