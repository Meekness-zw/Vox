import Link from "next/link";
import { Logo } from "@/components/logo";

const columns = [
  {
    title: "Product",
    links: [
      { href: "/features", label: "Features" },
      { href: "/pricing", label: "Pricing" },
      { href: "/demo", label: "Live demo" },
      { href: "/dashboard", label: "Dashboard" },
    ],
  },
  {
    title: "Use cases",
    links: [
      { href: "/features", label: "Call answering" },
      { href: "/features", label: "Website chat" },
      { href: "/features", label: "WhatsApp and SMS" },
      { href: "/#business-ai", label: "Business AI" },
      { href: "/features", label: "Appointment booking" },
    ],
  },
  {
    title: "Get started",
    links: [
      { href: "/signup", label: "Create an account" },
      { href: "/demo", label: "Try the live demo" },
      { href: "/login", label: "Client sign in" },
      { href: "mailto:meeknesskaboti@gmail.com", label: "Contact Auvryx" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/privacy", label: "Privacy Policy" },
      { href: "/terms", label: "Terms of Service" },
      { href: "/data-deletion", label: "Data deletion" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="mx-auto w-full max-w-7xl px-3 pb-3 pt-3 sm:px-4 sm:pb-4">
      <div className="glass-dark relative overflow-hidden rounded-[2rem] text-white">
        <div className="grid grid-cols-2 gap-10 px-8 pb-10 pt-14 sm:px-12 md:grid-cols-5">
          <div className="col-span-2 md:col-span-1">
            <Logo inverted />
            <p className="mt-4 max-w-xs text-base leading-7 text-white/55">
              An AI that answers every customer, 24/7, and helps run the business behind them.
            </p>
          </div>
          {columns.map((col) => (
            <div key={col.title}>
              <h4 className="font-mono text-xs font-medium uppercase tracking-[0.08em] text-white/45">
                {col.title}
              </h4>
              <ul className="mt-4 space-y-2.5">
                {col.links.map((l, i) => (
                  <li key={`${l.label}-${i}`}>
                    <Link
                      href={l.href}
                      className="text-base text-white/80 transition-colors hover:text-signal focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-signal"
                    >
                      {l.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 px-8 py-6 text-sm text-white/45 sm:px-12">
          <span>© {new Date().getFullYear()} Auvryx AI. Answers your customers, helps run your business.</span>
          <span>English · Shona</span>
        </div>
      </div>
    </footer>
  );
}
