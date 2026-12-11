import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Topbar } from "@/components/dashboard/topbar";
import { getSession } from "@/lib/auth/session-cookies";
import { getAgentById, getCompanyProfile, getWorkspaceName } from "@/lib/repository";
import { isVoxAdmin } from "@/lib/admin";
import { getOrientation } from "@/lib/assistant/orientation";
import { OrientationStageView } from "./orientation-stage";

export default async function OrientationPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect("/login");
  const agent = await getAgentById(id, session.workspaceId);
  if (!agent) notFound();
  const allowed = ["Owner", "Admin"].includes(session.role ?? "") || isVoxAdmin(session.email);
  const [orientation, profile, workspaceName] = await Promise.all([
    getOrientation(agent.id, session.workspaceId),
    getCompanyProfile(session.workspaceId).catch(() => undefined),
    getWorkspaceName(session.workspaceId).catch(() => ""),
  ]);
  const business = profile?.businessName || workspaceName || "your business";

  return (
    <>
      <Topbar title={`${agent.name || "Your bot"} · Orientation`} />
      <div className="space-y-6 p-4 sm:p-6">
        <Link href={`/dashboard/agents/${agent.id}`} className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground">
          <ArrowLeft className="size-4" /> Back to {agent.name || "the bot"}
        </Link>
        {allowed ? (
          <OrientationStageView
            agentId={agent.id}
            botName={agent.name || "your assistant"}
            business={business}
            firstName={session.name?.split(" ")[0] ?? ""}
            orientation={orientation}
          />
        ) : (
          <p className="rounded-2xl border bg-white/60 p-6 text-sm text-muted-foreground">
            Only the business&apos;s owner or an admin can run this bot&apos;s orientation.
          </p>
        )}
      </div>
    </>
  );
}
