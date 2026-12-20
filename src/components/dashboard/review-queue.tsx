"use client";

import { useRef, useState, useTransition } from "react";
import Link from "next/link";
import {
  CheckCircle2,
  FileText,
  History,
  Inbox,
  ListChecks,
  RefreshCw,
  Search,
  ShieldCheck,
  Timer,
  Wallet,
} from "lucide-react";
import { saveReview } from "@/app/(dashboard)/dashboard/follow-ups/actions";
import {
  decide,
  decision,
  localTime,
  price,
  review,
  ReviewError,
  type Board,
  type Decision,
  type Row,
} from "@/lib/follow-ups/model";
import { summary, weekly } from "@/lib/follow-ups/report";
import { QuoteDetails } from "@/components/dashboard/quote-details";
import { formatDay, stamp } from "@/lib/follow-ups/format";

type Tab = "review" | "hold" | "closed";
const tabs = { review: "Review", hold: "On hold", closed: "History" };
const subtle = "text-xs text-muted-foreground";
const panel = "min-w-0 rounded-2xl border bg-card";
const block = "border-t px-4 py-4 sm:px-6";
const tabFor = (r: Row): Tab => (r.stage === "ready" || r.stage === "queued" ? "review" : r.stage);
function sortRows(a: Row, b: Row) {
  return (
    Number(!!b.state.pending) - Number(!!a.state.pending) ||
    (a.state.details.expiry || "9999").localeCompare(b.state.details.expiry || "9999") ||
    a.quote.currency.localeCompare(b.quote.currency) ||
    b.quote.amount - a.quote.amount
  );
}

