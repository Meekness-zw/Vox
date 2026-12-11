import Link from "next/link";
import { Menu } from "lucide-react";
import { Logo } from "@/components/logo";
import { cn } from "@/lib/utils";

const links = [
  { href: "/", label: "Home" },
  { href: "/features", label: "Features" },
  { href: "/#business-ai", label: "Business AI" },
  { href: "/pricing", label: "Pricing" },
];

const pill =
  "inline-flex h-10 items-center rounded-full px-5 text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt";

export function SiteNav() {
  return (
    <header className="sticky top-0 z-40 bg-transparent">
      <div className="mx-auto flex h-[5.5rem] max-w-[120rem] items-center justify-between px-5 sm:h-[6.5rem] sm:px-8">
        <Logo />
        <nav aria-label="Primary navigation" className="glass hidden items-center gap-10 rounded-full px-8 py-3 md:flex">
          {links.map((l) => (
            <Link
              key={l.href}
              href={l.href}
              className="text-[17px] font-medium text-ink transition-colors hover:text-cobalt focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cobalt"
            >
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="hidden items-center gap-2 sm:flex">
          <Link href="/login" className={cn(pill, "liquid-glass-dark")}>
            Login
          </Link>
          <Link href="/signup" className={cn(pill, "liquid-glass")}>
            Register
          </Link>
        </div>
        <details className="group relative sm:hidden">
          <summary
            className="liquid-glass flex size-11 cursor-pointer list-none items-center justify-center rounded-full [&::-webkit-details-marker]:hidden"
            aria-label="Open navigation"
          >
            <Menu className="size-5" />
          </summary>
          <nav
            aria-label="Mobile navigation"
            className="glass absolute right-0 top-13 z-50 w-64 space-y-1 rounded-2xl p-3"
          >
            {links.map((link) => (
              <Link key={link.href} href={link.href} className="block rounded-lg px-3 py-3 text-base font-medium hover:bg-muted">
                {link.label}
              </Link>
            ))}
            <div className="my-2 border-t" />
            <Link href="/login" className={cn(pill, "liquid-glass-dark w-full justify-center")}>
              Login
            </Link>
            <Link href="/signup" className={cn(pill, "liquid-glass mt-2 w-full justify-center")}>
              Register
            </Link>
          </nav>
        </details>
      </div>
    </header>
  );
}
