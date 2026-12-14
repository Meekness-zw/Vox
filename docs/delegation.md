# Tasks and permissions

## Operating model

Owners set action permissions under Dashboard → Tasks & permissions. Defaults are Ask first for private changes, Automatic for customer bookings and Ask first for customer invoices and documents. Individual customer bots can require approval or refuse an action even if the workspace normally allows it. Owners and admins can approve a customer request. A person can review their own private assignments. Support sessions cannot edit policy or submit delegated plans.

Private automatic actions apply to the owner's signed-in text assistant and approved plans. Direct voice, embedded sessions, non-owner users and platform work in a different workspace still require confirmation for changes. The owner's Never rule is checked again before execution. A rule suggestion opens a form. The owner must review and save it. Conversation memory and feedback cannot grant authority.

The per-invoice limit is in USD. Above it an automatic request requires approval. This controls individual invoices only. It does not validate prices against a catalogue or enforce a cumulative spending limit. Leave public invoices on Ask first unless the business can safely accept caller-supplied details. External APIs still require the system's own changes switch and explicit approval. Limit each credential to the appropriate operations. A native action rule cannot control the meaning of an arbitrary API path.

## Assignments

Ask the dashboard assistant to queue a sequence of up to eight concrete actions. Supply all inputs for each step, including a time zone for future work. Examples include building a bot followed by a test with a sample question, booking an appointment followed by preparing a quotation, or a single reminder for tomorrow. The assistant can look up missing information before proposing a plan. A plan cannot substitute output from one step into a later argument or invent new tools.

Confirming a plan queues it. A step with Ask first waits in Tasks for separate review. A worker checks current account access, policy and the proposed summary, then advances in order. A failed, partial, cancelled, blocked or unverified step stops dependent work. Review the destination before resubmitting an uncertain operation. Completed steps stay in place. Cancelling only affects pending steps.

A conditional SQL update claims each step once. Matching direct automatic submissions are suppressed within a calendar minute. There is no global exactly-once guarantee across external services. A lost reply after a remote write can leave an uncertain outcome. Queued steps survive restarts. Interrupted writes are never replayed automatically. After 15 minutes without completion the worker marks them unverified. Pending approvals expire after seven days. Raw execution arguments are cleared when steps settle or expire. Summaries and result records remain in workspace history and may include customer details.

The Tasks page shows up to 80 recent records with approvals first. Completed private tasks accept feedback in the user's working memory. The opt-in owner briefing uses the existing assistant notification channel after 06:00 UTC. It counts upcoming appointments, invoices marked sent for more than a week and outstanding approvals. A sent invoice is not proof of debt. Reminders are in-app. No customer outreach is triggered by the briefing.

## Release sequence

1. Apply the additive schema with the existing `npm run db:migrate` against the intended database before publishing the web app. The new tables are `assistant_rules` and `assistant_steps`. Their row-level security is enabled. The app needs its normal server database role.
2. Publish the web and Python services. The services derive a task-only key from their shared `VOX_BOT_SERVICE_TOKEN`. If no service token is configured, set a matching private `CRON_SECRET` on both. On the Python service set the existing `VOX_APP_URL` to the canonical HTTPS dashboard origin and set `VOX_TASK_CLOCK=1`. The clock runs a check about once a minute. Alternatively, leave the clock disabled and schedule an authenticated GET to `/api/automation/tasks` using the web service’s bearer cron secret. Verify `task_clock_healthy` in Python health when using the built-in clock. Use one scheduler. No secret belongs in a client-side variable.
3. In a test workspace, queue a reminder and check the notification after closing and reopening the assistant. Test a customer request with approval required, disable that action before approval, and verify it is blocked. Test a low-value invoice with a test email destination before allowing any automatic invoice issuance. Confirm that the next step waits if email was unsuccessful.
4. To pause scheduled execution, disable the scheduler. Cancel outstanding work in Tasks and set permissions to Never to block new changes. Disabling the clock alone does not stop immediate work or manual checks. Keep the tables when rolling back.

## Local verification

`npm test` covers the pure policy and outcome rules as well as the existing conversation tests. The queue suite exercises the real SQL in a temporary PostgreSQL-compatible database using a small tagged-template adapter. It does not require or contact the deployment database.

```sh
scratch=$(mktemp -d)
npm install --prefix "$scratch" --ignore-scripts --no-audit --no-fund @electric-sql/pglite@0.6.3 tsx@4.23.16
cp scripts/test-delegation-db.mjs "$scratch/"
"$scratch/node_modules/.bin/tsx" "$scratch/test-delegation-db.mjs"
```
