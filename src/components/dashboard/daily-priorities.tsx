import Link from "next/link";
import { ArrowUpRight, CalendarClock, ListChecks, MessagesSquare, Receipt } from "lucide-react";
import type { SessionPayload } from "@/lib/auth/session";
import { sql } from "@/lib/db";
import { workspaceHasBusinessAi } from "@/lib/entitlements";
import { pilotAvailable, readBoard } from "@/lib/follow-ups/store";
import { summary } from "@/lib/follow-ups/report";
import { listClientInvoices } from "@/lib/repository";
import { day } from "@/lib/follow-ups/model";

async function priorities(session: SessionPayload, finance: boolean) {
  const { workspaceId } = session;
  if (!sql) {
    const invoices = finance
      ? (await listClientInvoices(workspaceId)).filter(
          (i) => i.status === "sent" && Date.parse(i.sentAt ?? i.createdAt) <= Date.now() - 7 * day,
        )
      : [];
    return { waiting: 0, first: "", upcoming: 0, aging: invoices.length, invoice: invoices[0]?.id };
  }
  const [record] = await sql`with waiting as (
    select id,priority,handoff_requested_at from conversations
    where workspace_id=${workspaceId} and inbox_status='needs_human'
  ), aging as (
    select id,coalesce(sent_at,created_at) sent from client_invoices where ${finance} and workspace_id=${workspaceId}
      and status='sent' and coalesce(sent_at,created_at)<=now() - interval '7 days'
  )
  select (select count(*)::int from waiting) waiting,
    (select id from waiting order by case priority when 'urgent' then 1 when 'high' then 2 else 3 end,
      handoff_requested_at nulls last limit 1) as first,
    (select count(*)::int from appointments where workspace_id=${workspaceId} and status='confirmed'
      and starts_at>=now() and starts_at<now()+interval '24 hours') upcoming,
    (select count(*)::int from aging) aging,(select id from aging order by sent limit 1) invoice`;
  return record;
}

export async function DailyPriorities({ session }: { session: SessionPayload }) {
  const finance =
    ["Owner", "Admin"].includes(session.role ?? "") && (await workspaceHasBusinessAi(session.workspaceId));
  const [r, review] = await Promise.all([
    priorities(session, finance).catch(() => null),
    finance && pilotAvailable(session)
      ? readBoard(sql, session)
          .then(summary)
          .catch(() => null)
      : null,
  ]);
  const cards = [
    ...(r
      ? [
          {
            Icon: MessagesSquare,
            label: "Waiting for a person",
            detail: r.waiting ? "Open highest priority" : "View Team Inbox",
            value: r.waiting,
            href:
              "/dashboard/conversations?view=needs_human" +
              (r.first ? `&conversation=${encodeURIComponent(r.first)}` : ""),
          },
          {
            Icon: CalendarClock,
            label: "Bookings in 24 hours",
            detail: "Check the calendar",
            value: r.upcoming,
            href: "/dashboard/appointments",
          },
        ]
      : []),
    ...(review
      ? [
          {
            Icon: ListChecks,
            label: sql ? "Quote follow-ups" : "Quote demo",
            detail: review.urgent.length
              ? `${review.urgent.length} expiring by tomorrow`
              : `${review.checks.length} need verification`,
            value: review.ready.length + review.queued.length + review.checks.length,
            href: "/dashboard/follow-ups",
          },
        ]
      : []),
    ...(finance && r
      ? [
          {
            Icon: Receipt,
            label: "Unpaid after 7 days",
            detail: r.invoice ? "Open oldest invoice" : "View invoices",
            value: r.aging,
            href: r.invoice
              ? `/dashboard/invoices?invoice=${encodeURIComponent(r.invoice)}`
              : "/dashboard/invoices",
          },
        ]
      : []),
  ];
  return (
    <section aria-label="Daily priorities" className="rounded-2xl border bg-white px-4 py-4 sm:px-5">
      <h3 className="mb-3 text-lg">
        Today’s priorities{!sql && <span className="ml-2 text-xs font-normal text-slate-500">Sample data</span>}
      </h3>
      {!r && <p className="text-sm text-slate-600">Couldn’t refresh the latest activity.</p>}
      <div
        className={`grid grid-cols-2 gap-2 ${cards.length === 4 ? "xl:grid-cols-4" : cards.length === 3 ? "md:grid-cols-3" : ""}`}
      >
        {cards.map(({ Icon, label, detail, value, href }) => (
          <Link key={href} href={href} className="group rounded-xl bg-slate-50 p-3 transition hover:bg-blue-50">
            <div className="flex items-center gap-2">
              <Icon className="shrink-0 text-primary" size={17} />
              <span className="text-xl font-medium tabular-nums">{value}</span>
              <ArrowUpRight size={16} className="ml-auto text-slate-400 group-hover:text-primary" />
            </div>
            <p className="mt-1 text-sm font-medium">{label}</p>
            <p className="mt-0.5 text-xs text-slate-600">{detail}</p>
          </Link>
        ))}
      </div>
    </section>
  );
}
