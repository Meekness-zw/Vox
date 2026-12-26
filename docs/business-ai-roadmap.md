# Auvryx Business AI roadmap

Starter ($99) is the AI receptionist. Growth ($439), Pro ($799) and Enterprise
(custom) add the Business AI: a partner that runs the back office, learns the
business, and can be met with and called.

Ticked items are built and checked. Each stage ships on its own so it can be
tested before the next one starts.

## Plans

| Plan | Price | What it does |
| --- | --- | --- |
| Starter | $99 | AI receptionist: calls, website chat, SMS, bookings, call summaries |
| Growth | $439 | Everything in Starter plus the Business AI |
| Pro | $799 | Growth with more volume, unlimited agents, custom branding |
| Enterprise | Custom | Custom deployment, integrations and support |

## Stage 1: plan locks and the meeting room

- [x] New plan line-up and prices ($99 / $439 / $799 / Custom)
- [x] Pricing page shows which Business AI features are live and which are coming soon
- [x] One place that decides what each plan unlocks (`src/lib/entitlements.ts`)
- [x] Starter workspaces see Business AI pages locked, with an upgrade screen
- [x] Business AI actions and APIs refuse Starter workspaces on the server, not just in the menu
- [x] Meeting room page: the day's report (activity, bookings, money) beside the bot
- [x] Voice meeting in the browser: the bot opens with a briefing, then you talk it through hands-free
  (built; needs the Railway backend connected to hear a real answer)
- [x] Typed questions in the meeting for when you cannot talk
- [x] Meeting replies are short spoken sentences, not written reports
  (instruction sent with every meeting turn; check the tone once the backend is connected)
- [ ] Create the $439 Growth price in Stripe and set `STRIPE_PRICE_GROWTH` (owner task)
- [x] Connect the Railway backend so the meeting has a brain

- [x] Demo account signs in as the Owner, so the demo shows the Business AI

## The AI drop (dashboard assistant)

- [x] A water drop on every dashboard page for Growth and up, once a bot is live; the Auvryx admin gets the operations AI
- [x] Voice first: no chat screen unless asked; live ElevenLabs voice streamed sentence by sentence
- [x] Greets straight away; says when it needs a moment; answers within about ten seconds
- [x] Talks like a colleague, not a service desk, and learns how each person likes to talk
- [x] Pulls up records, opens pages and documents, and does tasks after a spoken OK
- [x] Cut in by just talking; the drop moves with the voice
- [x] Customize: colour, size, movement, shimmer, glow, corner, and the voice (male or female, any voice in the ElevenLabs account)
- [ ] Customizations follow the person across devices (saved per device for now)

### A right hand, not a search box

- [x] Thinks and challenges: pushes back on weak plans, brings its own ideas, never repeats the same answer
- [x] Keeps learning how each person works (decisions, how they handle clients, standing rules), not just how they talk; "remember" saves a note on the spot
- [x] Remembers past conversations: what was discussed, decided and left open, and picks the threads back up
- [x] Learns from every conversation when it ends, including how they want answers structured
- [x] Admin AI knows it oversees the whole operation: idle bots, busiest bots, billing problems, builds
- [x] Admin: "we have a new client" → sets up the workspace, plan, profile, bot request and owner invite, then builds the bot in the background
- [x] Background work: the drop announces when it's done (spoken if open, a badge if closed)
- [x] Edit company profiles, add or delete knowledge, export any records as a spreadsheet
- [x] Always listening, even while it talks; answers the moment you pause
- [x] Accurate live transcription (ElevenLabs Scribe); unsure words are flagged so it asks instead of guessing
- [x] Starts talking over it and it pauses at once; keep talking and it hands over, say "go on" and it carries on
- [x] Its own voice is cancelled out of the microphone (played as call audio), and the mic tells the person apart from its leaking voice
- [x] Thinks before reacting to an interruption: ignores side conversations, carries on after "go on", adjusts to corrections, and finishes the current task before a new request
- [x] The assistant has a name and answers to it: Charlie on the admin; clients name theirs in the bot request form, in Settings, or when the admin onboards them, and the bot takes the same name
- [x] One voice for the AI everywhere: the voice picked in the drop is saved for the whole business and used by the drop, the meeting room and the drop on their own site, on every device
- [x] Stays quiet unless spoken to: after a pause it checks whether they were talking to it (not to someone else) before answering; "end the chat" closes the drop until it is tapped again
- [x] Keeps listening when the chat screen is closed; shows a hint when it decides something was not meant for it
- [x] The admin AI takes a bot all the way live: launch checklist, test the bot as a customer, edit it, connect a phone number (or buy one), WhatsApp and the website, email the client for what is missing, go live, and email the owner their invitation
- [x] The drop on a client's own website sees the page it sits on (address, title, visible text) and can open other pages of their site; the conversation carries over
- [x] Connected systems: a business connects its other software's API in Settings; the AI looks things up there, and changes things only if allowed and confirmed
- [x] Google sign-in creates an account from either page, joins an invited business, and returns to where sign-in started (needs GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET in Vercel)
- [x] SEO for Google Search Console: sitemap.xml, robots.txt, canonical links, keywords, Open Graph/Twitter share image, JSON-LD (organization + plans), web manifest; dashboard, invites and embeds kept out of search
- [x] Two speeds: quick answers straight away, real thinking ("let me think that through") only when it's needed
- [x] Talks about anything: searches the web live for news, markets and what's happening in an industry
- [x] Careful with anything permanent: checks it's the exact right item, and deletes need a clear "confirm"
- [ ] Set the deeper-thinking model on Railway (`VOX_ASSISTANT_DEEP_MODEL`)
- [ ] Delete or void invoices, documents and appointments; manage numbers and WhatsApp from the drop

