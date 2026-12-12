import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowRight, Check, Circle, Rocket, Send } from "lucide-react";
import { Topbar } from "@/components/dashboard/topbar";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { isVoxAdmin } from "@/lib/admin";
import { requireSession } from "@/lib/auth/session-cookies";
import { listBotRequests } from "@/lib/repository";
import { launchChecklist } from "@/lib/launch";
import { goLiveAction, inviteOwnerAction } from "./actions";

export const dynamic = "force-dynamic";
export const metadata = { title: "Setup" };

/**
 * Everything between this client's bot and going live, in one place, for the
 * Auvryx admin working inside the client's workspace. Each step links to where
 * it's done, or does it here.
 */
export default async function SetupPage() {
  const session = await requireSession();
  if (!session.actingAsWorkspace || !isVoxAdmin(session.email)) redirect("/dashboard");
  const request = (await listBotRequests(session.workspaceId))[0];

  if (!request) {
    return (
      <>
        <Topbar title="Setup" showSearch={false} />
        <main className="p-4 sm:p-6">
          <Card><CardContent className="space-y-3 p-6">
            <p className="text-sm">This client hasn&apos;t requested a bot yet.</p>
            <Link href="/dashboard/request-bot"><Button>Fill in their bot request <ArrowRight className="size-4" /></Button></Link>
          </CardContent></Card>
        </main>
      </>
    );
  }

  const list = await launchChecklist(request);
  const admin = `/dashboard/admin/requests/${request.id}`;
  const where: Record<string, { href: string; label: string }> = {
    "Paid": { href: "/dashboard/admin/clients", label: "Change plan or payment" },
    "Bot built": request.agentId
      ? { href: `/dashboard/agents/${request.agentId}`, label: "Test and edit the bot" }
      : { href: `${admin}#build`, label: "Build the bot" },
    "Knowledge": { href: "/dashboard/knowledge", label: "Add knowledge" },
    "Phone number": { href: `${admin}#phone`, label: "Connect or buy a number" },
    "WhatsApp": { href: `${admin}#whatsapp`, label: "Set up WhatsApp" },
    "Website chat": { href: "/dashboard/settings#website", label: "Website domains and snippet" },
  };
  const done = list.steps.filter((s) => s.done).length;
  const live = list.steps.find((s) => s.step === "Live")?.done;
  const invited = list.steps.find((s) => s.step === "Owner invited")?.done;

  return (
    <>
      <Topbar title="Setup" showSearch={false} />
      <main className="space-y-4 p-4 sm:p-6">
        <Card>
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Taking {list.business} live</CardTitle>
              <Badge variant={live ? "success" : "muted"}>{done}/{list.steps.length} done</Badge>
            </div>
            <p className="text-sm text-muted-foreground">
              Work down the list. Charlie can do any of it too: open the drop and say &ldquo;what&apos;s left for {list.business}?&rdquo;
            </p>
          </CardHeader>
          <CardContent className="divide-y divide-border p-0">
            {list.steps.map((step) => {
              const go = where[step.step];
              return (
                <div key={step.step} className="flex flex-wrap items-center gap-3 px-6 py-3.5">
                  {step.done
                    ? <Check className="size-4 shrink-0 text-success" aria-label="Done" />
                    : <Circle className="size-4 shrink-0 text-muted-foreground" aria-label="To do" />}
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium">{step.step}</p>
                    <p className="text-xs text-muted-foreground">{step.detail}</p>
                  </div>
                  {go && <Link href={go.href}><Button size="sm" variant={step.done ? "ghost" : "secondary"}>{go.label}<ArrowRight className="size-3.5" /></Button></Link>}
                </div>
              );
            })}
          </CardContent>
        </Card>

        <div className="grid gap-4 md:grid-cols-2">
          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Rocket className="size-4" />Go live</CardTitle>
              <p className="text-sm text-muted-foreground">Switches the bot on for {list.business}&apos;s customers. Anything not connected yet can be connected after.</p>
            </CardHeader>
            <CardContent>
              {live ? <p className="text-sm">The bot is live.</p> : (
                <form action={goLiveAction} className="space-y-3">
                  <input type="hidden" name="requestId" value={request.id} />
                  <label className="flex items-center gap-2 text-sm">
                    <input type="checkbox" name="invite" defaultChecked={!invited} className="size-4" />
                    Email the owner ({request.contactEmail || "no email on file"}) their invitation
                  </label>
                  <Button className="w-full" disabled={!request.agentId}>Go live</Button>
                </form>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="flex items-center gap-2"><Send className="size-4" />Owner&apos;s invitation</CardTitle>
              <p className="text-sm text-muted-foreground">{list.steps.find((s) => s.step === "Owner invited")?.detail}</p>
            </CardHeader>
            <CardContent>
              <form action={inviteOwnerAction} className="flex flex-wrap gap-2">
                <input type="hidden" name="requestId" value={request.id} />
                <Input name="email" type="email" defaultValue={request.contactEmail} className="min-w-0 flex-1" aria-label="Owner email" required />
                <Button variant="secondary">{invited ? "Send a fresh one" : "Send invitation"}</Button>
              </form>
            </CardContent>
          </Card>
        </div>
      </main>
    </>
  );
}