export function ReviewQueue({
  initial,
  selected,
  owner,
}: {
  initial: Board;
  selected?: string;
  owner: boolean;
}) {
  const [sample, setSample] = useState(initial);
  const board = initial.context.demo ? sample : initial;
  const { context: ctx, rows } = board;
  const [report, setReport] = useState(false);
  const [id, setId] = useState(selected);
  const unknownQuote = selected && selected === id && !rows.some((r) => r.quote.id === selected);
  const [tab, setTab] = useState<Tab>(() =>
    !rows.some((r) => tabFor(r) === "review") && rows.some((r) => r.stage === "hold") ? "hold" : "review",
  );
  const [query, setQuery] = useState("");
  const [error, setError] = useState("");
  const [busy, start] = useTransition();
  const detail = useRef<HTMLElement>(null);
  const active = rows.find((r) => r.quote.id === id);
  const current = active ? tabFor(active) : tab;
  const visible = rows
    .filter(
      (r) =>
        tabFor(r) === current &&
        [r.quote.customer, r.quote.service, r.quote.number]
          .join(" ")
          .toLowerCase()
          .includes(query.trim().toLowerCase()),
    )
    .sort(sortRows);
  const row = unknownQuote ? undefined : (active ?? visible[0]);
  const { ready, urgent, queued, openValue, deposits, net } = summary(board);
  const today = localTime(board.now, ctx.timezone).date;
  function open(r: Row) {
    setReport(false);
    setQuery("");
    setError("");
    setId(r.quote.id);
    requestAnimationFrame(() => {
      if (window.innerWidth < 1280) detail.current?.scrollIntoView({ block: "start" });
      detail.current?.focus({ preventScroll: true });
    });
  }

  function change(action: Decision) {
    if (!row || busy) return;
    setError("");
    const parsed = decision.safeParse(action);
    if (!parsed.success) {
      setError("Check the dates, amounts and review details.");
      return;
    }
    setId(row.quote.id);
    start(async () => {
      try {
        if (ctx.demo) {
          const now = Date.now();
          const { state, events } = decide(row, ctx, parsed.data, now);
          setSample({
            ...board,
            now,
            rows: rows.map((r) =>
              r !== row ? r : review(r.quote, state, ctx, r.snapshot, now, [...events.reverse(), ...r.history]),
            ),
          });
        } else {
          const result = await saveReview({
            id: row.quote.id,
            revision: row.state.revision,
            snapshot: row.snapshot,
            action: parsed.data,
          });
          setError(result.error);
        }
      } catch (e) {
        setError(e instanceof ReviewError ? e.message : "Unable to save. Refresh to check the record.");
      }
    });
  }

  return (
    <div className="mx-auto w-full max-w-[1500px] space-y-5 p-4 pb-24 sm:p-6 sm:pb-24">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-primary">
            {ctx.demo ? "Catering demo · " : ""}
            {ctx.business} · {formatDay(today)}
          </p>
          <h2 className="mt-1 text-2xl sm:text-3xl">{report ? "Weekly results" : "Today’s review"}</h2>
        </div>
        <div className="flex rounded-full border bg-white p-1 text-sm font-medium">
          {["Daily queue", "Weekly report"].map((name, i) => (
            <button
              key={name}
              aria-pressed={report === !!i}
              className="rounded-full px-4 py-2 text-slate-600 aria-pressed:bg-slate-900 aria-pressed:text-white"
              onClick={() => setReport(!!i)}
            >
              {name}
            </button>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <ShieldCheck size={16} className="text-primary" />
        <span>
          <strong>Simulation only.</strong> No messages or payments leave this page.{" "}
          {ctx.demo && "Sample changes reset on reload."}
        </span>
        <a className="ml-auto flex items-center gap-1 text-primary" href="/dashboard/follow-ups">
          <RefreshCw size={13} />
          {ctx.demo ? "Reset demo" : "Refresh"}
        </a>
      </div>
      {board.limited && (
        <p className={subtle}>Showing 200 quotes, with pending approvals first. Totals cover this selection.</p>
      )}
      {report ? (
        <Results board={board} open={open} />
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            {[
              {
                title: "Ready for review",
                value: openValue,
                note: `${ready.length} ready · ${queued.length} awaiting simulation`,
                Icon: ListChecks,
              },
              {
                title: "Expiring by tomorrow",
                value: urgent.length,
                note: "Among quotes ready to review",
                Icon: Timer,
              },
              {
                title: "Deposits after refunds",
                value: net,
                note: `${deposits.length} recorded in this review`,
                Icon: Wallet,
              },
            ].map(({ title, value, note, Icon }, i) => (
              <div
                key={title}
                className={`rounded-2xl border p-4 sm:p-5 ${i ? "bg-white" : "col-span-2 border-primary bg-primary text-white sm:col-span-1"}`}
              >
                <div className="flex items-center gap-2 text-sm">
                  <Icon size={17} />
                  {title}
                </div>
                <div className="my-1 break-words text-xl font-medium tracking-tight tabular-nums sm:text-3xl">
                  {value}
                </div>
                <p className={i ? subtle : "text-xs text-blue-100"}>{note}</p>
              </div>
            ))}
          </div>
          <div className="grid items-start gap-4 xl:grid-cols-[minmax(330px,2fr)_minmax(475px,3fr)]">
            <aside className={panel}>
              <div className="flex justify-between gap-1 border-b px-3 sm:px-5">
                {(Object.keys(tabs) as Tab[]).map((key) => (
                  <button
                    key={key}
                    aria-pressed={key === current}
                    onClick={() => {
                      setTab(key);
                      setId(undefined);
                      setError("");
                      setQuery("");
                    }}
                    className="border-b-2 border-transparent py-4 text-sm font-medium text-slate-600 aria-pressed:border-primary aria-pressed:text-primary"
                  >
                    {tabs[key]} <span className="text-xs">{rows.filter((r) => tabFor(r) === key).length}</span>
                  </button>
                ))}
              </div>
              <label className="relative mx-4 my-3 block">
                <Search size={16} className="absolute top-3 left-3 text-slate-400" />
                <input
                  className="h-10 w-full border pr-3 pl-9 text-sm"
                  aria-label="Find quote"
                  placeholder="Find a customer or quote"
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setId(undefined);
                    setError("");
                  }}
                />
              </label>
              <div className="max-h-80 divide-y overflow-y-auto rounded-b-2xl border-t xl:max-h-[65vh]">
                {visible.map((r) => (
                  <button
                    key={r.quote.id}
                    aria-pressed={row === r}
                    onClick={() => open(r)}
                    className="w-full border-l-[3px] border-l-transparent p-4 text-left hover:bg-slate-50 aria-pressed:border-l-primary aria-pressed:bg-blue-50"
                  >
                    <span className="flex flex-wrap justify-between gap-x-2 text-sm font-semibold">
                      <span className="break-all">{r.quote.customer}</span>
                      <span className="tabular-nums">{price(r.quote.amount, r.quote.currency)}</span>
                    </span>
                    <span className="mt-1 block truncate text-sm text-slate-600">{r.quote.service}</span>
                    <span className="mt-3 flex flex-wrap items-center justify-between gap-1.5 text-xs">
                      <span className={r.stage === "queued" ? "font-medium text-primary" : "text-slate-600"}>
                        {r.reason}
                      </span>
                      {r.stage === "ready" && (
                        <span
                          className={
                            urgent.includes(r)
                              ? "rounded-md bg-amber-100 px-2 py-1 text-amber-900"
                              : "text-slate-600"
                          }
                        >
                          Expires {formatDay(r.state.details.expiry).slice(0, -5)}
                        </span>
                      )}
                    </span>
                  </button>
                ))}
                {!visible.length && (
                  <div className="px-4 py-10 text-center text-sm text-slate-600">
                    <Inbox className="mx-auto mb-3 text-primary" />
                    {query
                      ? "No matching quotes."
                      : !rows.length
                        ? "Create your first quotation in Documents."
                        : current === "review"
                          ? "All caught up. Check On hold for quotes that need details."
                          : "No quotations here yet."}
                  </div>
                )}
              </div>
            </aside>
            <section
              ref={detail}
              tabIndex={-1}
              aria-label="Selected quotation"
              className={panel + " scroll-mt-20 outline-none"}
            >
              {!row ? (
                <div className="p-8 text-center">
                  <FileText className="mx-auto mb-4 text-primary" />
                  {unknownQuote && <p>This quotation is outside the current review list.</p>}
                  <Link href="/dashboard/documents" className="text-sm font-medium text-primary">
                    Open Documents →
                  </Link>
                </div>
              ) : (
                <>
                  <fieldset disabled={busy} className="min-w-0 [overflow-wrap:anywhere] disabled:opacity-60">
                    <QuoteDetails
                      key={row.quote.id + "-" + row.state.revision}
                      row={row}
                      board={board}
                      owner={owner}
                      change={change}
                    />
                  </fieldset>
                  {error && (
                    <p role="alert" className="mx-4 mb-4 rounded-lg bg-red-50 p-3 text-sm text-red-900">
                      {error}
                    </p>
                  )}
                  <div className={block} aria-live="polite">
                    <h3 className="mb-3 flex items-center gap-2 text-sm">
                      <History size={16} />
                      Activity
                    </h3>
                    <ol className="space-y-3 text-sm">
                      {row.history.map((entry, i) => (
                        <li key={i} className="flex gap-3">
                          <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" />
                          <div>
                            {entry.label}
                            <p className={subtle}>
                              {stamp(entry.time, board)} ·{" "}
                              {ctx.team.find((m) => m.id === entry.actor)?.name || "Former member"}
                              {entry.reference && ` · Ref ${entry.reference.slice(0, 8)}`}
                            </p>
                          </div>
                        </li>
                      ))}
                      <li className="flex gap-3">
                        <FileText size={16} className="mt-0.5 shrink-0 text-slate-500" />
                        <div>
                          Quote created
                          <p className={subtle}>
                            {stamp(row.quote.created, board)} · {row.quote.source}
                          </p>
                        </div>
                      </li>
                    </ol>
                  </div>
                </>
              )}
            </section>
          </div>
        </>
      )}
    </div>
  );
}

function Results({ board, open }: { board: Board; open: (r: Row) => void }) {
  const { assisted, usual, start, today } = weekly(board);
  return (
    <section className={panel + " space-y-5 p-4 sm:p-6"}>
      <header>
        <h3 className="text-xl">
          Quotes issued {formatDay(start)} – {formatDay(today)}
        </h3>
        <p className="mt-1 text-sm text-slate-600">
          One quote per recipient, using the latest version. Usual service includes all quotes without a
          simulated reminder, including open ones.
        </p>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        {[assisted, usual].map((group, i) => (
          <article className="min-w-0 rounded-xl border p-4" key={i}>
            <h3>{i ? "Usual service" : "Simulated follow-up"}</h3>
            <p className="mt-3 text-3xl font-medium tracking-tight">{group.conversion}</p>
            <p className={subtle}>
              {group.converted} of {group.rows.length} with a net deposit
            </p>
            <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
              <div
                className={i ? "h-full bg-slate-500" : "h-full bg-primary"}
                style={{ width: group.rows.length ? group.conversion : "0%" }}
              />
            </div>
            <dl className="mt-4 divide-y text-sm">
              {[
                ["Net deposits", group.net],
                ["Refunds", group.refunded],
                ["Replies", group.replies],
                ["Jobs completed", group.completed],
                ["Cancellations", group.cancelled],
                ["Complaints", group.complaints],
                ["Direct costs", group.costs],
                ["Staff time", group.costed ? group.minutes + " min" : "—"],
              ].map(([key, value]) => (
                <div key={key} className="flex flex-wrap justify-between gap-2 py-2">
                  <dt className="text-slate-600">{key}</dt>
                  <dd className="font-medium">{value}</dd>
                </div>
              ))}
            </dl>
            <p className={subtle}>
              Costs and time entered for {group.costed} of {group.rows.length}.
            </p>
            <div className="mt-4 flex flex-wrap gap-2">
              {group.rows.map((r) => (
                <button
                  key={r.quote.id}
                  onClick={() => open(r)}
                  className="rounded-lg bg-accent px-2 py-1 text-xs font-medium text-primary"
                >
                  {r.quote.number} ↗
                </button>
              ))}
            </div>
          </article>
        ))}
      </div>
      <p className="text-sm text-slate-600">
        {Math.min(assisted.rows.length, usual.rows.length) < 20 && <strong>Small sample. </strong>}
        Deposits show recorded cash after refunds. Simulated messages cannot establish additional revenue or
        incremental profit.
      </p>
    </section>
  );
}
