import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, CalendarDays, Check, Clock3, Mail } from "lucide-react";
import { Button } from "@/components/ui/button";
import { decision, price, type Board, type Decision, type Row } from "@/lib/follow-ups/model";
import { formatDay, stamp } from "@/lib/follow-ups/format";
import { netDeposit } from "@/lib/follow-ups/report";

const field = "block mt-1.5 w-full h-10 border px-3 text-sm";
const subtle = "text-xs text-muted-foreground";
const block = "border-t px-4 py-4 sm:px-6";

export function QuoteDetails({
  row,
  board,
  owner,
  change,
}: {
  row: Row;
  board: Board;
  owner: boolean;
  change: (action: Decision) => void;
}) {
  const { quote: q, state: s } = row;
  const { context: ctx } = board;
  const [tool, setTool] = useState("");
  const [outcome, setOutcome] = useState(
    s.deposit || s.decline || s.cancelled || q.settled ? "reply" : "deposit",
  );
  const verified = s.verifiedVersion === row.snapshot;
  const teammates = ctx.team.filter((m) => m.id !== ctx.userId);
  const member = ctx.team.find((m) => m.id === s.member);
  const pending = s.pending;
  const canSimulate = row.canDispatch;
  const tools = [
    ["outcome", "Record outcome"],
    ["details", row.stage === "hold" && !verified ? "Check details" : "Edit review"],
    ["costs", "Costs & time"],
    ...(teammates.length && row.stage !== "closed" && !s.hold ? [["handoff", "Hand off"]] : []),
  ];
  return (
    <>
      <div className="space-y-4 p-4 sm:px-6 sm:py-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <div className="flex flex-wrap gap-2 text-xs text-slate-600">
              <span>
                {q.number} · {q.source}
              </span>
              {!ctx.demo && (
                <a
                  className="flex items-center gap-0.5 text-primary"
                  href={`/api/documents/${encodeURIComponent(q.id)}/pdf`}
                  target="_blank"
                  rel="noreferrer"
                >
                  PDF
                  <ArrowUpRight size={13} />
                </a>
              )}
              {q.thread && (
                <Link
                  className="text-primary"
                  href={`/dashboard/conversations?conversation=${encodeURIComponent(q.thread)}`}
                >
                  Inbox ↗
                </Link>
              )}
            </div>
            <h2 className="mt-1 break-words text-2xl">{q.customer}</h2>
            <p className="mt-0.5 break-words text-sm text-slate-600">{q.service}</p>
          </div>
          <span className="text-xl font-medium tracking-tight tabular-nums">{price(q.amount, q.currency)}</span>
        </div>
        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          {[
            ["Last contact", stamp(q.lastContact, board)],
            ["Quote expires", formatDay(s.details.expiry)],
            ["Event date", formatDay(s.details.eventDate)],
            ["Assignee", member?.name ?? (s.member ? "Inactive" : "Owner")],
            ["Language", s.details.language === "sn" ? "Shona" : "English"],
            ["Last revision", stamp(q.updated, board)],
          ].map(([key, value]) => (
            <div key={key}>
              <dt className={subtle}>{key}</dt>
              <dd className="mt-1 break-words">{value}</dd>
            </div>
          ))}
        </dl>
        {s.details.eventDate && (
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <CalendarDays size={15} />
            <span>
              {q.bookingCount} confirmed bookings on event day ·{" "}
              <Link className="text-primary" href="/dashboard/appointments">
                Check calendar ↗
              </Link>
            </span>
          </div>
        )}
        <div className="rounded-xl border bg-slate-50 p-4 text-sm">
          <p className="flex items-center gap-2 font-semibold">
            <Clock3 size={16} className="shrink-0 text-primary" />
            {row.reason}
          </p>
          {row.stage !== "closed" && (
            <p className="mt-1 text-xs text-slate-600">
              Minimum wait {s.details.delay}h · {ctx.timezone} ·{" "}
              {ctx.demo ? "Demo hours always open" : "Business hours only"}
            </p>
          )}
          {(row.stage === "ready" || pending) && (
            <>
              <div className="my-3 border-t pt-3">
                <p className="mb-1 break-words text-xs text-slate-600">From {ctx.business}</p>
                <p className="mb-2 flex items-center gap-2 break-all text-xs text-slate-600">
                  <Mail size={14} className="shrink-0" />
                  To {q.recipient}
                </p>
                <p className="break-words leading-relaxed">{pending?.message || row.message}</p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {owner && !pending && (
                  <Button onClick={() => change({ type: "approve", message: row.message })}>
                    <Check />
                    Approve reminder
                  </Button>
                )}
                {owner && pending && (
                  <Button onClick={() => change({ type: "dispatch", reference: pending.reference })}>
                    {canSimulate ? "Simulate send" : "Clear invalid approval"}
                  </Button>
                )}
                {pending && (
                  <Button variant="secondary" onClick={() => change({ type: "cancel" })}>
                    Cancel reminder
                  </Button>
                )}
                {!pending && (
                  <Button variant="secondary" onClick={() => change({ type: "snooze" })}>
                    Snooze 24h
                  </Button>
                )}
                {!pending && (
                  <Button variant="ghost" onClick={() => change({ type: "dismiss" })}>
                    Dismiss
                  </Button>
                )}
              </div>
              <p className="mt-2 text-xs text-slate-600">
                {!owner
                  ? "Only an owner can approve and simulate a reminder."
                  : pending
                    ? `Approval valid until ${stamp(pending.until, board)}. Changes cancel this reminder.`
                    : "Approval queues one simulation for 15 minutes. You choose when to run it."}
              </p>
            </>
          )}
          {s.deposit && <p className="mt-2">Net deposit · {price(netDeposit(row), q.currency)}</p>}
          {(s.hold || (s.snoozedUntil && s.snoozedUntil > board.now)) && (
            <Button className="mt-3" variant="secondary" onClick={() => change({ type: "reopen" })}>
              Return to review
            </Button>
          )}
        </div>
        <div className="flex flex-wrap gap-2">
          {tools.map(([id, label]) => (
            <Button
              key={id}
              variant={tool === id ? "primary" : "secondary"}
              size="sm"
              aria-expanded={tool === id}
              onClick={() => setTool(tool === id ? "" : id)}
            >
              {label}
            </Button>
          ))}
        </div>
      </div>
      {tool && (
        <form
          className={block + " space-y-3 text-sm"}
          onSubmit={(e) => {
            e.preventDefault();
            const data = new FormData(e.currentTarget);
            const get = (k: string) => String(data.get(k) || "");
            const cents = (k: string) => Math.round(Number(get(k)) * 100);
            if (tool === "outcome") {
              const parsed = decision.safeParse(
                outcome === "deposit" || outcome === "refund"
                  ? { type: outcome, amount: cents("amount") }
                  : { type: outcome },
              );
              if (parsed.success) change(parsed.data);
            }
            if (tool === "handoff") change({ type: "handoff", member: get("member") });
            if (tool === "costs")
              change({ type: "costs", direct: cents("direct"), minutes: Number(get("minutes")) });
            if (tool === "details")
              change({
                type: "edit",
                details: {
                  language: get("language") === "sn" ? "sn" : "en",
                  eventDate: get("eventDate"),
                  expiry: get("expiry"),
                  delay: Number(get("delay")),
                  verified: data.has("verified"),
                  capacity: data.has("capacity"),
                },
              });
          }}
        >
          {pending && <p className="text-amber-900">Saving will cancel the queued reminder.</p>}
          {tool === "details" && (
            <>
              <p className="break-all">Recipient · {q.recipient || "Missing"}</p>
              <div className="grid gap-3 sm:grid-cols-2">
                <label>
                  Event date
                  <input className={field} name="eventDate" type="date" defaultValue={s.details.eventDate} />
                </label>
                <label>
                  Quote expiry
                  <input
                    required
                    className={field}
                    name="expiry"
                    type="date"
                    max={q.expiry || undefined}
                    defaultValue={s.details.expiry}
                  />
                </label>
                <label>
                  Wait in hours
                  <input
                    className={field}
                    required
                    name="delay"
                    type="number"
                    min={1}
                    max={168}
                    defaultValue={s.details.delay}
                  />
                </label>
                <label>
                  Preferred language
                  <select className={field} name="language" defaultValue={s.details.language}>
                    <option value="en">English</option>
                    <option value="sn">Shona</option>
                  </select>
                </label>
              </div>
              <label className="flex items-start gap-2">
                <input
                  className="mt-1"
                  type="checkbox"
                  name="verified"
                  defaultChecked={verified && s.details.verified}
                />
                I verified the recipient, consent and that the latest quote was shared.
              </label>
              <label className="flex items-start gap-2">
                <input
                  className="mt-1"
                  type="checkbox"
                  name="capacity"
                  defaultChecked={verified && s.details.capacity}
                />
                I checked capacity for this job.
              </label>
              <p className={subtle}>
                Reissue the document to change the recipient or price.{" "}
                {!ctx.demo &&
                  "After changing the event date, reopen this form to confirm capacity against the updated calendar."}
              </p>
            </>
          )}
          {tool === "handoff" && (
            <label className="block">
              Assign follow-up to
              <select required name="member" className={field}>
                {teammates.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          {tool === "costs" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <label>
                Direct costs ({q.currency})
                <input
                  required
                  name="direct"
                  className={field}
                  type="number"
                  min="0"
                  step="0.01"
                  defaultValue={s.costs && s.costs.direct / 100}
                />
              </label>
              <label>
                Staff minutes
                <input
                  required
                  name="minutes"
                  className={field}
                  type="number"
                  min="0"
                  max="10080"
                  defaultValue={s.costs?.minutes}
                />
              </label>
            </div>
          )}
          {tool === "outcome" && (
            <>
              <label className="block">
                Outcome
                <select className={field} value={outcome} onChange={(e) => setOutcome(e.target.value)}>
                  {Object.entries({
                    deposit: "Deposit received",
                    reply: "Customer replied",
                    decline: "Declined",
                    optOut: "Opted out",
                    completed: "Job completed",
                    cancelled: "Job cancelled",
                    refund: "Refund issued",
                    complaint: "Complaint",
                  }).map(([id, name]) => (
                    <option key={id} value={id}>
                      {name}
                    </option>
                  ))}
                </select>
              </label>
              {["deposit", "refund"].includes(outcome) && (
                <label className="block">
                  Amount ({q.currency})
                  <input
                    name="amount"
                    className={field}
                    type="number"
                    min="0.01"
                    step="0.01"
                    max={(outcome === "refund" ? netDeposit(row) : q.amount) / 100}
                    required
                  />
                </label>
              )}
              <p className={subtle}>
                For follow-up reporting only. No money moves or accounting entries are created.
              </p>
            </>
          )}
          <Button type="submit">{tool === "outcome" ? "Save outcome" : "Save changes"}</Button>
        </form>
      )}
    </>
  );
}
