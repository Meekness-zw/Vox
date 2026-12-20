# Vox — AI Voice & Chat Platform

An AI-powered customer engagement platform: AI voice agents, AI chat agents,
WhatsApp, dashboard SMS, real appointment booking (Google Calendar), invoicing,
knowledge-base training, multi-language support, and conversation analytics.

The web application runs on Vercel and the real-time Python voice engine runs
on Railway. Supabase Postgres stores tenant, bot, channel, appointment,
document, billing, and audit records.

For the daily priorities dashboard, the opt-in quotation pilot and subscription rollout, see the [owner workflow guide](docs/owner-workflows.md).

## What's built

**Marketing site** (`/`)
- Landing page, `/features`, `/pricing` (Starter $99 · Growth $439 · Pro $799 · Enterprise custom)
- `/demo` — a **live, working AI chat agent**

**Product dashboard** (`/dashboard`)
- **Overview** — analytics: calls answered, conversion rate, appointments booked,
  avg. call duration, message threads, estimated sentiment, share without transfers + volume and
  outcome charts (Recharts)
- **Agents** — list + **Agent Builder** (prompt editor, voice, personality,
  language, business hours, escalation) with a **live test panel**
- **Team Inbox** — live WhatsApp, SMS, website-chat, and call timelines with
  per-user unread state, assignment, priority, internal notes, AI pause/resume,
  human replies, delivery status, and failed-transfer callback cases
- **Knowledge Base** — pasted documents, FAQs, website URLs, CSV text, and
  manual Q&A, indexed with tenant-scoped multilingual retrieval
- **SMS Messaging** — send and record messages through each workspace's assigned Twilio number
- **Settings** — team roles/permissions, integrations (CRM, calendar,
  telephony), audit log
- **Billing** — current plan, usage meters, Stripe Checkout for new subscriptions, Stripe portal for existing subscriptions,
  invoices

### Accounts & auth (multi-tenant)

Email/password auth with signed, HTTP-only session cookies. `middleware.ts`
protects `/dashboard`, and every database query is scoped to the signed-in
user's **workspace**, so data is isolated per tenant. Sign up creates a
workspace + owner; without a database the app accepts a demo login
(`demo@vox.ai` / `demo1234`).

### Native voice

The signed-in dashboard drop and authenticated embedded drop try GPT-Live
over WebRTC first. The status shows Live after the provider confirms the
session. Realtime and Backup voice identify the other available paths.
The microphone starts when a person opens the drop. Talk over a reply or
tap the drop to interrupt. Mute suspends audio input. End closes the
microphone and connection. Live closes after two minutes of inactivity
when no work is pending. Muting keeps the session open and can incur usage.

Choose **Client demo** before inviting a guest. This opens a fresh voice
session without private notes, prior turns, tools or workspace access.
Recognized spoken introductions can also open a demo. Wait for the Demo
indicator before sharing the mic. Names, who is addressed and conversational
cues help distinguish speakers on one microphone. They cannot verify identity.
End demo closes the session and clears its local transcript. Demo mode never
sends turns for personal memory, and stops if native voice is unavailable.
Regular private conversations retain workspace-scoped voice preferences.

Live uses Gleam or Meridian. Realtime uses Marin or Cedar, selected from
the configured voice gender or agent label. The original voice is kept for
backup. Use the on-screen Confirm or Cancel buttons when voice proposes a dashboard
change. Only the existing authenticated dashboard routes can execute that
change. An interruption cannot undo an action already submitted.

On Railway configure `OPENAI_API_KEY`, `VOX_BOT_SERVICE_TOKEN` and
`VOX_APP_URL`. Use the same service token on Vercel and point
`VOX_BOT_SERVICE_URL` to Railway. Live uses `gpt-live-1.1` and incurs time-based usage.
Set `VOX_LIVE_DROP=off` on Railway to use Realtime directly. The default
`VOX_REALTIME_MODEL` is `gpt-realtime` for browser fallback and phone calls. Set `VOX_REALTIME_DROP=off` or `VOX_REALTIME_CALLS=off` on Railway
to restore the earlier pipeline for that surface. Phone calls over Twilio
Media Streams pass native 8 kHz mu-law. Each caller turn checks inbox
automation and human handoff before the model speaks. Business-specific
requests use the existing knowledge and action routes. If the connection
fails, Vox switches to the backup voice. The public demo, orientation,
strategy room and Gather fallback keep their dedicated pipelines.

