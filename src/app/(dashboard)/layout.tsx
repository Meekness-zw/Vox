import { redirect } from "next/navigation";
import { Sidebar } from "@/components/dashboard/sidebar";
import { getSession } from "@/lib/auth/session-cookies";
import { isVoxAdmin } from "@/lib/admin";
import { GlassBackdrop } from "@/components/glass-backdrop";
import { workspaceHasBusinessAi } from "@/lib/entitlements";
import { assistantModeFor } from "@/lib/assistant/access";
import { AssistantOrb } from "@/components/dashboard/assistant-orb";
import { getAssistantName } from "@/lib/assistant/name";

export default async function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const session = await getSession();
  if (!session) redirect("/login");
  // The orb: the admin's operations AI, or a paying Growth+ client's Business AI.
  const assistantMode = await assistantModeFor(session).catch(() => null);

  return (
    <div className="app-glass relative isolate flex min-h-screen bg-canvas">
      <GlassBackdrop />
      <Sidebar user={{ name: session.name, email: session.email }} role={session.role} admin={isVoxAdmin(session.email)} businessAi={await workspaceHasBusinessAi(session.workspaceId, session.email)} />
      <div className="flex min-w-0 flex-1 flex-col pb-20 lg:pb-3">{children}</div>
      {assistantMode && (
        <AssistantOrb
          mode={assistantMode}
          firstName={session.name?.split(" ")[0] ?? ""}
          assistantName={await getAssistantName(session.workspaceId, assistantMode).catch(() => undefined)}
        />
      )}
    </div>
  );
}
