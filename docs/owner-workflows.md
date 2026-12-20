# Auvryx owner workflows

## What business owners can use

The overview helps a manager answer three questions before the day starts. Who needs a person? What is booked in the next 24 hours? Which sent invoices are still unpaid after seven days? The inbox opens the highest-priority waiting thread and the invoice link selects the oldest outstanding record. Seven days describes the age of an invoice. It does not establish that payment is overdue.

Booking conversion now measures the share of conversations marked booked. The appointment count measures non-cancelled bookings created during the same window. This prevents unrelated appointments, multiple bookings and future service dates from distorting the conversion rate. The sentiment figure is an estimate from conversation labels.

Quote follow-ups are a separate, optional Business AI pilot. The key decision is whether a customer should be contacted at all. The owner can inspect the source, review availability, decide on the next step, and see what happened afterward. A quote, a deposit and a completed job answer different questions. A quotation total is potential work. A deposit is an owner-entered observation. Record actual transactions in the existing accounting system.

## Local walkthrough

Use an isolated development checkout without provider credentials. No database is needed for this demonstration.

```sh
DATABASE_URL='' AUVRYX_QUOTE_REVIEW=on npm run dev
```

1. Sign in with the existing demo account described in the README and open **Dashboard → Quote follow-ups**. The catering fixture uses fictional records and all-day simulation hours. Reloading resets it. It is separate from the general dashboard's demo business.
2. Approve Farai's reminder. Select **Record outcome**, choose **Deposit received**, enter 650 and save. Activity shows a cancelled reminder and the deposit. No send remains.
3. Return to **Review**, approve Rudo's reminder and select **Simulate send**. Activity shows a single simulation with its reference. Review the Shona example and the held quote before confirming any capacity.
4. Open **Weekly report**. Select a quote number to inspect the source. Results cover the latest quote per recipient in seven local calendar dates. The unassisted column includes undecided customers. Amounts stay in their original currencies. A net deposit above zero counts as conversion. Costs and minutes show how many records were filled in. Columns with fewer than 20 customers trigger a small-sample notice. These are descriptive figures. Measuring additional profit requires real delivery, a comparable holdout group, completed-job revenue and reliable expense data.

With Postgres, create a quotation in **Documents**. Use its due date as expiry and include an email or international phone number. Open **Review follow-up**. New records start on hold. Confirm the latest quote was shared, contact permission, recipient, timing and capacity. Changing the event date requires checking capacity again after the calendar count refreshes. Missing or invalid business hours keep the quote on hold. The default wait is 48 hours, adjustable from 1 to 168 hours per quote. The 30-day freshness rule uses the source update time. The appointment count is context for a human decision. It does not reserve capacity.

## Access and data flow

| Boundary | Decision and effect | Storage and failure |
| --- | --- | --- |
| Login and invites | Signed cookie, current active user and workspace. Password and verified Google sign-in remain supported. Configured platform admin addresses cannot self-register by password, be claimed by invitation or use a normal embedded token. Support visits have a separate signed scope. | Account cookies last up to 30 days and support visits up to two hours. Invitation hashes expire after seven days. Acceptance checks the current hash, expiry and revocation in the transaction. The production demo seed endpoint returns 404. |
| Customer message | Channel-specific authentication precedes inbox ingestion. The review reads only same-workspace documents and linked thread activity. It sends no prompt to an AI model. | An inbound message after issue, a linked later paid record or a newer quote on that thread suppresses a reminder. Standalone quotes need manual outcomes. Identity, consent and capacity remain human checks. |
| Review and handoff | Active Owners and Admins with Business AI may review, edit, assign and record outcomes. The original Owner approver must run the simulation. Support sessions, other workspaces, Agents and Bookkeepers cannot use this queue. No assistant tool can approve it. | The server locks the source, checks role, plan, revision, facts and draft. Pending state in `quote_reviews` carries a 15-minute approval. Rechecking at dispatch cancels stale approvals. No delivery worker runs. `quote_review_events` keeps decisions and a unique simulated reference. |
| Documents and invoices | Owner, Admin and Bookkeeper access plus the existing Business AI entitlement, including the existing support policy. PDF lookups also scope the record by workspace and use private, no-store responses. | Existing tables and PDFs remain the sources. Outcomes never edit invoices, create accounting entries or move funds. |
| Checkout | An active Owner starts checkout from the configured origin. Amount, monthly price, quantity and currency are controlled server-side. An existing subscriber goes to Stripe's portal. Support sessions cannot access Billing. | `billing_orders` stores the expected order and Stripe IDs. The redirect has no grant authority. Signature or environment mismatches are rejected. Provider or storage failures during reconciliation return an error for retry. |
| Payment events | Stripe SDK checks the original bytes. The server retrieves the Checkout Session and current subscription with its latest invoice. A matching paid period, its grant, workspace change and any linked pending bot request commit together. | `webhook_events` deduplicates events. `billing_grants` deduplicates subscription periods and invoices. The standard existing past-due grace policy remains. Cancelled subscriptions lose Business AI access. Admin overrides and the pre-existing assistant administration tools require separate operational review. |

