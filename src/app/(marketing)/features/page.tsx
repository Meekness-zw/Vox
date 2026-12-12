import type { Metadata } from "next";
import {
  Phone,
  MessageSquare,
  BookOpen,
  Send,
  Plug,
  BarChart3,
  Presentation,
  Receipt,
  Megaphone,
  Sparkles,
} from "lucide-react";
import { PageHero } from "@/components/marketing/page-hero";

export const metadata: Metadata = {
  title: "Features",
  alternates: { canonical: "/features" },
  openGraph: { title: "Everything Auvryx does", url: "/features" },
  description:
    "Everything in Auvryx: an AI that answers your calls, chat, WhatsApp and SMS and books appointments, plus a Business AI for bookkeeping, invoices, marketing and meetings with your AI.",
};

type Tier = "every" | "growth" | "soon";
const TIER_LABEL: Record<Tier, string> = {
  every: "Every plan",
  growth: "Growth and above",
  soon: "Coming to Growth and above",
};

const sections: {
  icon: typeof Phone;
  title: string;
  tier: Tier;
  groups: { name: string; items: string[] }[];
}[] = [
  {
    icon: Phone,
    title: "Phone answering",
    tier: "every",
    groups: [
      {
        name: "Answers your calls",
        items: [
          "Answer inbound calls 24/7",
          "Transfer & route calls",
          "Capture leads",
          "Take messages",
          "FAQ answering",
          "Appointment scheduling",
        ],
      },
      {
        name: "Call Handling",
        items: [
          "Natural conversations",
          "Interruption handling",
          "Multi-turn conversations",
          "Context memory",
          "Sentiment detection",
        ],
      },
      {
        name: "Call Intelligence",
        items: [
          "Call summaries",
          "Action items",
          "Transcripts",
          "Human transfer status",
        ],
      },
    ],
  },
  {
    icon: MessageSquare,
    title: "Chat and messaging",
    tier: "every",
    groups: [
      {
        name: "Website Chat",
        items: [
          "Real-time chat widget",
          "Knowledge base responses",
          "Lead capture",
          "Appointment booking",
          "Human handoff",
        ],
      },
      {
        name: "Omnichannel",
        items: [
          "Website chat",
          "WhatsApp",
          "SMS",
        ],
      },
    ],
  },
  {
    icon: BookOpen,
    title: "Knows your business",
    tier: "every",
    groups: [
      {
        name: "Train agents using",
        items: ["Pasted documents", "FAQs", "Website URLs", "CSV content", "Manual Q&A entries"],
      },
      {
        name: "Features",
        items: ["Immediate indexing", "Workspace-private retrieval", "Multilingual fallback search", "Source management"],
      },
    ],
  },
  {
    icon: Send,
    title: "SMS from the dashboard",
    tier: "every",
    groups: [
      {
        name: "Dashboard SMS",
        items: [
          "Tenant-assigned sender number",
          "Customer messages",
          "Delivery status storage",
          "Message history",
        ],
      },
    ],
  },
  {
    icon: Plug,
    title: "Integrations",
    tier: "every",
    groups: [
      { name: "CRM", items: ["Signed outbound CRM webhooks", "Lead delivery log", "Retry tracking"] },
      { name: "Calendars", items: ["Google Calendar", "Per-business availability", "Double-booking protection"] },
      { name: "Communication", items: ["Twilio Voice", "Twilio SMS", "WhatsApp Business"] },
    ],
  },
  {
    icon: BarChart3,
    title: "Analytics & Admin",
    tier: "every",
    groups: [
      {
        name: "Analytics dashboard",
        items: [
          "Calls answered",
          "Average call duration",
          "Conversion rate",
          "Appointments booked",
          "Chat engagement",
          "Customer satisfaction",
          "Agent utilization",
        ],
      },
      {
        name: "Admin controls",
        items: [
          "Agent builder & prompt editor",
          "Voice & personality settings",
          "Business hours & escalation rules",
          "User roles & permissions",
          "Audit logs",
        ],
      },
    ],
  },
  {
    icon: Presentation,
    title: "Meeting room",
    tier: "growth",
    groups: [
      {
        name: "Meet with your AI",
        items: [
          "Daily briefing on activity, bookings and money",
          "Talk it through out loud, hands-free",
          "Type questions when you can't talk",
          "Short, spoken answers, not long reports",
        ],
      },
    ],
  },
  {
    icon: Receipt,
    title: "Business Copilot",
    tier: "growth",
    groups: [
      { name: "Bookkeeping", items: ["Income and expense records", "Cashbook", "Business analyses on request"] },
      { name: "Paperwork", items: ["Invoices", "Business documents", "Fill your AI's brief from a document you already have"] },
    ],
  },
  {
    icon: Megaphone,
    title: "Growth Studio",
    tier: "growth",
    groups: [
      { name: "Strategy", items: ["Talk through the business with an AI strategist", "Research opportunities", "Plan campaigns"] },
      { name: "Social publishing", items: ["Connect Facebook and Instagram", "Approve a posting calendar", "Scheduled posts publish automatically", "Nothing is posted without your approval"] },
    ],
  },
  {
    icon: Sparkles,
    title: "Coming next",
    tier: "soon",
    groups: [
      { name: "Social inboxes", items: ["Instagram DMs", "Facebook Messenger", "On/off switch for each account", "Take over any chat"] },
      { name: "Inventory", items: ["Shopify", "Square and Lightspeed", "QuickBooks, Xero and Zoho", "Spreadsheets and CSV", "Stock answers and sales update stock"] },
      { name: "Works alongside you", items: ["Learns how your business works", "Give it tasks, including recurring ones", "Phone your AI, or have it call you", "Asks before spending money or posting"] },
    ],
  },
];

