import Image from "next/image";
import Link from "next/link";
import { ArrowUpRight, Check, Headset, X } from "lucide-react";
import { Logo } from "@/components/logo";

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <main className="min-h-screen bg-[#dfe1e2] p-2.5 sm:p-4">
      <div className="mx-auto grid min-h-[calc(100svh-1.25rem)] max-w-[1600px] overflow-hidden rounded-[2rem] bg-[#f1f1ee] shadow-[0_24px_80px_rgba(10,10,10,0.12)] sm:min-h-[calc(100svh-2rem)] sm:rounded-[2.5rem] lg:grid-cols-[0.88fr_1.12fr]">
        <section className="relative flex min-h-[calc(100svh-1.25rem)] flex-col px-6 py-6 sm:px-10 sm:py-8 lg:min-h-0 lg:px-[10%] lg:py-9">
          <header className="flex items-center justify-between">
            <Logo className="rounded-full border border-ink/20 px-5 py-2.5" />
            <Link
              href="/"
              aria-label="Return to Auvryx home"
              className="flex size-11 items-center justify-center rounded-full bg-white/75 text-ink transition hover:bg-white lg:hidden"
            >
              <X className="size-5" />
            </Link>
          </header>

          <div className="flex flex-1 items-center justify-center py-10 lg:py-12">
            <div className="w-full max-w-[29rem]">{children}</div>
          </div>

          <footer className="flex flex-wrap items-center justify-between gap-x-5 gap-y-2 text-xs text-ink/55">
            <Link href="/" className="transition hover:text-ink">← Back to home</Link>
            <Link href="/terms" className="underline underline-offset-4 transition hover:text-ink">Terms &amp; Conditions</Link>
          </footer>
        </section>

        <aside className="relative hidden min-h-[44rem] overflow-hidden rounded-[2.5rem] bg-[#f1f1ee] text-white lg:m-4 lg:ml-0 lg:block">
          <div
            aria-hidden="true"
            className="absolute inset-0 overflow-hidden rounded-[2.5rem]"
            style={{
              maskImage: "radial-gradient(circle 6.5rem at 100% 0, transparent 99%, black 100%)",
              WebkitMaskImage: "radial-gradient(circle 6.5rem at 100% 0, transparent 99%, black 100%)",
            }}
          >
            <Image
              src="/auth-network.webp"
              alt=""
              fill
              priority
              sizes="(min-width: 1024px) 55vw, 0vw"
              className="object-cover object-[42%_center]"
            />
            <div className="absolute inset-0 bg-[linear-gradient(180deg,rgba(2,30,43,0.35),rgba(5,42,70,0.08)_48%,rgba(2,30,43,0.3))]" />
            <div className="absolute inset-0 bg-cobalt/10 mix-blend-color" />
          </div>
          <div className="absolute -right-28 top-[18%] size-[34rem] rounded-full border border-white/10" />
          <div className="absolute -right-12 top-[28%] size-[25rem] rounded-full border border-white/10" />

          <div className="absolute left-[8%] top-[7%] z-20 max-w-sm">
            <p className="text-sm font-medium tracking-[0.16em] text-white/65">YOUR AI BUSINESS PARTNER</p>
            <h2 className="mt-4 text-4xl font-medium leading-[1.08] tracking-[-0.04em] xl:text-5xl">
              Every customer answered. Every day, a sharper business.
            </h2>
            <p className="mt-4 max-w-xs text-base leading-7 text-white/75">
              Auvryx answers calls and messages around the clock, and helps you run the books, the paperwork and the marketing.
            </p>
          </div>

          <div className="absolute left-[7%] top-[43%] z-20 flex items-center gap-3 rounded-2xl border border-white/30 bg-white/15 px-4 py-3 shadow-lg backdrop-blur-xl">
            <span className="flex size-10 items-center justify-center rounded-full bg-[#c8f24a] text-ink">
              <Headset className="size-5" />
            </span>
            <span>
              <span className="block text-sm font-semibold">Your Auvryx AI</span>
              <span className="mt-0.5 block text-xs text-white/70">Online and ready</span>
            </span>
            <span className="ml-2 size-2 rounded-full bg-[#c8f24a] shadow-[0_0_12px_rgba(200,242,74,0.8)]" />
          </div>

          <div className="absolute bottom-[9%] left-[8%] z-20 flex items-center gap-3 rounded-2xl border border-white/35 bg-white/90 px-4 py-3 text-ink shadow-xl backdrop-blur-xl">
            <span className="flex size-9 items-center justify-center rounded-full bg-[#c8f24a]">
              <Check className="size-4" />
            </span>
            <span>
              <span className="block text-sm font-semibold">Appointment booked</span>
              <span className="mt-0.5 block text-xs text-ink/55">Added to your calendar</span>
            </span>
            <ArrowUpRight className="ml-2 size-4 text-ink/50" />
          </div>

          <Link
            href="/"
            aria-label="Return to Auvryx home"
            className="absolute right-4 top-4 z-30 flex size-16 items-center justify-center rounded-full bg-white/90 text-ink shadow-sm transition hover:bg-white"
          >
            <X className="size-5" />
          </Link>
        </aside>
      </div>
    </main>
  );
}
