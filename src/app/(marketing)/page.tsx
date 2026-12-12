import type { Metadata } from "next";
import Link from "next/link";
import { SITE_DESCRIPTION, SITE_URL } from "@/lib/site";
import {
  Phone,
  MessageSquare,
  CalendarCheck,
  BookOpen,
  BarChart3,
  ArrowUpRight,
  Send,
  Webhook,
  Check,
  ArrowRight,
  Play,
  Plus,
  MessageCircle,
  WandSparkles,
  Presentation,
  Receipt,
  Megaphone,
  Inbox,
  Boxes,
  ListChecks,
} from "lucide-react";
import { PricingCards } from "@/components/marketing/pricing-cards";
import { INTEGRATION_MARKS } from "@/components/marketing/brand-marks";
import { HeroPhoto } from "@/components/marketing/hero-photo";
import Image from "next/image";
import { cn } from "@/lib/utils";

/** Every plan: the AI that answers your customers. */
const coreFeatures = [
  {
    icon: Phone,
    title: "Answers every call",
    desc: "Picks up 24/7 in a natural voice, answers questions from your own information, takes messages and transfers to your team when needed.",
  },
  {
    icon: MessageSquare,
    title: "Website chat, WhatsApp and SMS",
    desc: "The same assistant replies on your website, WhatsApp and text messages, so customers get one consistent answer wherever they ask.",
  },
  {
    icon: CalendarCheck,
    title: "Books appointments",
    desc: "Checks your real availability and books straight into your calendar while the customer is still on the line.",
  },
  {
    icon: BookOpen,
    title: "Knows your business",
    desc: "Learns from your documents, FAQs, price lists and website, and answers in your customer's language.",
  },
  {
    icon: Inbox,
    title: "One team inbox",
    desc: "Every call and chat is saved with a summary. Your team can step into any conversation and hand it back to the AI.",
  },
  {
    icon: BarChart3,
    title: "See what's working",
    desc: "Calls answered, bookings made, leads captured and customer satisfaction, in one dashboard.",
  },
];

/** Growth and above: the AI that helps run the business. */
const businessFeatures = [
  {
    icon: Presentation,
    title: "Meet with your AI",
    desc: "Open the meeting room and your AI briefs you on the day: activity, bookings and money. Then talk it through out loud.",
  },
  {
    icon: Receipt,
    title: "Bookkeeping and cashbook",
    desc: "Record income and expenses, track cash, and ask for an analysis of how the business is doing.",
  },
  {
    icon: Send,
    title: "Invoices and documents",
    desc: "Create invoices and business documents in minutes, ready to send.",
  },
  {
    icon: Megaphone,
    title: "Growth Studio",
    desc: "Plan your marketing with a business strategist, then schedule and publish posts to Facebook and Instagram.",
  },
];

/** Being added to Growth and above. */
const comingSoon = [
  { icon: MessageCircle, title: "Instagram and Messenger inbox", desc: "Your AI answers DMs, with an on/off switch for each account." },
  { icon: Boxes, title: "Inventory sync", desc: "Shopify, Square, QuickBooks, Xero, spreadsheets and more, so it knows what's in stock." },
  { icon: ListChecks, title: "Tasks and phone calls", desc: "Hand it jobs to do, and phone your AI, or let it call you with a briefing." },
];

const steps = [
  {
    n: "01",
    title: "Tell it about your business",
    desc: "Upload documents, paste your FAQs and prices, or add your website. Auvryx learns it privately for your business only.",
  },
  {
    n: "02",
    title: "Configure & connect",
    desc: "Pick a voice and personality, set your hours and when to hand over to a person, and connect your number and calendar.",
  },
  {
    n: "03",
    title: "Go live, then grow",
    desc: "It answers every call and chat from day one. On Growth, it also keeps your books, prepares invoices and meets with you about the business.",
  },
];

export const metadata: Metadata = {
  description: SITE_DESCRIPTION,
  alternates: { canonical: "/" },
};

