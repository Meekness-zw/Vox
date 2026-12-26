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
      { href: "/features", label: "Tasks and approvals" },
      { href: "/features", label: "Meetings and reports" },
      { href: "/features", label: "WhatsApp and SMS" },
      { href: "/#business-ai", label: "Business AI" },
      { href: "/features", label: "Invoicing and bookkeeping" },
    ],
  },
  {
    title: "Get started",
    links: [
      { href: "/signup", label: "Create an account" },
      { href: "/demo", label: "Try Auvryx AI" },
      { href: "/login", label: "Client sign in" },
      { href: "mailto:meeknesskaboti@gmail.com", label: "Contact Auvryx" },
    ],
  },
  {
    title: "Legal",
    links: [
      { href: "/privacy", label: "Privacy Policy" },
      { href: "/terms", label: "Terms of Service" },
      { href: "/refund-policy", label: "Refund and Cancellation" },
      { href: "/data-deletion", label: "Data deletion" },
    ],
  },
];

export function SiteFooter() {
  return (
    <footer className="av-footer">
      <div className="av-wrap">
        <div className="av-footer-grid">
          <div>
            <Logo inverted className="av-logo" />
            <p className="mt-4 max-w-xs text-base leading-7 text-white/55">
              Your AI right hand for running a business.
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

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 py-6 text-sm av-fineprint">
          <span>© {new Date().getFullYear()} Auvryx AI.</span>
          <span>English · Shona</span>
        </div>
      </div>
    </footer>
  );
}
