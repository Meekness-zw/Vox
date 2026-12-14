"use client";

import Link from "next/link";
import { useEffect, useRef } from "react";
import { ArrowUpRight, Menu, X } from "lucide-react";
import { Logo } from "@/components/logo";

const links = [
  { href: "/features", label: "Features" },
  { href: "/#business-ai", label: "Business AI" },
  { href: "/#how-it-works", label: "How it works" },
  { href: "/pricing", label: "Pricing" },
];

export function SiteNav() {
  const menu = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    const outside = (event: Event) => {
      if (menu.current?.open && !menu.current.contains(event.target as Node))
        menu.current.open = false;
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape" && menu.current?.open) {
        menu.current.open = false;
        menu.current.querySelector("summary")?.focus();
      }
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("focusin", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("focusin", outside);
      document.removeEventListener("keydown", escape);
    };
  }, []);
  return (
    <header className="av-nav">
      <div className="av-wrap">
        <Logo className="av-logo" />
        <nav aria-label="Primary navigation">
          {links.map((l) => (
            <Link key={l.href} href={l.href}>
              {l.label}
            </Link>
          ))}
        </nav>
        <div className="av-actions">
          <Link href="/login">Log in</Link>
          <Link href="/signup" className="av-button av-ink">
            Get started <ArrowUpRight />
          </Link>
          <details ref={menu}>
            <summary aria-label="Toggle navigation">
              <Menu />
              <X />
            </summary>
            <nav
              aria-label="Mobile navigation"
              onClick={() => {
                if (menu.current) menu.current.open = false;
              }}
            >
              <Link href="/">Home</Link>
              {links.map((l) => (
                <Link key={l.href} href={l.href}>
                  {l.label}
                </Link>
              ))}
              <Link href="/demo">Try Auvryx AI</Link>
              <Link href="/login">Log in</Link>
            </nav>
          </details>
        </div>
      </div>
    </header>
  );
}
