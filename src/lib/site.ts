/** The public address of the site, for links search engines and social apps see. */
export const SITE_URL = (process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://www.auvryx.co.zw").replace(/\/$/, "");

export const SITE_DESCRIPTION =
  "Auvryx is an AI receptionist that answers your calls, website chat, WhatsApp and SMS 24/7, books appointments and follows up. From Growth up it becomes a Business AI: bookkeeping, invoices, marketing and meetings with your AI.";

export const SITE_KEYWORDS = [
  "AI receptionist",
  "AI phone answering",
  "AI voice agent",
  "virtual receptionist",
  "WhatsApp chatbot for business",
  "AI chatbot for small business",
  "appointment booking AI",
  "AI customer service",
  "business AI assistant",
  "AI bookkeeping",
  "AI invoicing",
  "call answering service Zimbabwe",
  "AI receptionist Zimbabwe",
  "AI receptionist South Africa",
  "Auvryx",
];

/** The public pages, for the sitemap. */
export const PUBLIC_PAGES: { path: string; priority: number; changeFrequency: "weekly" | "monthly" | "yearly" }[] = [
  { path: "/", priority: 1, changeFrequency: "weekly" },
  { path: "/features", priority: 0.9, changeFrequency: "monthly" },
  { path: "/pricing", priority: 0.9, changeFrequency: "monthly" },
  { path: "/demo", priority: 0.8, changeFrequency: "monthly" },
  { path: "/signup", priority: 0.7, changeFrequency: "yearly" },
  { path: "/login", priority: 0.3, changeFrequency: "yearly" },
  { path: "/privacy", priority: 0.2, changeFrequency: "yearly" },
  { path: "/terms", priority: 0.2, changeFrequency: "yearly" },
  { path: "/data-deletion", priority: 0.1, changeFrequency: "yearly" },
];
