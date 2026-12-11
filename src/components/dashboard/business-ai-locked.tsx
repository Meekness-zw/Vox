import Link from "next/link";
import { ArrowUpRight, Lock } from "lucide-react";
import { Topbar } from "@/components/dashboard/topbar";

/** Shown in place of a Business AI page when the workspace is on Starter. */
export function BusinessAiLocked({ title, what }: { title: string; what: string }) {
  return (
    <>
      <Topbar title={title} showSearch={false} />
      <main className="p-4 sm:p-6">
        <div className="glass-dark relative mx-auto mt-6 max-w-2xl overflow-hidden rounded-[2rem] p-10 text-white">
          <div aria-hidden="true" className="absolute -right-24 -top-24 size-72 rounded-full bg-signal/25 blur-3xl" />
          <span className="flex size-12 items-center justify-center rounded-full bg-white/10">
            <Lock className="size-5 text-signal" />
          </span>
          <p className="mt-6 font-mono text-xs uppercase tracking-[0.08em] text-white/50">Business AI</p>
          <h2 className="mt-2 text-3xl leading-tight">{title} is part of the Business AI</h2>
          <p className="mt-4 max-w-lg text-base leading-7 text-white/65">
            Your Starter plan covers answering your customers: calls, chat, SMS and bookings. {what} Upgrade to Growth to unlock it,
            along with the meeting room, bookkeeping, invoices and social media tools.
          </p>
          <Link
            href="/dashboard/billing"
            className="liquid-glass-lime group mt-8 inline-flex h-11 items-center gap-2 rounded-full pl-6 pr-1.5 text-sm font-semibold"
          >
            See plans from $439/month
            <span className="flex size-8 items-center justify-center rounded-full bg-ink text-signal transition-transform group-hover:rotate-45">
              <ArrowUpRight className="size-4" />
            </span>
          </Link>
        </div>
      </main>
    </>
  );
}