Run `npm run test:deployments` with both public origins configured. This
checks the deployed releases and configuration without creating a paid
session. Verify the Realtime indicator and interrupt a test reply after
each rollout. A configured key alone cannot establish available quota.

### Conversation and personalisation

The dashboard assistant learns how each signed-in person likes to work and
communicate. It applies requests such as “keep it brief” and “speak more
slowly” immediately. Postgres and a working model let it update private notes
in the background. Notes and journal entries are scoped to the user and
workspace. Support visits and bot orientation do not update personal notes.
A shared strategy thread uses only the current person's messages for style.

All customer bots use the same conversational behaviour at runtime, including
bots built before the update. Their configured personality, brand, language,
escalation rules and business knowledge still govern replies.

- The customer-facing model receives fixed style hints for length, tone and
  step-by-step delivery. Direct requests override patterns. Inferring length
  takes at least four substantive turns. A request to slow down or speed up
  also changes synthesis speed on supported voices.
- Website and messaging bots use the current thread's recent history.
  Returning phone callers with a complete international number can also
  influence style through up to 40 of their inbound turns from the preceding
  90 days, scoped to that workspace and agent. A shared phone can therefore
  share style preferences. Earlier calls contribute no names or other facts.
  Unidentified callers and previews use the current conversation only.
- The dashboard's private notes never become customer bot instructions.
  No model retraining or additional customer profile table is required.

Twilio Media Streams keeps receiving speech while a request runs. Short
acknowledgements let playback resume. A correction supersedes stale audio.
Stopping playback cannot undo work already sent to the business systems.
The browser preview and meeting room use browser speech recognition for
cut-ins where available. The older Twilio Gather fallback remains turn-based.

Deploy the web app and Python service together. The optional
`VOX_BOT_DEEP_MODEL` selects a model for comparison and decision questions
using the same provider. The dashboard separately supports
`VOX_ASSISTANT_MODEL` and `VOX_ASSISTANT_DEEP_MODEL`. Run `npm run bot:setup`
once and `npm test` for the offline conversation and simulated phone tests.

### The functional core

Everything below works locally with **zero configuration** (demo mode) and
upgrades to production services the moment you add the matching env var.

**1. AI Chat Agent** — `/api/chat` is a real streaming endpoint on the **Vercel
AI SDK (v6)**. It builds a system prompt from the selected agent's config and
grounds answers in a knowledge base. With `AI_GATEWAY_API_KEY` it streams from a
real model (default `anthropic/claude-haiku-4-5`) via the **Vercel AI Gateway**;
without a key it uses a built-in knowledge-base responder. The frontend
(`ChatPanel`, `useChat`) powers `/demo` and the Agent Builder live preview.

**2. AI Voice Agent** — a real-time **STT → LLM → TTS** phone loop over Twilio
Media Streams. Railway receives call audio continuously, transcribes with
ElevenLabs Scribe (OpenAI fallback), keeps the caller's selected English or
Shona language stable, supports interruption, and streams the assigned
ElevenLabs voice back. The older `<Gather>` loop remains as a safe fallback.

