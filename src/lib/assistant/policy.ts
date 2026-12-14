export const actions = {
  book_appointment: "Book appointments",
  create_invoice: "Create and email invoices",
  create_business_document: "Create business documents",
  record_cashbook_entry: "Post cashbook entries",
  add_knowledge: "Add knowledge",
  update_company_profile: "Update business profile",
  delete_knowledge: "Delete knowledge",
  system_change: "Change connected systems",
  build_bot: "Build or rebuild bots",
  request_from_client: "Email onboarding requests",
} as const;
export type Action = keyof typeof actions;
export const publicActions: Action[] = [
  "book_appointment",
  "create_invoice",
  "create_business_document",
];
export const automatic: Action[] = [
  ...publicActions,
  "record_cashbook_entry",
  "add_knowledge",
  "build_bot",
];
export type Rule = "auto" | "ask" | "never";
export type Rules = Partial<Record<Action, Rule>> & {
  invoiceLimit?: number;
  briefOwner?: string;
};
export function decision(
  rules: Rules,
  action: string,
  customer: boolean,
  invoiceCents?: number,
): Rule {
  if (!Object.hasOwn(actions, action)) return customer ? "never" : "ask";
  const key = action as Action;
  if (customer && !publicActions.includes(key)) return "never";
  const rule =
    rules[key] ?? (customer && key === "book_appointment" ? "auto" : "ask");
  if (rule === "never") return rule;
  if (rule !== "auto" || !automatic.includes(key)) return "ask";
  if (
    key === "create_invoice" &&
    (!Number.isSafeInteger(invoiceCents) ||
      invoiceCents! <= 0 ||
      !Number.isSafeInteger(rules.invoiceLimit) ||
      invoiceCents! > (rules.invoiceLimit ?? 0))
  )
    return "ask";
  return "auto";
}
export function outcome(data: unknown) {
  const result = data as Record<string, unknown> | null;
  if (!result || typeof result !== "object") return "unverified";
  if (result.error || result.ok === false || Number(result.status) >= 400)
    return "failed";
  if (result.status === 202 || result.unverified) return "unverified";
  if (result.emailed === false) return "partial";
  if (result.queued === true) return "queued";
  if (result.jobId) return "running";
  return "succeeded";
}

export function restrict(base: Rules, bot: Rules): Rules {
  const result = { ...base };
  for (const key of publicActions) {
    if (bot[key] === "never") result[key] = "never";
    else if (bot[key] === "ask" && base[key] !== "never") result[key] = "ask";
  }
  return result;
}
