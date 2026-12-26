import type { Metadata } from "next";
import { ContactLink, LegalPage } from "@/components/marketing/legal-page";

export const metadata: Metadata = {
  title: "Privacy Policy",
  alternates: { canonical: "/privacy" },
  description: "How Auvryx collects, uses and protects information for businesses and their customers.",
};

export default function PrivacyPage() {
  return (
    <LegalPage
      eyebrow="Legal"
      title="Privacy Policy"
      intro="Auvryx gives businesses an AI assistant that answers their customers and helps run the business. This policy explains what information we handle and why."
      sections={[
        {
          heading: "Who this covers",
          body: <>
            <p><strong>Clients</strong> are the businesses that sign up for Auvryx and the staff they invite. <strong>Customers</strong> are the people who contact a client by phone, website chat, SMS, WhatsApp, Instagram or Facebook Messenger.</p>
            <p>For customer conversations, the client decides how Auvryx is used and Auvryx processes the information on the client&apos;s behalf. Customers with questions about how a particular business uses their information should contact that business.</p>
          </>,
        },
        {
          heading: "Information we collect",
          body: <ul>
            <li><strong>Account details:</strong> names, email addresses, roles and sign-in records for client staff.</li>
            <li><strong>Business information:</strong> what clients give their assistant to work with, such as documents, opening hours, prices, invoices, bookkeeping records and settings.</li>
            <li><strong>Conversations:</strong> messages, call transcripts and the contact details (phone number, or Instagram or Messenger account and name) of customers who contact a client, and the assistant&apos;s and staff&apos;s replies.</li>
            <li><strong>Connected accounts:</strong> when a client connects Facebook, Instagram or Google, we store the access Meta or Google grants (encrypted) and the names of the connected Pages, accounts or calendars.</li>
            <li><strong>Billing:</strong> plan and payment status. Card details are handled by our payment provider, Dodo Payments, and never reach Auvryx.</li>
            <li><strong>Technical data:</strong> logs needed to run, secure and fix the service.</li>
          </ul>,
        },
        {
          heading: "How we use it",
          body: <ul>
            <li>To answer a client&apos;s customers in the client&apos;s name, using that client&apos;s own business information, and to show those conversations in the client&apos;s Team Inbox.</li>
            <li>To book appointments, send messages and publish posts that the client has switched on or approved.</li>
            <li>To provide the Business AI features a client uses, such as reports, bookkeeping and planning.</li>
            <li>To bill, secure, support and improve the service.</li>
          </ul>,
        },
        {
          heading: "Instagram and Facebook Messenger",
          body: <>
            <p>When a client connects a Facebook Page or Instagram professional account and turns on message replies, Auvryx receives messages that customers send to that account, generates replies with the client&apos;s assistant, and sends them from that account. Each client controls this per account and can turn it off or disconnect at any time in Growth Studio.</p>
            <p>We use information from Meta only to provide these features to the client who connected the account. We do not sell it, use it for advertising, or share it with other clients.</p>
          </>,
        },
        {
          heading: "Service providers",
          body: <>
            <p>We use these providers to run Auvryx. Each receives only what it needs for its part:</p>
            <ul>
              <li>Supabase (database), Vercel and Railway (hosting)</li>
              <li>OpenAI (writing assistant replies) and ElevenLabs (voice)</li>
              <li>Twilio (phone calls, SMS and WhatsApp)</li>
              <li>Meta (Facebook and Instagram), Google (calendar)</li>
              <li>Dodo Payments (payments) and Resend (email)</li>
            </ul>
          </>,
        },
        {
          heading: "Keeping it safe",
          body: <p>Access tokens are encrypted, each client&apos;s data is kept separate from every other client&apos;s, and staff access within a client is controlled by role. No system is perfectly secure, and we will tell affected clients promptly if we learn of a breach involving their data.</p>,
        },
        {
          heading: "How long we keep it",
          body: <p>We keep a client&apos;s data while their account is open. When a client closes their account or asks us to, we delete their data, except records we must keep by law, such as billing records.</p>,
        },
        {
          heading: "Deleting your data",
          body: <>
            <p>Clients can disconnect any social account in Growth Studio, which erases its access token straight away. Removing Auvryx from your Facebook settings does the same, and requesting deletion through Facebook gives you a confirmation code you can check on our <a className="underline" href="/data-deletion">data deletion page</a>.</p>
            <p>For anything else, including a request from a customer of one of our clients, email <ContactLink />. We will reply within 30 days.</p>
          </>,
        },
        {
          heading: "Changes and contact",
          body: <p>We will update the date at the top when this policy changes, and tell clients by email about significant changes. Questions: <ContactLink />.</p>,
        },
      ]}
    />
  );
}
