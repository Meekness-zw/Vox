import assert from "node:assert/strict";
import { decision, outcome, restrict } from "../src/lib/assistant/policy.ts";
assert.equal(decision({}, "book_appointment", true), "auto");
assert.equal(decision({}, "book_appointment", false), "ask");
assert.equal(decision({}, "create_business_document", true), "ask");
assert.equal(
  decision({ book_appointment: "never" }, "book_appointment", true),
  "never",
);
assert.equal(
  decision({ system_change: "auto" }, "system_change", false),
  "ask",
);
assert.equal(
  decision({ record_cashbook_entry: "auto" }, "record_cashbook_entry", true),
  "never",
);
const limited = { create_invoice: "auto", invoiceLimit: 1000 };
for (const amount of [undefined, 0, -1, NaN, 1.23, 1001])
  assert.equal(decision(limited, "create_invoice", true, amount), "ask");
assert.equal(decision(limited, "create_invoice", true, 1000), "auto");
assert.equal(
  decision({ create_invoice: "auto" }, "create_invoice", false, 1000),
  "ask",
);
assert.equal(outcome({ ok: false, status: 403 }), "failed");
assert.equal(outcome({ status: 500 }), "failed");
assert.equal(outcome({ ok: true, status: 202 }), "unverified");
assert.equal(outcome({ emailed: false, invoiceId: "example" }), "partial");
assert.equal(outcome({ jobId: "job" }), "running");
assert.equal(outcome({ ok: true, status: 204 }), "succeeded");

assert.equal(
  restrict({ create_invoice: "never" }, { create_invoice: "ask" })
    .create_invoice,
  "never",
);
assert.equal(
  restrict({ book_appointment: "auto" }, { book_appointment: "never" })
    .book_appointment,
  "never",
);
assert.equal(
  restrict({ create_invoice: "ask" }, { create_invoice: "auto" })
    .create_invoice,
  "ask",
);
assert.equal(outcome({ queued: true }), "queued");
console.log("Delegation policy and receipt checks passed");