// Structured data so Google understands who Auvryx is and what it sells.
const jsonLd = {
  "@context": "https://schema.org",
  "@graph": [
    {
      "@type": "Organization",
      "@id": `${SITE_URL}/#organization`,
      name: "Auvryx",
      url: SITE_URL,
      logo: `${SITE_URL}/icon.png`,
    },
    {
      "@type": "WebSite",
      "@id": `${SITE_URL}/#website`,
      name: "Auvryx",
      url: SITE_URL,
      publisher: { "@id": `${SITE_URL}/#organization` },
    },
    {
      "@type": "SoftwareApplication",
      name: "Auvryx",
      applicationCategory: "BusinessApplication",
      operatingSystem: "Web",
      url: SITE_URL,
      description: SITE_DESCRIPTION,
      publisher: { "@id": `${SITE_URL}/#organization` },
      offers: [
        { "@type": "Offer", name: "Starter", price: "99", priceCurrency: "USD" },
        { "@type": "Offer", name: "Growth", price: "439", priceCurrency: "USD" },
        { "@type": "Offer", name: "Pro", price: "799", priceCurrency: "USD" },
      ],
    },
  ],
};

export default function LandingPage() {
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      {/* Hero: a cobalt card with a cut top-right corner and the VR portrait
          set into its right side. */}
      <section className="mx-auto max-w-[120rem] px-3 pt-3 sm:px-4 lg:pt-0">
        <div className="relative rounded-[2rem] text-white lg:h-[clamp(36rem,36.3vw,42rem)]">
          <div className="hero-cobalt absolute inset-0 rounded-[2rem]" aria-hidden="true" />

          <div className="relative flex h-full flex-col justify-between gap-12 px-6 pb-10 pt-12 sm:px-[4.2%] sm:pb-14 sm:pt-16">
            <div className="relative z-20 max-w-xl">
              <h1 className="text-[clamp(3rem,5.4vw,6.25rem)] font-medium uppercase leading-[1.02] tracking-[-0.035em]">
                <span className="block">Answering</span>
                <span className="flex items-center gap-[0.22em]">
                  <span className="flex shrink-0 items-center" aria-hidden="true">
                    <IconBubble className="bg-ink text-white"><Phone /></IconBubble>
                    <IconBubble className="-ml-[0.2em] bg-signal text-ink"><MessageCircle /></IconBubble>
                    <IconBubble className="-ml-[0.2em] bg-white text-ink"><Plus /></IconBubble>
                  </span>
                  Booking
                </span>
                <span className="block">Growing</span>
                <span className="sr-only">: an AI that answers your customers and helps run your business.</span>
              </h1>
              <p className="mt-5 max-w-sm text-[17px] leading-7 text-white/75 lg:text-lg">
                An AI that answers your calls, chats and WhatsApp around the clock,
                and helps run the business behind them: your books, invoices,
                marketing and a daily meeting with you.
              </p>
            </div>

            <div className="relative z-20 flex items-center gap-1.5">
              <Link
                href="/signup"
                className="group inline-flex h-[clamp(2.75rem,3.4vw,3.25rem)] items-center gap-2 rounded-full px-6 text-[clamp(1rem,1.15vw,1.15rem)] font-medium liquid-glass focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/50"
              >
                Get Started
                <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
              </Link>
              <CircleLink href="/demo" label="Hear a live call">
                <Play className="fill-current" />
              </CircleLink>
              <CircleLink href="/demo" label="Chat with the agent">
                <MessageSquare />
              </CircleLink>
            </div>
          </div>

          <HeroPhoto />
        </div>
      </section>

      {/* Three cards under the hero */}
      <section className="mx-auto max-w-[120rem] px-3 pt-2 sm:px-4">
        <div className="grid gap-3 lg:h-[clamp(24rem,27vw,30.5rem)] lg:grid-cols-[1fr_1fr_1.52fr]">
          {/* Measured */}
          <div className="glass-dark flex min-h-[24rem] flex-col justify-between rounded-[2rem] p-8 text-white sm:p-10">
            <div>
              <p className="font-mono text-xs uppercase tracking-[0.08em] text-white/60">Coverage, measured</p>
              <p className="mt-6 max-w-sm font-heading text-[clamp(1.25rem,1.6vw,1.65rem)] font-semibold leading-[1.25] tracking-[-0.01em]">
                See how your AI answers, books and keeps the business moving, day and night.
              </p>
            </div>
            <div className="flex items-end">
              <div className="pr-8">
                <p className="text-[15px] text-white/60">Availability</p>
                <p className="mt-3 flex items-baseline font-light leading-none tracking-[-0.04em]">
                  <span className="text-[clamp(3.5rem,5vw,5.6rem)]">24</span>
                  <span className="ml-1 text-[clamp(1.6rem,2.2vw,2.5rem)]">/7</span>
                </p>
              </div>
              <span className="mb-2 h-10 w-px bg-white/25" aria-hidden="true" />
              <div className="pl-8">
                <p className="text-[15px] text-white/60">Channels</p>
                <p className="mt-3 flex items-baseline font-light leading-none tracking-[-0.04em]">
                  <span className="text-[clamp(3.5rem,5vw,5.6rem)]">4</span>
                  <span className="ml-1 text-[clamp(1.6rem,2.2vw,2.5rem)]">ch</span>
                </p>
              </div>
            </div>
          </div>

          {/* Demo card */}
          <div className="relative flex min-h-[24rem] flex-col justify-between overflow-hidden rounded-[2rem] border border-white/70 bg-white/65 p-8 shadow-[0_10px_40px_rgba(15,35,80,0.08)] backdrop-blur-xl sm:p-10">
            <div className="pointer-events-none absolute inset-y-0 right-0 w-[62%]" aria-hidden="true">
              <Image
                src="/vr-woman-original.webp"
                alt=""
                fill
                sizes="(min-width: 1024px) 18vw, 60vw"
                className="object-cover object-[50%_25%]"
              />
              <div className="absolute inset-0 bg-gradient-to-r from-white/90 via-white/20 to-transparent" />
            </div>
            <Link
              href="/demo"
              aria-label="Play the live demo"
              className="liquid-glass-dark flex size-[clamp(2.75rem,3.2vw,3.25rem)] items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-cobalt/40"
            >
              <Play className="size-5 translate-x-px fill-current" />
            </Link>
            <p className="relative max-w-[13rem] text-[clamp(1.1rem,1.35vw,1.35rem)] leading-[1.3] text-ink">
              Hear how Michael answers, books, and follows up.
            </p>
          </div>

          {/* Lime card */}
          <div className="relative flex min-h-[24rem] flex-col justify-between overflow-hidden rounded-[2rem] bg-gradient-to-b from-[#f2f8e6] via-[#e1f6a4] to-[#c4ef4c] p-8 text-ink sm:p-10">
            <svg
              viewBox="0 0 800 300"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-x-0 top-[42%] h-[38%] w-full"
              aria-hidden="true"
            >
              <path d="M0 200 C 140 200, 200 60, 330 110 S 520 260, 640 150 S 760 90, 800 120" fill="none" stroke="#ffffff" strokeOpacity="0.8" strokeWidth="2" />
              <path d="M0 160 C 120 240, 230 220, 330 150 S 540 60, 660 170 S 770 210, 800 190" fill="none" stroke="#a9d23a" strokeOpacity="0.55" strokeWidth="2" />
            </svg>
            <Bloom className="pointer-events-none absolute -bottom-2 right-[4%] h-[82%] w-auto" />
            <p className="relative max-w-md font-heading text-[clamp(1.75rem,2.4vw,2.4rem)] font-semibold leading-[1.15] tracking-[-0.02em]">
              Answers your customers. Then helps run the business.
            </p>
            <div className="relative flex gap-3">
              <Link
                href="/features"
                aria-label="See all features"
                className="liquid-glass-dark flex size-[clamp(3.5rem,4vw,4.5rem)] items-center justify-center rounded-2xl"
              >
                <WandSparkles className="size-7" />
              </Link>
              <Link
                href="/demo"
                aria-label="Try the live demo"
                className="liquid-glass-dark flex size-[clamp(3.5rem,4vw,4.5rem)] items-center justify-center rounded-2xl"
              >
                <WandSparkles className="size-7" />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Integrations marquee */}
      <section className="mx-auto max-w-7xl px-3 pt-3 sm:px-4 sm:pt-4">
        <div className="glass flex flex-col gap-6 rounded-[1.75rem] px-8 py-7 md:flex-row md:items-center">
          <p className="shrink-0 font-mono text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
            Works with the tools
            <br className="hidden md:block" /> you already use
          </p>
          <div className="relative flex-1 overflow-hidden [mask-image:linear-gradient(to_right,transparent,black_10%,black_90%,transparent)]">
            <div className="motion-safe-anim flex w-max animate-[marquee_32s_linear_infinite] gap-12">
              {[0, 1].map((copy) => (
                <div key={copy} className="flex gap-12" aria-hidden={copy === 1}>
                  {INTEGRATION_MARKS.map((mark) => (
                    <span key={mark.name} className="flex items-center gap-2.5">
                      <svg
                        viewBox="0 0 24 24"
                        aria-hidden="true"
                        className="size-6 shrink-0"
                        style={{ fill: mark.hex === "#000000" ? "currentColor" : mark.hex }}
                      >
                        <path d={mark.path} />
                      </svg>
                      <span className="whitespace-nowrap text-base font-medium text-foreground/70">
                        {mark.name}
                      </span>
                    </span>
                  ))}
                  <span className="flex items-center gap-2.5">
                    <Webhook aria-hidden="true" className="size-6 shrink-0 text-foreground/70" />
                    <span className="whitespace-nowrap text-base font-medium text-foreground/70">
                      CRM webhooks
                    </span>
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      {/* Core features */}
      <section className="mx-auto max-w-7xl px-4 py-24 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-[1.7fr_1fr] lg:items-end">
          <div>
            <Eyebrow>Every plan · Your customers</Eyebrow>
            <h2 className="mt-4 text-4xl font-semibold leading-[1.06] tracking-[-0.025em] sm:text-6xl">
              Never miss a customer again
            </h2>
          </div>
          <p className="max-w-md text-lg leading-8 text-muted-foreground lg:justify-self-end">
            Calls, chat, WhatsApp, SMS and bookings, handled by one AI that knows
            your business. Included from Starter.
          </p>
        </div>
        <div className="mt-14 grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-3">
          {coreFeatures.map((f, i) => (
            <div
              key={f.title}
              className="glass group relative flex min-h-64 flex-col justify-between rounded-[1.5rem] p-7 transition-colors hover:bg-ink hover:bg-none hover:text-white"
            >
              <div className="flex items-start justify-between">
                <span className="flex size-12 items-center justify-center rounded-2xl border border-white/70 bg-white/60 transition-colors group-hover:border-transparent group-hover:bg-signal group-hover:text-signal-foreground">
                  <f.icon className="size-5" />
                </span>
                <span className="font-mono text-sm text-muted-foreground group-hover:text-white/50">
                  0{i + 1}
                </span>
              </div>
              <div>
                <h3 className="mt-10 text-xl font-semibold tracking-[-0.01em]">{f.title}</h3>
                <p className="mt-2 text-base leading-7 text-muted-foreground group-hover:text-white/65">
                  {f.desc}
                </p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* Business AI */}
      <section id="business-ai" className="mx-auto max-w-7xl scroll-mt-24 px-3 pb-24 sm:px-4">
        <div className="glass-dark relative overflow-hidden rounded-[2rem] px-6 py-16 text-white sm:px-10 sm:py-20">
          <div className="absolute -right-24 -top-24 size-80 rounded-full bg-signal/15 blur-3xl" aria-hidden="true" />
          <div className="relative grid gap-6 lg:grid-cols-[1.7fr_1fr] lg:items-end">
            <div>
              <Eyebrow dark>Growth and above · Business AI</Eyebrow>
              <h2 className="mt-4 text-4xl font-semibold leading-[1.06] tracking-[-0.025em] sm:text-6xl">
                More than a receptionist: a partner in the business
              </h2>
            </div>
            <p className="max-w-md text-lg leading-8 text-white/60 lg:justify-self-end">
              From Growth up, the same AI works on the back office with you. It
              keeps the books, prepares the paperwork, plans your marketing and
              sits down with you to talk about how the business is doing.
            </p>
          </div>
          <div className="relative mt-12 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {businessFeatures.map((f) => (
              <div key={f.title} className="rounded-[1.5rem] border border-white/10 bg-white/[0.05] p-7 backdrop-blur-md">
                <span className="flex size-12 items-center justify-center rounded-2xl bg-signal text-signal-foreground">
                  <f.icon className="size-5" />
                </span>
                <h3 className="mt-8 text-xl font-semibold">{f.title}</h3>
                <p className="mt-2 text-base leading-7 text-white/60">{f.desc}</p>
              </div>
            ))}
          </div>
          <div className="relative mt-3 grid gap-3 md:grid-cols-3">
            {comingSoon.map((f) => (
              <div key={f.title} className="flex gap-4 rounded-[1.5rem] border border-dashed border-white/15 p-6">
                <f.icon className="mt-1 size-5 shrink-0 text-white/50" />
                <div>
                  <h3 className="flex flex-wrap items-center gap-2 font-semibold">
                    {f.title}
                    <span className="rounded-full bg-white/10 px-2 py-0.5 font-mono text-[10px] uppercase tracking-[0.08em] text-white/70">Soon</span>
                  </h3>
                  <p className="mt-1 text-sm leading-6 text-white/55">{f.desc}</p>
                </div>
              </div>
            ))}
          </div>
          <Link
            href="/pricing"
            className="liquid-glass group relative mt-10 inline-flex h-11 items-center gap-2 rounded-full px-6 text-base font-medium"
          >
            Compare plans
            <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
          </Link>
        </div>
      </section>

      {/* How it works */}
      <section id="how-it-works" className="mx-auto max-w-7xl scroll-mt-24 px-3 sm:px-4">
        <div className="glass-dark relative overflow-hidden rounded-[2rem] px-6 py-20 text-white sm:px-10">
          <div className="relative">
            <div className="flex flex-wrap items-end justify-between gap-6">
              <div>
                <Eyebrow dark>How it works</Eyebrow>
                <h2 className="mt-4 text-4xl font-semibold leading-[1.06] tracking-[-0.025em] sm:text-6xl">
                  Live in three steps
                </h2>
              </div>
              <p className="max-w-sm text-lg leading-8 text-white/60">
                Most businesses are answering customers the same afternoon.
              </p>
            </div>
            <ol className="mt-16 grid gap-3 md:grid-cols-3">
              {steps.map((s) => (
                <li key={s.n} className="rounded-[1.5rem] border border-white/10 bg-white/[0.05] p-8 shadow-[inset_0_1px_0_rgb(255_255_255/0.08)] backdrop-blur-md">
                  <span className="text-6xl font-light tracking-[-0.05em] text-signal sm:text-7xl">
                    {s.n}
                  </span>
                  <h3 className="mt-10 text-xl font-semibold">{s.title}</h3>
                  <p className="mt-3 text-base leading-7 text-white/60">{s.desc}</p>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* Multi-language callout */}
      <section className="mx-auto max-w-7xl px-3 py-24 sm:px-4">
        <div className="grid items-stretch gap-3 sm:gap-4 md:grid-cols-2">
          <div className="glass flex flex-col justify-between rounded-[1.75rem] p-8 md:p-12">
            <div>
              <Eyebrow>Multilingual</Eyebrow>
              <h2 className="mt-4 text-4xl font-semibold leading-[1.06] tracking-[-0.025em] sm:text-5xl">
                Speak your customers&apos; language
              </h2>
              <p className="mt-5 text-lg leading-8 text-muted-foreground">
                Agents detect and respond in your customer&apos;s language
                automatically, with sentiment detection and context memory across
                the whole conversation.
              </p>
            </div>
            <ul className="mt-10 space-y-3 text-base">
              {[
                "Natural, multi-turn conversations with interruption handling",
                "Conversation summaries, action items & transcripts",
                "Human handoff when the assistant cannot safely help",
              ].map((item) => (
                <li key={item} className="flex items-start gap-3">
                  <span className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full bg-signal">
                    <Check className="size-3" strokeWidth={3} />
                  </span>
                  {item}
                </li>
              ))}
            </ul>
          </div>
          <div className="glass-dark relative overflow-hidden rounded-[1.75rem] p-6 sm:p-10">
            <div className="absolute -bottom-24 -right-24 size-72 rounded-full bg-signal/20 blur-3xl" aria-hidden="true" />
            <div className="relative mb-6 flex items-center justify-between">
              <span className="font-mono text-xs font-medium uppercase tracking-[0.08em] text-white/50">
                WhatsApp · Español
              </span>
              <span className="text-xs text-white/60">Language auto-detected</span>
            </div>
            <div className="relative">
              <ChatPreview />
            </div>
          </div>
        </div>
      </section>

      {/* Pricing */}
      <section id="pricing" className="mx-auto max-w-7xl scroll-mt-24 px-4 pb-24 sm:px-6">
        <div className="grid gap-6 lg:grid-cols-[1.7fr_1fr] lg:items-end">
          <div>
            <Eyebrow>Pricing</Eyebrow>
            <h2 className="mt-4 text-4xl font-semibold leading-[1.06] tracking-[-0.025em] sm:text-6xl">
              Simple, transparent pricing
            </h2>
          </div>
          <p className="max-w-md text-lg leading-8 text-muted-foreground lg:justify-self-end">
            Starter answers your calls, chats and SMS. Growth and above add the
            Business AI that helps run the business.
          </p>
        </div>
        <div className="mt-14">
          <PricingCards />
        </div>
      </section>

      {/* CTA */}
      <section className="mx-auto max-w-7xl px-3 pb-4 sm:px-4">
        <div className="relative overflow-hidden rounded-[2rem] bg-signal px-8 py-16 text-signal-foreground sm:px-14 sm:py-20">
          <div
            className="voice-orb motion-safe-anim pointer-events-none absolute -right-20 -top-24 hidden size-96 animate-[orb-float_8s_ease-in-out_infinite] rounded-full opacity-90 md:block"
            aria-hidden="true"
          />
          <div className="relative max-w-2xl">
            <h2 className="text-balance text-5xl font-semibold leading-[1.06] tracking-[-0.025em] sm:text-7xl">
              Answer every customer. Run a sharper business.
            </h2>
            <p className="mt-6 max-w-lg text-lg leading-8 text-signal-foreground/70">
              Start with an AI that answers your customers, and add the Business
              AI when you&apos;re ready. No credit card required.
            </p>
            <Link
              href="/signup"
              className="liquid-glass-dark group mt-10 inline-flex h-11 items-center gap-2 rounded-full pl-6 pr-1.5 text-base font-semibold"
            >
              Get started free
              <span className="flex size-7 items-center justify-center rounded-full bg-signal text-signal-foreground transition-transform group-hover:rotate-45">
                <ArrowUpRight />
              </span>
            </Link>
          </div>
        </div>
      </section>
    </>
  );
}

/** One overlapping circle in the headline's icon stack. */
function IconBubble({ className, children }: { className?: string; children: React.ReactNode }) {
  return (
    <span
      className={cn(
        "flex size-[0.72em] items-center justify-center rounded-full border-[0.04em] border-white/90 [&_svg]:size-[0.32em] [&_svg]:stroke-[2.2]",
        className
      )}
    >
      {children}
    </span>
  );
}

/** A white circle button beside the hero's main call to action. */
function CircleLink({ href, label, children }: { href: string; label: string; children: React.ReactNode }) {
  return (
    <Link
      href={href}
      aria-label={label}
      className="liquid-glass flex size-[clamp(2.75rem,3.4vw,3.25rem)] items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-white/50 [&_svg]:size-4"
    >
      {children}
    </Link>
  );
}

/** A dark botanical silhouette for the lime card, drawn rather than photographed. */
function Bloom({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 300 380" className={className} aria-hidden="true">
      <defs>
        <radialGradient id="bloom-light" cx="50%" cy="30%" r="75%">
          <stop offset="0" stopColor="#7fbf2a" />
          <stop offset="0.55" stopColor="#3f7a12" />
          <stop offset="1" stopColor="#13280a" />
        </radialGradient>
        <radialGradient id="bloom-dark" cx="50%" cy="40%" r="70%">
          <stop offset="0" stopColor="#2b4a10" />
          <stop offset="1" stopColor="#070d03" />
        </radialGradient>
      </defs>
      <path d="M152 380 C 150 330, 156 280, 150 205" stroke="#0b1405" strokeWidth="11" strokeLinecap="round" fill="none" />
      <ellipse cx="105" cy="120" rx="78" ry="50" transform="rotate(-28 105 120)" fill="url(#bloom-light)" opacity="0.95" />
      <ellipse cx="200" cy="112" rx="80" ry="52" transform="rotate(24 200 112)" fill="url(#bloom-light)" opacity="0.92" />
      <ellipse cx="160" cy="120" rx="58" ry="74" fill="url(#bloom-dark)" />
      <path d="M150 190 C 100 160, 40 190, 22 228 C 60 232, 110 226, 150 200 Z" fill="url(#bloom-dark)" />
      <path d="M152 192 C 205 165, 262 190, 282 236 C 240 238, 190 228, 152 202 Z" fill="url(#bloom-dark)" opacity="0.95" />
      <ellipse cx="125" cy="92" rx="22" ry="9" transform="rotate(-28 125 92)" fill="#c8f24a" opacity="0.35" />
    </svg>
  );
}

function Eyebrow({ children, dark = false }: { children: React.ReactNode; dark?: boolean }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-2 font-mono text-xs font-medium uppercase tracking-[0.08em]",
        dark ? "text-white/60" : "text-muted-foreground"
      )}
    >
      {children}
    </span>
  );
}

function ChatPreview() {
  return (
    <div className="space-y-3">
      <Bubble who="caller" dark>¿Cuánto cuesta una limpieza dental?</Bubble>
      <Bubble who="agent" dark>
        Una limpieza cuesta $120 y dura unos 45 minutos. ¿Quiere que reserve una cita? 🦷
      </Bubble>
      <Bubble who="caller" dark>Sí, mañana por la tarde.</Bubble>
      <Bubble who="agent" dark>Perfecto, tengo mañana a las 3:00 pm disponible. ✅</Bubble>
    </div>
  );
}

function Bubble({
  who,
  dark = false,
  children,
}: {
  who: "agent" | "caller";
  dark?: boolean;
  children: React.ReactNode;
}) {
  const isAgent = who === "agent";
  return (
    <div className={isAgent ? "flex justify-start" : "flex justify-end"}>
      <div
        className={cn(
          "max-w-[82%] rounded-2xl px-4 py-2.5 text-sm leading-6",
          isAgent
            ? cn("rounded-tl-md", dark ? "bg-white/10 text-white" : "bg-canvas")
            : "rounded-tr-md bg-signal text-signal-foreground"
        )}
      >
        {children}
      </div>
    </div>
  );
}