### The drop on a client's own admin dashboard

- [x] Client switches it on in Settings, lists their website domains, and pastes one script tag (off by default)
- [x] Sign in with an Auvryx pop-up once; the drop remembers them for 30 days
- [x] Seamless sign-in: the client's server signs a short pass with their secret, so no pop-up
- [x] Pages and documents open in Auvryx in a new tab; the key can be reset at any time
- [x] Database tables created live (`npm run db:migrate`)

## The admin AI as a right hand

- [x] Sees server errors, bot service warnings and failed jobs, and checks one client's health
- [x] Merges a client's two accounts into one; sign-up no longer makes a second account for someone invited
- [x] Looks up the database and runs migrations: tried and undone first, copied, then confirmed
- [x] Reads the code, has fixes written and tested, publishes and undoes them on the owner's word
- [x] Error and snapshot tables created live (`npm run db:migrate`)
- [ ] `GITHUB_CODE_TOKEN` on Vercel and `ANTHROPIC_API_KEY` in GitHub Actions secrets (owner task)

## Bot orientation (new bot interviews the owner)

- [x] "Start orientation" on each bot's page, for the owner or an admin
- [x] A spoken meeting in the bot's own voice: what the business does, the vision, services, prices, policies, tone
- [x] The bot asks for anything it is missing; the list shows beside the meeting
- [x] What it learns is saved as it goes and added to the knowledge base, replacing the previous notes
- [x] Pause and continue later; redo when the business changes
- [x] Database table created live (`npm run db:migrate`)
- [ ] Prompt the owner to run orientation when a bot first goes live

## Stage 2: social inboxes

- [x] One inbox for Instagram DMs, Facebook Messenger and WhatsApp
- [x] Meta webhooks for Instagram and Messenger messages
- [x] The bot replies on those channels with the same knowledge as the receptionist
- [x] Hand a conversation to a person, and back to the bot
- [x] Each client switches bot replies on or off per Instagram / Facebook account (Growth Studio), off by default
- [x] Privacy Policy, Terms and data deletion pages; Meta deauthorize and data deletion callbacks
- [x] Clients warned when no assistant is active, or when Meta stops accepting a connection
- [x] Automated test standing in for Meta (`npm run test:meta`)
- [ ] Live test with a real Page and Instagram account (needs META_APP_SECRET and the webhook set in the Meta dashboard)
- [ ] Meta app review for `instagram_manage_messages` and `pages_messaging` (owner task, takes days to weeks)
- [x] Stop scheduled social posts for workspaces that drop to Starter
- [ ] Other platforms that allow bots (Telegram, TikTok business messaging) once the first three are solid

## Stage 3: inventory

- [ ] Common inventory model: products, variants, stock levels, prices
- [ ] Spreadsheet / CSV upload and Google Sheets sync
- [ ] Shopify
- [ ] Square and Lightspeed POS
- [ ] QuickBooks, Xero and Zoho Inventory
- [ ] General connector (webhook / API) for any other system
- [ ] The bot answers "do you have it in stock?" and warns about low stock
- [ ] Sales the bot makes or books reduce stock

## Stage 4: bookkeeping that runs itself

- [ ] Inventory sales and purchases post to the cashbook automatically
- [ ] Two-way sync with QuickBooks, Xero and Zoho Books
- [ ] Monthly profit and loss, cash flow and stock value reports

## Stage 5: learning and tasks

- [ ] Business memory: the bot keeps facts it learns from the owner, chats and reports
- [ ] Owner can see, correct and delete what it has learnt
- [ ] Task list: give the bot a task in words, it plans the steps and reports back
- [ ] Tasks can use every connected system (inventory, books, social, calendar, SMS)
- [ ] Recurring tasks ("every Monday, send me last week's numbers")
- [ ] Approval step before the bot spends money or posts publicly

## Stage 6: calls with the bot

- [ ] Phone the business AI from your own phone (Twilio number for owners)
- [ ] The bot can phone the owner with an alert or a scheduled briefing
- [ ] Meeting notes and action items saved after every meeting and call
