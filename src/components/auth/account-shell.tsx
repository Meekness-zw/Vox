import Image from "next/image";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { Logo } from "@/components/logo";
import { VoiceRibbon } from "@/components/marketing/hero-photo";
import "./account.css";

export function AccountShell({ children }: { children: React.ReactNode }) {
  return (
    <main className="av-account av-identity">
      <section className="account-body">
        <header>
          <Logo className="av-logo" />
          <Link href="/" className="account-home">
            <ArrowLeft size={16} /> Back to site
          </Link>
        </header>
        <div className="account-center">{children}</div>
        <footer>
          <span>© {new Date().getFullYear()} Auvryx</span>
          <Link href="/privacy">Privacy</Link>
          <Link href="/terms">Terms</Link>
        </footer>
      </section>
      <aside className="account-art" aria-hidden="true">
        <Image
          src="/auvryx-workspace.webp"
          alt=""
          width={1122}
          height={1402}
          priority
          unoptimized
        />
        <VoiceRibbon />
      </aside>
    </main>
  );
}
