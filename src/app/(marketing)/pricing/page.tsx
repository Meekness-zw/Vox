import { Plus } from "lucide-react";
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
    a: "Starter answers calls and messages and books appointments. Growth adds a private Business AI with delegated tasks, reminders, bookkeeping, invoices and a meeting room. Growth Studio helps you plan and publish social posts.",
  },
  {
    q: "Do all plans include SMS and appointment booking?",
    a: "Yes. Every plan, including Starter, answers SMS and books appointments into your calendar.",
  },
  {
    q: "What happens if I exceed my limits?",
    a: "Usage stays visible in your dashboard, so you can move to a larger plan before you reach a limit.",
  },
  {
    q: "Is there a free trial?",
    a: "You can create a free account and test the demo before requesting a customized paid bot.",
  },
  {
    q: "Can I cancel or get a refund?",
    a: "Yes. Cancel any time and your plan runs until the end of the month you paid for. If you ask within 7 days of your first payment, we refund it in full. See the Refund and Cancellation Policy for details.",
  },
];

export default function PricingPage() {
  return (
    <>
      <PageHero
        eyebrow="Pricing"
        title={
          <>
            A plan for <em>your business.</em>
          </>
        }
      >
        Start with calls, messages and bookings. Add a private Business AI when
        you need help with tasks, invoices and marketing.
      </PageHero>

      <div className="av-wrap av-plan-grid">
        <PricingCards />
      </div>

      <section className="av-wrap av-questions">
        <h2>
          Frequently asked <em>questions.</em>
        </h2>
        <div>
          {faqs.map((f) => (
            <details key={f.q}>
              <summary>
                {f.q}
                <Plus aria-hidden="true" />
              </summary>
              <p>{f.a}</p>
            </details>
          ))}
        </div>
      </section>
    </>
  );
}
