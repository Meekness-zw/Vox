import type { Metadata } from "next";
import { ContactLink, LegalPage } from "@/components/marketing/legal-page";

export const metadata: Metadata = {
  title: "Refund and Cancellation Policy",
  alternates: { canonical: "/refund-policy" },
  description: "How to cancel an Auvryx plan and when you can get a refund.",
};

export default function RefundPolicyPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Refund and Cancellation Policy"
      intro="You can cancel any time. If Auvryx isn't right for you, ask within 7 days of your first payment and we'll refund it in full."
      sections={[
        {
          heading: "Plans and billing",
          body: <p>Starter, Growth and Pro are monthly subscriptions, billed in advance in US dollars. Prices and what each plan includes are listed on our <a className="underline" href="/pricing">pricing page</a>. Payments are processed by our payment provider, Dodo Payments. Enterprise plans follow the terms in their own agreement.</p>,
        },
        {
          heading: "Cancelling",
          body: <>
            <p>You can cancel at any time by emailing <ContactLink /> from the email address on your account. We confirm the cancellation by email within 1 business day.</p>
            <ul>
              <li>Cancellation stops all future charges.</li>
              <li>Your plan stays active until the end of the period you have already paid for. After that, paid features stop and your account returns to free testing.</li>
              <li>Your business information isn&apos;t deleted when you cancel. To delete it, see <a className="underline" href="/data-deletion">Data deletion</a>.</li>
            </ul>
          </>,
        },
        {
          heading: "7-day refund on your first payment",
          body: <>
            <p>If you ask within 7 days of your first payment for a paid plan, we refund that payment in full. You don&apos;t need to give a reason. Your plan then ends straight away.</p>
            <p>This applies once per business. It doesn&apos;t cover renewals, or a business that has already had a first-payment refund.</p>
          </>,
        },
        {
          heading: "Renewals and part months",
          body: <p>Apart from the cases below, monthly renewals aren&apos;t refunded, and we don&apos;t refund the unused part of a month when you cancel or move to a lower plan. You keep the paid plan until the period ends.</p>,
        },
        {
          heading: "When we always refund",
          body: <ul>
            <li>You were charged twice for the same period.</li>
            <li>You were charged after your cancellation took effect.</li>
            <li>You were charged the wrong amount because of a mistake on our side.</li>
            <li>Auvryx was unavailable for more than 72 hours in a row because of a fault on our side. We refund or credit the affected days.</li>
          </ul>,
        },
        {
          heading: "How to ask for a refund",
          body: <>
            <p>Email <ContactLink /> with your business name, the email address on your account and the date of the payment.</p>
            <p>We reply within 3 business days. Approved refunds go back to the original payment method through Dodo Payments. Your bank may take 5 to 10 business days to show it.</p>
          </>,
        },
        {
          heading: "Changes to this policy",
          body: <p>If we change this policy, we&apos;ll update the date at the top of this page. Changes don&apos;t affect payments made before the change.</p>,
        },
      ]}
    />
  );
}
