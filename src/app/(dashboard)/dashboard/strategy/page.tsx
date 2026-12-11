import { redirect } from "next/navigation";
import { Topbar } from "@/components/dashboard/topbar";
import { StrategistChat } from "@/components/dashboard/strategist-chat";
import { GrowthStudio } from "@/components/dashboard/growth-studio";
import { requireSession } from "@/lib/auth/session-cookies";
import { getAutomationSettings, listSocialConnections, listSocialPosts } from "@/lib/social-automation";
import { listAgents } from "@/lib/repository";
import { workspaceHasBusinessAi } from "@/lib/entitlements";
import { BusinessAiLocked } from "@/components/dashboard/business-ai-locked";

export const dynamic = "force-dynamic";

export default async function StrategyPage() {
  const session = await requireSession();
  if (!["Owner", "Admin", "Bookkeeper"].includes(session.role ?? "")) redirect("/dashboard");
  if (!(await workspaceHasBusinessAi(session.workspaceId, session.email))) {
    return <BusinessAiLocked title="Growth Studio" what="Growth Studio plans your marketing and publishes to your social media." />;
  }
  const [connections, posts, settings, agents] = await Promise.all([
    listSocialConnections(session.workspaceId), listSocialPosts(session.workspaceId),
    getAutomationSettings(session.workspaceId), listAgents(session.workspaceId),
  ]);
  const hasActiveAgent = agents.some((agent) => agent.status === "active");
  const canManage = ["Owner", "Admin"].includes(session.role ?? "");
  return <><Topbar title="Growth Studio" /><main className="space-y-6 p-4 sm:p-6">
    <header><h1 className="text-2xl font-semibold">Strategy that turns into action</h1><p className="mt-1 max-w-3xl text-sm text-muted-foreground">Discuss the business with Auvryx, research opportunities, prepare campaigns, approve a calendar, and track what was actually published.</p></header>
    <StrategistChat heading="Your business strategist" />
    <GrowthStudio connections={connections} posts={posts} settings={settings} canManage={canManage} hasActiveAgent={hasActiveAgent}
      metaConfigured={Boolean(process.env.META_APP_ID && process.env.META_APP_SECRET && process.env.NEXT_PUBLIC_APP_URL)} />
  </main></>;
}