Point a Twilio number's Voice webhook at `/api/voice/incoming` and call it. It
shares the Python reply engine and approved knowledge with the chat agent. The dialed number is looked up in `phone_numbers`
(`src/lib/repository.ts`'s `getRoutingForNumber`) to resolve the right
workspace + agent, so each business's own number reaches its own agent,
knowledge base, calendar, and invoices — not a shared demo workspace.

**3. Messaging + human takeover** — `POST /api/whatsapp/incoming` and
`POST /api/sms/incoming` run the same agent brain over the Twilio sender
assigned to that workspace. Every turn is appended to tenant-scoped message
rows instead of relying on one mutable transcript blob. A confirmed request
for a person pauses AI, alerts active Owners/Admins/Agents, and moves the case
to `/dashboard/conversations`. Staff can claim it, add private notes, reply via
the original WhatsApp/SMS sender, see Twilio delivery state, resolve it, and
explicitly return it to AI. Website widgets poll the same public timeline so a
staff reply appears in the visitor's existing chat. Failed live-call transfers
become high-priority callback cases.

**4. Real appointment booking (Google Calendar)** — agents can actually book,
not just talk about it. `src/lib/agent-tools.ts` exposes `check_availability`
and `book_appointment` as AI SDK tool calls (`src/lib/agent-runtime.ts`); Google
account **OAuth** is per-workspace (`/api/integrations/google/connect` +
`/callback`, wired into Settings → Integrations). Without a connected calendar,
availability uses that workspace's selected days, hours, timezone, and existing
appointments. With Google connected it also excludes Google busy periods and
creates a real event. Concurrent reservations are locked to prevent double
booking. See `/dashboard/appointments`.

**5. Invoices (PDF + email)** — once a service/price is agreed, agents call
`create_invoice` (`src/lib/agent-tools.ts`) to generate a PDF (`pdf-lib`) and
email it (`resend`) to the client. Without `RESEND_API_KEY` the invoice is
still created and downloadable from `/dashboard/invoices` (or
`/api/invoices/[id]/pdf`), just not auto-emailed. These are **client-facing**
invoices (`client_invoices` table / `ClientInvoice` type) — distinct from
Vox's own Stripe subscription invoices on the Billing page.

Tool-calling is only enabled for authenticated workspace conversations (real
phone calls, WhatsApp, and signed-in dashboard chat) — the public marketing
`/demo` stays read-only so an anonymous visitor can't create real appointments
or invoices.

**6. Database** — set `DATABASE_URL` (Supabase Postgres) and the dashboard reads
all client and admin data from Postgres; the
Agent Builder's **Save** writes through a server action. Initialize an isolated
database with `npm run db:migrate` after verifying the target. The optional
`/api/admin/seed` POST requires an authenticated administrator and is disabled in production.

Without `DATABASE_URL`, the same repository (`src/lib/repository.ts`) transparently
returns in-memory demo data. The live **System status** panel on the dashboard
overview shows which services are connected vs. running in demo mode.

**7. RAG knowledge base** — the Knowledge page ingests URLs or pasted content:
text is fetched/cleaned, chunked, embedded, and stored in Postgres with
**pgvector** + a generated `tsvector`. `src/lib/rag.ts` retrieves the most
relevant chunks per turn — **vector similarity** when embeddings are available,
**full-text search (OR-ranked)** as the always-on fallback — and injects them
into the agent's system prompt. So agents answer from *your* content, on both
chat and voice.

**8. Real conversations & analytics** — completed voice calls and authenticated
chats are persisted as `conversations` (transcript + heuristic summary,
sentiment, outcome, action items; see `src/lib/conversation.ts`). The dashboard
overview's KPIs and charts are computed live from those rows via SQL
aggregations (`src/lib/analytics.ts`) — calls answered, conversion rate,
appointments booked, avg. duration, message threads, inferred sentiment, share without transfers, plus a
14-day volume series and outcome breakdown.

## Getting started

```bash
npm install
cp .env.example .env.local   # optional — app runs in demo mode without it
npm run dev                  # http://localhost:3000
```

Build: `npm run build` · Start: `npm start`

## Configuration (all optional)

See `.env.example` for the full list. Set `AI_GATEWAY_API_KEY` to route agents
through a real model, `TWILIO_ACCOUNT_SID`/`TWILIO_AUTH_TOKEN`/
`TWILIO_PHONE_NUMBER`/`TWILIO_WHATSAPP_NUMBER` for voice, SMS, and WhatsApp,
`GOOGLE_CLIENT_ID`/`GOOGLE_CLIENT_SECRET`/`TOKEN_ENCRYPTION_KEY` for Google
Calendar booking, `RESEND_API_KEY` to email invoices, and the `STRIPE_*` keys
to enable real checkout on the Billing page.

## Tech stack

- **Next.js 16** (App Router, Turbopack) + **React 19** + **TypeScript**
- **Tailwind CSS v4** with a custom token-based design system (light/dark ready)
- **Vercel AI SDK v6** + AI Gateway for the chat agent
- **Recharts** for analytics
- **lucide-react** icons
- **Python 3.12 + FastAPI** for the bot reasoning and generation engine

## Managed bot-building workflow

Vox now separates the product UI from the bots. Next.js owns onboarding,
accounts, the admin review queue, channels, and records. The Python service in
`bot-service/` owns prompt construction, multilingual behavior, model calls,
and bot generation.

The brief at `/dashboard/request-bot` asks narrow, specific questions rather
than one "tell us about your business" box, because prose produces a bot that
cannot answer customers. It captures what the business does, who it serves,
where it operates, services with prices, how customers pay, how they book, the
questions customers ask most, and the things the bot must never say. Answers are
composed by `src/lib/bot-brief.ts` into labelled sections under the stored
`description` and `services` fields, which `/v1/build` reads back as the bot's
knowledge. Optional answers left blank are dropped rather than stored as empty
headings.

Clients submit a brief at `/dashboard/request-bot`. Vox staff listed in
`VOX_ADMIN_EMAILS` review it at `/dashboard/admin/requests`, generate a draft
through Python, test and improve it in the existing Agent Builder, and then
publish it. The lifecycle is `submitted → under review → building → testing →
approved → live`, with `changes requested` available when client input is
needed.

Run both processes locally. The first command is only needed once:

```bash
npm run bot:setup
npm run dev:all
```

`dev:all` starts Next.js on port 3000 and the Python bot engine on port 8000.
Running only `npm run dev` does not start the bot engine. For model-generated
answers rather than the fast offline responder, set `AI_GATEWAY_API_KEY` (or
`OPENAI_API_KEY`) in `.env` before starting both services.

## Bot identity and WhatsApp branding

Each workspace controls how its bot appears, and clients manage this for their
own bot without staff involvement — agent editing is workspace-scoped, so no
extra role is required.

- **Agent name and profile picture** — set in the Agent Builder under Identity.
  The picture must be a public `https` image URL; it is shown in the team inbox
  and the website chat widget, falling back to initials when unset or unreachable.
- **WhatsApp business profile** — `/dashboard/settings` holds the display name,
  logo, about text, description, website, and industry.

The WhatsApp profile only reaches customers once the workspace owns an approved
WhatsApp sender. On Twilio's shared sandbox every chat shows Twilio's own name
and picture regardless of what is saved here, so details entered on the sandbox
are stored and pushed automatically when the workspace's own sender goes live.
Meta reviews display-name changes before they appear to customers, so a
successful save means "submitted and accepted", not "already visible".

## Business strategist chat

`/dashboard/business` opens with a private strategy chat where an owner can ask
things like "where am I losing sales?" or "plan my posts for the next two
weeks". Answers are grounded in that workspace's own company profile,
aggregate bookkeeping totals, conversation activity, and previous analyses —
never customer records or individual ledger rows, matching the research
boundary below.

Vox staff get the same engine at `/dashboard/admin/operations`, with a client
picker so they can advise a specific workspace. The API pins everyone else to
their own workspace: a supplied `workspaceId` is only honoured for emails in
`VOX_ADMIN_EMAILS`. Access requires Owner, Admin, or Bookkeeper, since the
strategist discusses finances.

Web search is opt-in per message. Ordinary turns cost one model call with no
search; ticking the box adds live market evidence with citations, and costs
more. Set `VOX_STRATEGIST_MODEL` on Railway to override the model, and run
`npm run test:strategist` to check the access guards.

## Growth Studio and social publishing

`/dashboard/strategy` is the private execution workspace for owners and admins.
It keeps strategist conversations, connects Facebook Pages and linked Instagram
professional accounts, stores campaign drafts, requires explicit approval, and
tracks delivery separately for every account. Social access tokens are encrypted
with `TOKEN_ENCRYPTION_KEY` and never returned to the browser.

Configure these variables on Vercel:

```env
META_APP_ID=...
META_APP_SECRET=...
META_GRAPH_VERSION=v23.0
CRON_SECRET=use-a-long-random-value
```

In the Meta developer app, add this exact OAuth redirect URL:
`https://YOUR-VOX-DOMAIN/api/integrations/meta/callback`. Request Page and
Instagram content-publishing permissions and complete Meta App Review before
connecting client accounts outside the app's test roles.

Call `GET /api/automation/social/run` every five minutes from a trusted scheduler
with `Authorization: Bearer <CRON_SECRET>`. Vercel Cron on a plan that supports
that frequency or Railway Cron can do this. Publishing remains disabled per
workspace until an owner enables it, and only individually approved scheduled
posts execute. Facebook supports text or image posts; Instagram requires a
public HTTPS image URL. LinkedIn, X, and TikTok are represented by the same data
model but require their own provider approval and adapters before they are shown
as connectable accounts.

## Private Business Copilot

Owners, Admins, and Bookkeepers can open `/dashboard/business` to record
balanced cashbook income/expenses, review cash/revenue/expense/profit totals,
create evidence-based SWOT reports, and run cited sales-growth research. The
financial tools are deliberately private and are never exposed to public voice,
chat, SMS, or WhatsApp callers. Research sends the approved company profile and
aggregate totals only—never customer-level ledger records.

Apply the tenant-scoped accounting and research schema with `npm run db:migrate`.
Vercel uses `VOX_RESEARCH_DAILY_LIMIT` (default 20 per workspace per UTC day)
for cost control. Railway needs `OPENAI_API_KEY`; AI Gateway alone can answer
normal bot conversations but cannot run the hosted web-search tool. The
cashbook is a real balanced ledger, but it is not yet bank reconciliation,
tax filing, payroll, or a replacement for a professional accountant.

## Deploying to Vercel

```bash
vercel
```

Add `AI_GATEWAY_API_KEY` (and any `STRIPE_*` keys) in Project → Settings →
Environment Variables. On Vercel, the AI Gateway also works via the platform's
OIDC token without an explicit key.

## Production notes

Auth + multi-tenancy, RAG, conversation capture, analytics, Team Inbox human
takeover, Media Streams voice, SMS, WhatsApp, Google Calendar, documents,
Stripe, Twilio number purchasing, and WhatsApp sender onboarding are wired
end-to-end.

- **Secrets are mandatory** — configure `SESSION_SECRET`,
  `VOX_BOT_SERVICE_TOKEN`, `TWILIO_AUTH_TOKEN`, and `TOKEN_ENCRYPTION_KEY` in
  the relevant Vercel/Railway projects. Webhooks and the Python service fail
  closed in production when verification secrets are absent.
- **Number ownership** — a client's existing number must be ported to Twilio or
  forwarded to the Twilio number assigned to its bot. WhatsApp numbers go
  through Meta/Twilio verification before Vox can activate them.
- **WhatsApp client onboarding** — Vox is an ISV when it registers senders for
  other businesses. The first sender for each customer requires Meta Embedded
  Signup, Twilio Tech Provider approval, and a customer Twilio subaccount. The
  Senders API controls in the admin dashboard handle OTP and additional-sender
  registration after that external onboarding is complete.
- **Model-generated summaries** — `analyzeConversation` is heuristic; swap in a
  model pass (the seam is `src/lib/conversation.ts`) when the gateway is funded.
- **PDF ingestion** — the knowledge base ingests URLs and pasted text today;
  binary PDF upload/parsing is not implemented.
- **Plan limits** — live usage is reported from database records. Add hard
  quota enforcement if a plan must stop answering immediately at its limit.
- **Optional services** — Resend and Stripe can remain unset during testing;
  PDF creation, calls, WhatsApp, CRM webhooks, and calendar booking still work.

> Intentionally **not** built (per the requirements): website builder, lead
> finder, proposal generator, agency/reseller/affiliate programs, white-label
> dashboards, and other marketplace features.
