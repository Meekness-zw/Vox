import type { Metadata } from "next";
import { PricingCards } from "@/components/marketing/pricing-cards";
import { PageHero } from "@/components/marketing/page-hero";

export const metadata: Metadata = {
  title: "Pricing",
  alternates: { canonical: "/pricing" },
  openGraph: { title: "Auvryx pricing", url: "/pricing" },
  description:
    "Starter $99: an AI that answers your calls, chat and SMS. Growth $439, Pro $799 and custom Enterprise add the Business AI for bookkeeping, invoices, marketing and more.",
};

const faqs = [
  {
    q: "What counts as a voice minute?",
    a: "Voice minutes are billed per minute of connected call time handled by your AI voice agents. Unanswered or dropped calls aren't counted.",
  },
  {
    q: "Can I use my own phone number?",
    a: "Yes. Port the number to Twilio or forward it to the Twilio number assigned to the bot. Auvryx can also provision a new Twilio number.",
  },
  {
    q: "What is the difference between Starter and Growth?",
    a: "Starter looks after your customers: it answers calls, website chat, WhatsApp and SMS, and books appointments. Growth adds the Business AI, which helps run the business behind them: a meeting room where you talk through the day with your AI, bookkeeping, invoices and documents, and Growth Studio for planning and publishing social media. Instagram and Messenger inboxes, inventory sync, tasks and phone calls with your AI are being added to Growth and above.",
  },
  {
    q: "Do all plans include SMS and appointment booking?",
    a: "Yes. Every plan, including Starter, answers SMS and books appointments into your calendar.",
  },
  {
    q: "What happens if I exceed my limits?",
    a: "Usage remains visible in the dashboard. Automatic overage charging and hard quota enforcement require Stripe billing to be enabled.",
  },
  {
    q: "Is there a free trial?",
    a: "You can create a free account and test the demo before requesting a customized paid bot.",
  },
];

export default function PricingPage() {
  return (
    <>
      <PageHero eyebrow="Pricing" title="Pricing that scales with you">
        Starter answers your calls, chat and SMS and books appointments. From
        Growth up, it becomes a Business AI that helps run the business with
        you: bookkeeping, invoices, marketing and a meeting room with your AI.
      </PageHero>

      <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6">
        <PricingCards />
      </div>

      <section className="mx-auto max-w-7xl px-3 pb-3 sm:px-4 sm:pb-4">
        <div className="glass grid gap-10 rounded-[1.75rem] p-8 sm:p-12 lg:grid-cols-[1fr_1.6fr]">
          <h2 className="text-4xl font-semibold leading-[1.06] tracking-[-0.025em] sm:text-5xl">
            Frequently asked questions
          </h2>
          <dl className="divide-y divide-border">
            {faqs.map((f, i) => (
              <div key={f.q} className="grid grid-cols-[2.5rem_1fr] py-6 first:pt-0">
                <span className="font-mono text-sm text-muted-foreground">0{i + 1}</span>
                <div>
                  <dt className="text-lg font-semibold tracking-tight">{f.q}</dt>
                  <dd className="mt-2 text-base leading-7 text-muted-foreground">{f.a}</dd>
                </div>
              </div>
            ))}
          </dl>
        </div>
      </section>
    </>
  );
}
