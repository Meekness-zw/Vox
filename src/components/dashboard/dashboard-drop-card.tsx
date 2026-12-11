"use client";

import { useActionState, useState, useTransition } from "react";
import { Copy, Droplet, KeyRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  createDashboardDropSecret,
  removeDashboardDropSecret,
  resetDashboardDropKey,
  saveDashboardDrop,
  type DropActionState,
} from "@/app/(dashboard)/dashboard/settings/dashboard-drop-actions";
import type { DashboardEmbed } from "@/lib/assistant/embed";

const PASS_EXAMPLE = `// On your server, for the signed-in admin (Node.js):
const crypto = require("crypto");
const body = Buffer.from(JSON.stringify({
  email: user.email,                              // their Auvryx sign-in email
  exp: Math.floor(Date.now() / 1000) + 3600,      // valid for an hour
})).toString("base64url");
const pass = body + "." + crypto
  .createHmac("sha256", process.env.AUVRYX_DROP_SECRET)
  .update(body).digest("base64url");
// Then add data-pass="<pass>" to the script tag.`;

/**
 * The client's switch for the AI drop on their own admin dashboard: off by
 * default, only on websites they list, and removable at any time.
 */
export function DashboardDropCard({
  embed,
  eligible,
  canManage,
  appUrl,
}: {
  embed: DashboardEmbed | null;
  eligible: boolean;
  canManage: boolean;
  appUrl: string;
}) {
  const [state, save, saving] = useActionState<DropActionState, FormData>(saveDashboardDrop, {});
  const [extra, setExtra] = useState<DropActionState>({});
  const [busy, start] = useTransition();
  const [copied, setCopied] = useState("");
  const run = (action: () => Promise<DropActionState>) => start(async () => setExtra(await action()));
  const snippet = embed ? `<script src="${appUrl}/api/embed/script?key=${embed.key}" async></script>` : "";
  const copy = (label: string, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(label);
    setTimeout(() => setCopied(""), 1500);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2"><Droplet className="size-4 text-primary" />Your AI on your own dashboard</CardTitle>
        <p className="text-sm text-muted-foreground">
          Put the AI drop on your own website&apos;s admin dashboard, so you can talk to it there without opening Auvryx.
          It only appears on the websites you list.
        </p>
      </CardHeader>
      <CardContent className="space-y-5">
        {!eligible ? (
          <p className="text-sm text-muted-foreground">Included from the Growth plan once your bot is live.</p>
        ) : !canManage ? (
          <p className="text-sm text-muted-foreground">An owner or admin can switch this on.</p>
        ) : (
          <>
            <form action={save} className="space-y-3">
              <label className="flex items-center gap-2 text-sm font-medium">
                <input type="checkbox" name="enabled" defaultChecked={embed?.enabled ?? false} className="size-4" />
                Show the AI on my dashboard
              </label>
              <div>
                <label htmlFor="drop-domains" className="text-sm font-medium">Websites it may appear on</label>
                <textarea
                  id="drop-domains"
                  name="domains"
                  defaultValue={embed?.domains.join("\n") ?? ""}
                  placeholder={"admin.yourshop.com\nyourshop.com"}
                  className="mt-1 h-20 w-full rounded-lg border bg-background p-3 font-mono text-xs"
                />
                <p className="mt-1 text-xs text-muted-foreground">One per line. Subdomains of a listed address are included.</p>
              </div>
              <div className="flex items-center gap-3">
                <Button size="sm" disabled={saving}>{saving ? "Saving…" : "Save"}</Button>
                {state.saved && <span className="text-xs text-muted-foreground">Saved.</span>}
                {state.error && <span className="text-xs text-destructive">{state.error}</span>}
              </div>
            </form>

            {embed?.enabled && (
              <div className="space-y-2">
                <p className="text-sm font-medium">Install</p>
                <p className="text-xs text-muted-foreground">
                  Paste this into your dashboard&apos;s pages, just before <code>&lt;/body&gt;</code>. The first time on each browser,
                  tapping the drop asks you to sign in to Auvryx.
                </p>
                <div className="flex gap-2">
                  <textarea readOnly value={snippet} className="h-16 w-full rounded-lg border bg-muted p-3 font-mono text-xs" />
                  <Button type="button" size="sm" variant="outline" onClick={() => copy("snippet", snippet)}>
                    <Copy className="size-3.5" />{copied === "snippet" ? "Copied" : "Copy"}
                  </Button>
                </div>
                <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run(resetDashboardDropKey)}>
                  Reset install key
                </Button>
                <span className="ml-2 text-xs text-muted-foreground">Stops the old code and signs everyone out.</span>
              </div>
            )}

            {embed?.enabled && (
              <div className="space-y-2 border-t pt-4">
                <p className="flex items-center gap-2 text-sm font-medium"><KeyRound className="size-4" />Seamless sign-in (optional, for your developer)</p>
                <p className="text-xs text-muted-foreground">
                  Your dashboard&apos;s server can vouch for who is signed in, so the drop never asks them to sign in. Their
                  email must match an Auvryx account in your business.
                </p>
                {extra.secret ? (
                  <div className="space-y-2 rounded-lg border border-primary/30 bg-primary/5 p-3">
                    <p className="text-xs font-medium">Your secret. Copy it now; it won&apos;t be shown again. Keep it on your server only.</p>
                    <div className="flex gap-2">
                      <code className="flex-1 break-all rounded bg-muted p-2 text-xs">{extra.secret}</code>
                      <Button type="button" size="sm" variant="outline" onClick={() => copy("secret", extra.secret!)}>
                        {copied === "secret" ? "Copied" : "Copy"}
                      </Button>
                    </div>
                    <pre className="overflow-x-auto rounded bg-muted p-2 text-[11px] leading-4">{PASS_EXAMPLE}</pre>
                  </div>
                ) : (
                  <div className="flex flex-wrap items-center gap-2">
                    <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run(createDashboardDropSecret)}>
                      {embed.hasIdentitySecret ? "Replace secret" : "Create secret"}
                    </Button>
                    {embed.hasIdentitySecret && (
                      <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => run(removeDashboardDropSecret)}>
                        Turn off seamless sign-in
                      </Button>
                    )}
                    {embed.hasIdentitySecret && <span className="text-xs text-muted-foreground">On.</span>}
                  </div>
                )}
                {extra.error && <p className="text-xs text-destructive">{extra.error}</p>}
              </div>
            )}
          </>
        )}
      </CardContent>
    </Card>
  );
}
