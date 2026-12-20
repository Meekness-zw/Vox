import { day, localTime, price, type Board, type Row } from "./model";

export function totals(rows: Row[], amount: (row: Row) => number) {
  const balances = new Map<string, number>();
  for (const row of rows) {
    const currency = row.quote.currency;
    balances.set(currency, (balances.get(currency) ?? 0) + amount(row));
  }
  return Array.from(balances, ([currency, value]) => price(value, currency)).join(" · ") || "—";
}

export function netDeposit(row: Row) {
  return (row.state.deposit ?? 0) - (row.state.refunded ?? 0);
}

export function summary(board: Board) {
  const today = localTime(board.now, board.context.timezone).date;
  const tomorrow = new Date(Date.parse(today) + day).toISOString().slice(0, 10);
  const ready = board.rows.filter((r) => r.stage === "ready");
  const queued = board.rows.filter((r) => r.stage === "queued");
  const urgent = ready.filter((r) => r.state.details.expiry <= tomorrow);
  const deposits = board.rows.filter((r) => r.state.deposit);
  const checks = board.rows.filter(
    (r) =>
      r.stage === "hold" &&
      (!r.state.details.verified || !r.state.details.capacity || r.state.verifiedVersion !== r.snapshot),
  );
  return {
    ready,
    queued,
    urgent,
    deposits,
    checks,
    openValue: totals(ready, (r) => r.quote.amount),
    net: totals(deposits, netDeposit),
  };
}

// One row per recipient in the same seven local dates. Prefer the newest quote,
// including undecided quotes, so a previous version cannot earn a second win.
export function weekly(board: Board) {
  const today = localTime(board.now, board.context.timezone).date;
  const start = new Date(Date.parse(today) - day * 6).toISOString().slice(0, 10);
  const seen = new Set<string>();
  const recent = board.rows
    .slice()
    .sort((a, b) => b.quote.created - a.quote.created)
    .filter(({ quote }) => {
      if (
        quote.superseded ||
        !quote.recipient ||
        seen.has(quote.contactKey) ||
        quote.created > board.now ||
        localTime(quote.created, board.context.timezone).date < start
      )
        return false;
      seen.add(quote.contactKey);
      return true;
    });
  function group(rows: Row[]) {
    const converted = rows.filter((row) => netDeposit(row) > 0);
    const costed = rows.filter((r) => r.state.costs);
    return {
      rows,
      converted: converted.length,
      conversion: rows.length ? Math.round((100 * converted.length) / rows.length) + "%" : "—",
      net: totals(rows, netDeposit),
      costs: totals(costed, (r) => r.state.costs!.direct),
      minutes: costed.reduce((sum, r) => sum + r.state.costs!.minutes, 0),
      costed: costed.length,
      complaints: rows.filter((r) => r.state.complaint).length,
      replies: rows.filter((r) => r.state.reply || r.quote.reply).length,
      completed: rows.filter((r) => r.state.completed).length,
      cancelled: rows.filter((r) => r.state.cancelled).length,
      refunded: totals(rows, (r) => r.state.refunded ?? 0),
    };
  }
  const assisted = group(recent.filter((r) => r.state.sent));
  // Keep all unassisted recipients, including open quotes with no outcome.
  // Selecting only recorded decisions would inflate the comparison rate.
  const usual = group(recent.filter((r) => !r.state.sent));
  return { start, today, assisted, usual };
}
