import type { Metadata } from "next";
import Link from "next/link";
import { SITE_DESCRIPTION, SITE_URL } from "@/lib/site";
import {
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  AudioLines,
  CalendarCheck,
  CircleCheck,
  Clock3,
  LockKeyhole,
  PhoneCall,
  ReceiptText,
  Sparkles,
} from "lucide-react";
import { PricingCards } from "@/components/marketing/pricing-cards";
import { INTEGRATION_MARKS } from "@/components/marketing/brand-marks";
import { HeroPhoto } from "@/components/marketing/hero-photo";
import { ChannelPreview } from "@/components/marketing/channel-preview";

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
        {
          "@type": "Offer",
          name: "Starter",
          price: "99",
          priceCurrency: "USD",
        },
        {
          "@type": "Offer",
          name: "Growth",
          price: "439",
          priceCurrency: "USD",
        },
        { "@type": "Offer", name: "Pro", price: "799", priceCurrency: "USD" },
      ],
    },
  ],
};

export default function LandingPage() {
  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }}
      />
      <section className="av-hero">
        <div className="av-wrap">
          <div className="av-headline">
            <p className="av-label">
              <AudioLines aria-hidden="true" /> AI receptionist &amp; business
              assistant
            </p>
            <h1>
              Every call,
              <br />
              <em>answered.</em>
            </h1>
            <p className="av-intro">
              Auvryx answers calls, replies to messages and books appointments
              for your business, day or night.
            </p>
            <div className="av-buttons">
              <Link href="/demo" className="av-button av-primary">
                <AudioLines /> Try live demo
              </Link>
              <Link href="/signup" className="av-button av-outline">
                Get started <ArrowUpRight />
              </Link>
            </div>
          </div>
          <a href="#how-it-works" className="av-down">
            <ArrowDown /> How it works
          </a>
        </div>
        <HeroPhoto />
      </section>
      <section className="av-integrations" aria-label="Integrations">
        <div className="av-wrap">
          <p>Works with</p>
          {INTEGRATION_MARKS.map((mark) => (
            <span key={mark.name}>
              <svg aria-hidden="true" viewBox="0 0 24 24" fill="currentColor">
                <path d={mark.path} />
              </svg>
              {mark.name}
            </span>
          ))}
        </div>
      </section>
      <section className="av-wrap av-section av-split">
        <div>
          <p className="av-label">
            <PhoneCall /> Customer conversations
          </p>
          <h2>
            One voice.
            <br />
            <em>Four channels.</em>
          </h2>
          <p className="av-copy">
            Someone calls after hours. Another customer sends a WhatsApp in
            Shona. Auvryx uses your prices, hours and policies to give each
            person a clear answer.
          </p>
          <p className="av-copy">
            Your team can pick up any conversation in one inbox, with the
            transcript and summary ready.
          </p>
          <Link className="av-link" href="/features">
            Explore all features <ArrowRight />
          </Link>
        </div>
        <div>
          <ChannelPreview />
          <p className="av-note">Sample conversations for a dental clinic</p>
        </div>
      </section>
      <section id="business-ai" className="av-business">
        <div className="av-wrap av-section av-split">
          <div>
            <p className="av-label">
              <Sparkles /> Business AI · Growth and above
            </p>
            <h2>
              After the call,
              <br />
              <em>work continues.</em>
            </h2>
            <p className="av-copy">
              Ask your private assistant to prepare a quote, check your cashbook
              or brief you on tomorrow’s bookings. You choose what it can handle
              and when it needs your approval.
            </p>
            <Link href="/pricing" className="av-link">
              Compare plans <ArrowRight />
            </Link>
          </div>
          <div className="av-sample">
            <p className="av-label">Example assignment</p>
            <blockquote>
              “Book a consultation for Friday and prepare the invoice.”
            </blockquote>
            <div>
              <CalendarCheck />
              Consultation booked <CircleCheck />
            </div>
            <div>
              <ReceiptText />
              Invoice ready for review <Clock3 />
            </div>
            <small>
              <LockKeyhole /> Invoices require your approval in this example.
            </small>
          </div>
        </div>
      </section>
      <section id="how-it-works" className="av-wrap av-section">
        <p className="av-label">How it works</p>
        <h2>
          Make it <em>yours.</em>
        </h2>
        <ol className="av-steps">
          {[
            [
              "Share your knowledge",
              "Add your website, FAQs and prices. Give your assistant the details customers ask about most.",
            ],
            [
              "Set the ground rules",
              "Choose a voice and tone, set business hours and decide when a person should take over.",
            ],
            [
              "Connect and go live",
              "Connect your number, messaging channels and calendar. Follow conversations and bookings from your dashboard.",
            ],
          ].map(([title, copy], i) => (
            <li key={title}>
              <span>0{i + 1}</span>
              <h3>{title}</h3>
              <p>{copy}</p>
            </li>
          ))}
        </ol>
      </section>
      <section id="pricing" className="av-plans">
        <div className="av-wrap av-section">
          <p className="av-label">Pricing</p>
          <div className="av-title-line">
            <h2>
              Find your <em>plan.</em>
            </h2>
            <Link href="/pricing" className="av-link">
              Full comparison <ArrowRight />
            </Link>
          </div>
          <PricingCards compact />
        </div>
      </section>
      <section className="av-wrap av-section av-end">
        <h2>
          Ready to say <em>hello?</em>
        </h2>
        <Link href="/demo" className="av-button av-primary">
          Talk to Auvryx <AudioLines />
        </Link>
      </section>
    </>
  );
}
