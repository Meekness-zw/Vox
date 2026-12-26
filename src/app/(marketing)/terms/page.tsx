import type { Metadata } from "next";
import { ContactLink, LegalPage } from "@/components/marketing/legal-page";

export const metadata: Metadata = {
  title: "Terms of Service",
  alternates: { canonical: "/terms" },
  description: "The terms for using Auvryx.",
};

export default function TermsPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Terms of Service"
      intro="These terms apply when a business signs up for and uses Auvryx."
      sections={[
        {
          heading: "The service",
          body: <p>Auvryx provides AI assistants that answer a business&apos;s customers by phone, chat and messaging, and, on Growth and above, Business AI tools such as reports, bookkeeping, documents, social media planning and social inboxes. Features depend on the plan chosen.</p>,
        },
        {
          heading: "Your account",
          body: <p>You are responsible for your account, for the staff you invite, and for keeping sign-in details safe. You must be authorised to act for the business you sign up.</p>,
        },
        {
          heading: "Your content and your customers",
          body: <>
            <p>You own the information you add and your conversations with your customers. You give Auvryx permission to use it only to provide the service to you.</p>
            <p>You are responsible for the information your assistant is given, for having a lawful basis to contact your customers, and for following the rules of the channels you connect, including Meta&apos;s and Twilio&apos;s policies.</p>
          </>,
        },
        {
          heading: "AI replies",
          body: <p>Your assistant answers from the information you provide, but AI can make mistakes. Review its work, keep your information up to date, and take over conversations when needed. Auvryx is not responsible for decisions made solely on an AI reply.</p>,
        },
        {
          heading: "Acceptable use",
          body: <p>Do not use Auvryx for spam, unlawful activity, deceiving people, or to send content that is harmful or infringes others&apos; rights. We may suspend accounts that do.</p>,
        },
        {
          heading: "Plans and payment",
          body: <p>Paid plans are billed monthly in advance. Payments are processed by our payment provider, Dodo Payments. You can change or cancel your plan at any time; cancellation takes effect at the end of the billing period. Features of a higher plan stop when you move to a lower one. Refunds are covered by our <a className="underline" href="/refund-policy">Refund and Cancellation Policy</a>.</p>,
        },
        {
          heading: "Ending the service",
          body: <p>You may close your account at any time. We may end or suspend the service for breach of these terms. On closure we delete your data as described in our <a className="underline" href="/privacy">Privacy Policy</a>.</p>,
        },
        {
          heading: "Liability",
          body: <p>The service is provided as is. To the extent the law allows, Auvryx&apos;s total liability is limited to the fees you paid in the three months before the claim.</p>,
        },
        {
          heading: "Contact",
          body: <p>Questions about these terms: <ContactLink />.</p>,
        },
      ]}
    />
  );
}
