import type { Metadata } from "next";
import {
  Plus,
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
      { name: "Delegated work", items: ["Multi-step assignments", "Owner controls and approvals", "Scheduled reminders and daily briefings", "Feedback on completed tasks"] },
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
      { name: "Works alongside you", items: ["Recurring assignments", "Phone your AI, or have it call you", "Asks before spending money or posting"] },
    ],
  },
];

export default function FeaturesPage() {
  return (
    <>
      <PageHero eyebrow="Features" title={<>From first call to <em>follow-up.</em></>}>
        Every plan covers calls, messages and bookings. Growth adds a private assistant for paperwork, marketing and day-to-day tasks.
      </PageHero>
      <section className="av-wrap av-catalogue" aria-label="Feature directory">
        {sections.map((section,i)=>(
          <details key={section.title} open={i===0}>
            <summary>
              <section.icon aria-hidden="true"/>
              <span>{section.title}</span>
              <small>{TIER_LABEL[section.tier]}</small>
              <Plus aria-hidden="true"/>
            </summary>
            <div>
              {section.groups.map(group=>(
                <div key={group.name}>
                  <h2>{group.name}</h2>
                  <ul>{group.items.map(item=><li key={item}>{item}</li>)}</ul>
                </div>
              ))}
            </div>
          </details>
        ))}
      </section>
    </>
  );
}
