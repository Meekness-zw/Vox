import { listAgents } from "@/lib/repository";
import { Topbar } from "@/components/dashboard/topbar";
import { Card, CardHeader, CardContent, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { requireSession } from "@/lib/auth/session-cookies";
import { isVoxAdmin } from "@/lib/admin";
import { isDbEnabled } from "@/lib/db";
import { history, rulesFor } from "@/lib/assistant/delegation";
import {
  actions,
  automatic,
  publicActions,
  type Action,
} from "@/lib/assistant/policy";
import { review, saveRules, rememberFeedback } from "./actions";

export const maxDuration = 300;
export default async function Tasks({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const suggestion = await searchParams;
  const s = await requireSession();
  if (!isDbEnabled || s.actingAsWorkspace)
    return (
      <>
        <Topbar title="Tasks & permissions" />
        <div className="p-4 sm:p-6">
          <Card className="p-6">Use your own connected dashboard to manage tasks.</Card>
        </div>
      </>
    );
  const platform = isVoxAdmin(s.email);
  const owner = s.role === "Owner" || platform;
  const bots = owner ? await listAgents(s.workspaceId) : [];
  const rows = await history(
    s.workspaceId,
    s.userId,
    owner || s.role === "Admin",
  );
  return (
    <>
      <Topbar title="Tasks & permissions" />
      <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-6">
        <Card>
          <CardHeader>
            <CardTitle>Assignments</CardTitle>
            <p className="text-sm text-muted-foreground">
              Review the details before approving. Cancelling stops all
              remaining steps. Approvals expire after seven days. Times are
              shown in UTC.
            </p>
          </CardHeader>
          <CardContent className="divide-y">
            {suggestion.feedback === "saved" && (
              <p role="status" className="py-2 text-sm">
                Saved in your assistant’s working preferences.
              </p>
            )}
            {!rows.length && (
              <p className="text-sm">
                No delegated work yet. Try asking your assistant to remind you
                to review open invoices tomorrow morning.
              </p>
            )}
            {rows.map((row) => (
              <div key={row.id} className="space-y-2 py-4 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <strong className="break-words">{row.title}</strong>
                  <span className="rounded-full bg-muted px-3 py-1 text-xs font-medium">
                    {row.state === "approval" ? "Needs approval" : row.state}
                  </span>
                </div>
                <p className="break-words">
                  {row.position + 1}. {row.summary}
                </p>
                <p className="text-xs text-muted-foreground">
                  {row.due.toUTCString()} · {row.audience}{" "}
                  {row.result && " · " + row.result}
                </p>
                {row.state === "approval" && (
                  <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-muted p-3 text-xs">
                    {JSON.stringify(
                      {
                        ...row.payload.args,
                        ...(row.payload.customer
                          ? {
                              contactOnFile: {
                                phone: row.payload.customer.contactPhone,
                                email: row.payload.customer.contactEmail,
                              },
                            }
                          : {}),
                      },
                      null,
                      2,
                    )}
                  </pre>
                )}
                {row.audience !== "customer" &&
                  [
                    "succeeded",
                    "partial",
                    "failed",
                    "blocked",
                    "unverified",
                    "cancelled",
                  ].includes(row.state) && (
                    <details>
                      <summary className="cursor-pointer text-xs text-muted-foreground">
                        Teach my assistant for next time
                      </summary>
                      <form
                        className="mt-2 space-y-2"
                        action={rememberFeedback}
                      >
                        <input type="hidden" name="id" value={row.id} />
                        <textarea
                          name="note"
                          required
                          maxLength={220}
                          className="w-full rounded-md border p-2"
                          aria-label="Working preference"
                          placeholder="What should I do differently next time?"
                        />
                        <p className="text-xs text-muted-foreground">
                          This updates your preferences. Permissions stay the
                          same.
                        </p>
                        <Button size="sm" type="submit">
                          Remember feedback
                        </Button>
                      </form>
                    </details>
                  )}
                {["approval", "queued", "running"].includes(row.state) && (
                  <form action={review} className="flex flex-wrap gap-2">
                    <input type="hidden" name="id" value={row.id} />
                    {row.state === "approval" ? (
                      <Button size="sm" name="decision" value="approve">
                        Approve step
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        variant="outline"
                        name="decision"
                        value="refresh"
                      >
                        Check progress
                      </Button>
                    )}
                    {row.state !== "running" && (
                      <Button
                        size="sm"
                        variant="outline"
                        name="decision"
                        value="cancel"
                      >
                        Cancel remaining work
                      </Button>
                    )}
                  </form>
                )}
              </div>
            ))}
          </CardContent>
        </Card>
        {owner && bots.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle>Limits for individual bots</CardTitle>
              <p className="text-sm text-muted-foreground">
                Each bot follows the customer permissions below. These limits
                can only tighten those rules.
              </p>
            </CardHeader>
            <CardContent className="divide-y">
              {await Promise.all(
                bots.map(async (bot) => {
                  const rules = await rulesFor(s.workspaceId, "bot:" + bot.id);
                  return (
                    <details className="py-3 text-sm" key={bot.id}>
                      <summary className="cursor-pointer font-medium">
                        {bot.name} · {bot.type}
                      </summary>
                      <form
                        action={saveRules}
                        className="mt-4 max-w-lg space-y-3"
                      >
                        <input name="bot" value={bot.id} type="hidden" />
                        {publicActions.map((key) => (
                          <label
                            className="flex items-center justify-between gap-2"
                            key={key}
                          >
                            {actions[key]}
                            <select
                              className="rounded-md border bg-background p-2"
                              name={key}
                              defaultValue={rules[key] ?? "inherit"}
                            >
                              <option value="inherit">Use business rule</option>
                              <option value="ask">Ask first</option>
                              <option value="never">Never</option>
                            </select>
                          </label>
                        ))}
                        <Button size="sm">Save bot limits</Button>
                      </form>
                    </details>
                  );
                }),
              )}
            </CardContent>
          </Card>
        )}
        {owner && (
          <div className="grid gap-4 lg:grid-cols-2">
            {await Promise.all(
              ["private", "customer"].map(async (audience) => {
                const rules = await rulesFor(s.workspaceId, audience);
                const customer = audience === "customer";
                const keys = customer
                  ? publicActions
                  : (Object.keys(actions) as Action[]).filter(
                      (k) =>
                        platform ||
                        !["build_bot", "request_from_client"].includes(k),
                    );
                const proposed = keys.find(
                  (k) =>
                    k === suggestion.action &&
                    suggestion.audience === audience &&
                    (suggestion.rule === "ask" ||
                      suggestion.rule === "never" ||
                      (suggestion.rule === "auto" && automatic.includes(k))),
                );
                return (
                  <Card key={audience} id={audience}>
                    <CardHeader>
                      <CardTitle>
                        {customer
                          ? "Customer-facing bots"
                          : "Private assistant"}
                      </CardTitle>
                      <p className="text-sm text-muted-foreground">
                        {customer
                          ? "Applies to all customer channels. Owners and admins review requests here."
                          : "Automatic actions apply to owner dashboard text and approved assignments. Voice and embedded requests still require confirmation."}
                      </p>
                    </CardHeader>
                    <CardContent>
                      {proposed && (
                        <p className="mb-4 rounded-md bg-muted p-3 text-sm">
                          Proposed change for {actions[proposed]}. Review the
                          selected permissions below. Save to apply them.
                        </p>
                      )}
                      <form
                        key={JSON.stringify(suggestion)}
                        action={saveRules}
                        className="space-y-4 text-sm"
                      >
                        <input type="hidden" name="audience" value={audience} />
                        {keys.map((k) => (
                          <label
                            key={k}
                            className="flex items-center justify-between gap-2"
                          >
                            {actions[k]}
                            <select
                              name={k}
                              className="rounded-md border bg-background p-2"
                              defaultValue={
                                proposed === k
                                  ? suggestion.rule
                                  : (rules[k] ??
                                    (customer && k === "book_appointment"
                                      ? "auto"
                                      : "ask"))
                              }
                            >
                              <option value="ask">Ask first</option>
                              {automatic.includes(k) && (
                                <option value="auto">Automatic</option>
                              )}
                              <option value="never">Never</option>
                            </select>
                          </label>
                        ))}
                        <label className="block">
                          Automatic invoice limit per invoice (USD)
                          <input
                            className="mt-1 w-full rounded-md border p-2"
                            type="number"
                            min="0"
                            max="21474836.47"
                            step="0.01"
                            name="limit"
                            defaultValue={
                              proposed === "create_invoice" &&
                              suggestion.rule === "auto"
                                ? suggestion.limit
                                : (rules.invoiceLimit ?? 0) / 100
                            }
                          />
                        </label>
                        <p className="text-xs text-muted-foreground">
                          Enter a positive limit for automatic invoices. Larger
                          amounts need review. Automatic invoices send email.
                        </p>
                        {!customer && s.role === "Owner" && (
                          <label className="flex items-start gap-2">
                            <input
                              type="checkbox"
                              name="brief"
                              defaultChecked={rules.briefOwner === s.userId}
                            />
                            Daily in-app briefing after 06:00 UTC with bookings,
                            open invoices and approvals
                          </label>
                        )}
                        <Button type="submit">Save permissions</Button>
                      </form>
                    </CardContent>
                  </Card>
                );
              }),
            )}
          </div>
        )}
      </div>
    </>
  );
}
