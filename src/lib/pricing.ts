export type Plan = {
  id: "starter" | "growth" | "pro" | "enterprise";
  name: string;
  price: number | null; // null = custom
  priceLabel: string;
  tagline: string;
  highlighted?: boolean;
  cta: string;
  features: string[];
  /** Business AI features being built: shown on pricing marked "Soon". */
  upcoming?: string[];
  limits: {
    agents: string;
    voiceMinutes: string;
    chatConversations: string;
  };
};

export const plans: Plan[] = [
  {
    id: "starter",
    name: "Starter",
    price: 99,
    priceLabel: "$99",
    tagline: "Answers every call and message day and night, and books your appointments.",
    cta: "Create free account",
    limits: {
      agents: "1 voice + 1 chat agent",
      voiceMinutes: "500 voice min / mo",
      chatConversations: "1,000 chats / mo",
    },
    features: [
      "AI phone answering, 24/7",
      "Website chat agent",
      "SMS messaging",
      "Appointment booking + Google Calendar",
      "English and Shona",
      "500 voice minutes/month",
      "1,000 chat conversations/month",
      "Call summaries and basic analytics",
      "Email support",
    ],
  },
  {
    id: "growth",
    name: "Growth",
    price: 439,
    priceLabel: "$439",
    tagline: "Everything in Starter, plus a Business AI that helps run the business.",
    highlighted: true,
    cta: "Create free account",
    limits: {
      agents: "Up to 5 AI agents",
      voiceMinutes: "3,000 voice min / mo",
      chatConversations: "10,000 chats / mo",
    },
    features: [
      "Everything in Starter",
      "Meeting room: talk through your reports with your AI",
      "Bookkeeping and cashbook",
      "Invoices and business documents",
      "Growth Studio: plan and publish social posts",
      "Up to 5 AI agents, 3,000 voice minutes",
      "Team access and advanced analytics",
      "Priority support",
    ],
    upcoming: [
      "Instagram and Facebook Messenger inboxes",
      "Inventory sync: Shopify, Square, QuickBooks and more",
      "Learns how your business works",
      "Give it tasks and phone it",
    ],
  },
  {
    id: "pro",
    name: "Pro",
    price: 799,
    priceLabel: "$799",
    tagline: "The full Business AI for high-volume, multi-team operations.",
    cta: "Create free account",
    limits: {
      agents: "Unlimited AI agents",
      voiceMinutes: "10,000 voice min / mo",
      chatConversations: "Unlimited chats",
    },
    features: [
      "Everything in Growth",
      "Unlimited AI agents",
      "10,000 voice minutes/month",
      "Unlimited chat conversations",
      "CRM webhooks",
      "Custom branding",
      "Dedicated onboarding",
    ],
  },
  {
    id: "enterprise",
    name: "Enterprise",
    price: null,
    priceLabel: "Custom",
    tagline: "A tailored deployment and support package for larger organizations.",
    cta: "Contact sales",
    limits: {
      agents: "Unlimited everything",
      voiceMinutes: "Custom volume",
      chatConversations: "Unlimited",
    },
    features: [
      "Everything in Pro",
      "Custom deployment planning",
      "Tenant-scoped security controls",
      "Custom integrations",
      "Dedicated account manager",
    ],
  },
];
