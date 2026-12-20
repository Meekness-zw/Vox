import { pilotAvailable } from "@/lib/follow-ups/store";
import { redirect } from "next/navigation";
import { Sidebar } from "@/components/dashboard/sidebar";
import { getSession } from "@/lib/auth/session-cookies";
import { isVoxAdmin } from "@/lib/admin";
import "./workspace.css";
import { workspaceHasBusinessAi } from "@/lib/entitlements";
import { assistantModeFor } from "@/lib/assistant/access";
import { AssistantOrb } from "@/components/dashboard/assistant-orb";
import { getAssistantName } from "@/lib/assistant/name";
import { getWorkspaceName, listAgents } from "@/lib/repository";
import { getOrientation } from "@/lib/assistant/orientation";
import { endClientSupportSession } from "./dashboard/admin/clients/support-actions";

export const metadata = { robots: { index: false, follow: false } };

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  // The orb: the admin's operations AI, or the selected client's Business AI during support access.
  const assistantMode = await assistantModeFor(session).catch(() => null);
  const clientAgents = (assistantMode === "client" || session.actingAsWorkspace)
    ? await listAgents(session.workspaceId).catch(() => [])
    : [];
  const orientationAgent = clientAgents.find((agent) => agent.status === "active") ?? clientAgents[0];
  const orientationState = orientationAgent
    ? await getOrientation(orientationAgent.id, session.workspaceId)
    : null;
  const orientationOffer = orientationAgent && orientationState && orientationState.status !== "done"
    ? { href: `/dashboard/agents/${orientationAgent.id}/orientation`, botName: orientationAgent.name }
    : undefined;

  return (
    <div className="av-workspace av-identity relative isolate flex min-h-screen">
      <Sidebar quoteReview={pilotAvailable(session)} user={{ name: session.name, email: session.email }} role={session.role} admin={isVoxAdmin(session.email)} supporting={Boolean(session.actingAsWorkspace)} businessAi={await workspaceHasBusinessAi(session.workspaceId, session.actingAsWorkspace ? undefined : session.email)} />
      <div className="workspace-main flex min-w-0 flex-1 flex-col pb-20 lg:pb-3">
        {session.actingAsWorkspace && (
          <div role="status" className="mx-3 mt-3 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-300/70 bg-amber-50/95 px-4 py-3 text-amber-950 shadow-sm sm:mx-4 lg:ml-0">
            <div>
              <p className="text-sm font-semibold">Admin support access · {await getWorkspaceName(session.workspaceId)}</p>
              <p className="mt-0.5 text-xs text-amber-900/80">You are using your Auvryx administrator account in this client workspace. Changes are recorded in its audit log.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
            <a href="/dashboard/setup" className="rounded-full bg-amber-900 px-4 py-2 text-xs font-semibold text-white transition hover:bg-amber-950">Setup checklist</a>
            <form action={endClientSupportSession}>
              <button type="submit" className="rounded-full border border-amber-900/20 bg-white px-4 py-2 text-xs font-semibold transition hover:bg-amber-100">Return to Auvryx admin</button>
            </form>
            </div>
          </div>
        )}
        {children}
      </div>
      {assistantMode && (
        <AssistantOrb
          mode={assistantMode}
          firstName={session.name?.split(" ")[0] ?? ""}
          assistantName={await getAssistantName(session.workspaceId, assistantMode).catch(() => undefined)}
          orientationOffer={orientationOffer}
        />
      )}
    </div>
  );
}