Review state keeps only one pending draft at a time. On cancellation or dispatch the pending draft is removed. The activity list shows the latest 30 events per quote. Review rows and events cascade on source deletion. Billing orders and grants are linked to workspace deletion. There is no timed purge for these records. Deletion of provider records, backups, recordings, transcripts, AI memory and exports requires an operator-approved retention policy. The backend uses a privileged Postgres connection. RLS denies ordinary public table access by default, while server queries enforce workspace scope.

The queue shows at most 200 quotations, with approvals first. Opt-outs recorded here suppress matching email or phone records in this workspace. This is not a provider-wide suppression list. For a changed price or address, reissue the document and dismiss the superseded standalone quotation. The current pilot has no outbound transport and makes no availability or discount promises.

## Rollout and recovery

- **Application engineer** — Review `src/lib/db/index.ts`. Use an isolated Postgres database with pgvector and a migration role. Apply `npm run db:migrate` there before deploying changed routes. The new tables are `quote_reviews`, `quote_review_events`, `billing_orders` and `billing_grants`. Leave `AUVRYX_QUOTE_REVIEW` off until the review is approved. Disabling the pilot does not disable billing.
- **Billing operator** — Verify `NEXT_PUBLIC_APP_URL`, `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` and `STRIPE_PRICE_STARTER`, `STRIPE_PRICE_GROWTH`, `STRIPE_PRICE_PRO` in a separate Stripe sandbox. Check monthly USD prices against `src/lib/pricing.ts`. Configure the customer portal and snapshot events for `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.updated` and `customer.subscription.deleted` at `/api/stripe/webhook`. Review the [Checkout fulfillment guide](https://docs.stripe.com/checkout/fulfillment), [signature verification](https://docs.stripe.com/webhooks?lang=node) and [subscription lifecycle](https://docs.stripe.com/billing/subscriptions/webhooks). Drain or manually reconcile older checkout links without matching orders before cutover. Verify delayed payments, price changes, renewals, cancellations and retries in that sandbox. The current path expects a positive single-line monthly invoice. Full discounts, credits, prorations, refunds, disputes and missed-event reconciliation need explicit handling before live adoption.
- **Security operator** — Check `SESSION_SECRET`, `VOX_ADMIN_EMAILS`, existing privileged accounts, active invite links and any previously seeded demo accounts. Confirm Google settings and enable strong MFA at the identity provider. Privileged MFA, account recovery and immediate revocation of existing signed cookies remain open. Review support and assistant permissions, runtime secrets, storage access, provider quotas and rotation procedures independently.
- **Incident lead** — Switch off the pilot, pause affected integrations and new checkout at the edge, retain restricted event IDs and timestamps, and reconcile outstanding payments against Stripe before reopening. Revoke compromised credentials and sessions. Escalate any customer-data exposure to the privacy lead. Keep the additive tables during rollback. Restore the prior app only with its unsafe billing return and webhook paths blocked. Rehearse a restore into a separate database, recording recovery duration and the gap to the last committed record. No restore time or data-loss window has been established.

## Reproducible checks

| Check | Evidence |
| --- | --- |
| `npm run test:owner` | `scripts/test-owner-tools.mjs` exercises `src/lib/follow-ups`, `src/lib/billing.ts`, invitation claims, role suspension, stale facts, duplicate dispatch, no outbound writes, Stripe signatures and provider failure with synthetic data. It runs the schema twice in PGlite with vector-only DDL omitted. Transactions are serialized, so real multi-connection contention still needs a staging run. |
| `npm test` | Includes the owner checks, session tests in `scripts/test-core.mjs`, existing delegation, conversation, voice and Python checks. The existing right-hand CI check runs this command. |
| `npx tsc --noEmit` and `npm run lint` | Type checks and lint. The existing chart components have lint failures. Check the changes independently with `git ls-files -m -o --exclude-standard -z -- '*.ts' '*.tsx' '*.mjs' \| xargs -0 node_modules/.bin/eslint` before staging. |
| `NODE_OPTIONS=--max-old-space-size=4608 DATABASE_URL='' npm run build` | Production compile with no database. This project downloads its Google fonts at build time. |
| `npm run test:database` and `npm run test:inbox` | Existing scripts use the configured database. Run only with an isolated test database and local test server. Verify real browser layout and mobile interactions separately. |

## What to invest in next

1. **Measure missed business.** Test the review flow with service teams. Record false reminders, how long decisions take and the percentage of customers who would have paid without follow-up. Link deposits to an explicit quote ID in the accounting system before automating outcomes.
2. **Make capacity useful.** Add staff, equipment, lead time and setup windows. Show the exact constraint when a job cannot be accepted. Offer alternate dates only from verified availability.
3. **Make daily briefings actionable.** Let the meeting room read the same priorities, open a record and hand it to a person. Keep approvals in the signed dashboard. Have a fluent reviewer validate Shona and expand languages based on real demand.
4. **Test automation carefully.** Add provider-backed consent and opt-out tracking, an emergency channel pause, delivery receipts, cost limits and a retry-safe outbox. Only then run an opt-in experiment measuring net contribution after refunds, delivery cost and staff time. Use that evidence before adding forecasts or standing conversational rules.