export default function FeaturesPage() {
  return (
    <>
      <PageHero eyebrow="Features" title="Answers your customers. Helps run your business.">
        Every plan gives you an AI that answers calls, chat, WhatsApp and SMS and
        books appointments. From Growth up, the same AI becomes a Business AI:
        it keeps your books, prepares invoices, plans your marketing and meets
        with you about the business.
      </PageHero>

      <div className="mx-auto max-w-7xl space-y-3 px-3 py-3 sm:space-y-4 sm:px-4 sm:py-4">
        {sections.map((section, i) => (
          <section
            key={section.title}
            className="glass grid gap-6 rounded-[1.75rem] p-7 sm:p-10 lg:grid-cols-[18rem_1fr]"
          >
            <div className="flex items-start justify-between lg:flex-col lg:justify-start lg:gap-6">
              <span className="flex size-14 items-center justify-center rounded-2xl bg-ink text-signal">
                <section.icon className="size-6" />
              </span>
              <div className="text-right lg:text-left">
                <span className="font-mono text-sm text-muted-foreground">{String(i + 1).padStart(2, "0")}</span>
                <h2 className="text-3xl font-semibold tracking-[-0.02em]">{section.title}</h2>
                <span
                  className={
                    section.tier === "every"
                      ? "mt-2 inline-block rounded-full bg-white/70 px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground"
                      : section.tier === "growth"
                        ? "mt-2 inline-block rounded-full bg-signal px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.08em] text-signal-foreground"
                        : "mt-2 inline-block rounded-full border border-dashed border-ink/30 px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.08em] text-muted-foreground"
                  }
                >
                  {TIER_LABEL[section.tier]}
                </span>
              </div>
            </div>
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {section.groups.map((g) => (
                <div key={g.name} className="rounded-2xl border border-white/70 bg-white/45 p-6">
                  <h3 className="font-mono text-xs font-medium uppercase tracking-[0.08em] text-muted-foreground">
                    {g.name}
                  </h3>
                  <ul className="mt-4 space-y-2.5 text-[15px]">
                    {g.items.map((item) => (
                      <li key={item} className="flex items-center gap-2.5">
                        <span className="size-1.5 shrink-0 rounded-full bg-ink" />
                        {item}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        ))}
      </div>
    </>
  );
}
