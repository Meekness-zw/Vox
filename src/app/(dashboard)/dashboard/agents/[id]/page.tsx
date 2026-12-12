import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { Topbar } from "@/components/dashboard/topbar";
import { AgentBuilder } from "@/components/dashboard/agent-builder";
import { getAgentById, listAdminBots } from "@/lib/repository";
import { getSession } from "@/lib/auth/session-cookies";
import type { Agent } from "@/lib/types";
import { isVoxAdmin } from "@/lib/admin";
import { getOrientation } from "@/lib/assistant/orientation";

function blankAgent(): Agent { return {
  id: `ag_${crypto.randomUUID()}`,
  name: "",
  type: "chat",
  status: "draft",
  language: "English (US)",
  voice: "Micheal — calm, professional",
  personality: "Warm, personable, helpful, and naturally expressive",
  greeting: "Hi! 👋 How can I help you today?",
  systemPrompt:
    "You are a helpful AI agent for a business. Answer questions using the knowledge base, capture leads, and help book appointments.",
  businessHours: "Mon–Fri 9am–5pm",
  escalation: "Hand off to a human when the customer asks for a person.",
  createdAt: new Date().toISOString(),
}; }

export default async function AgentBuilderPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ workspace?: string }>;
}) {
  const { id } = await params;
  const isNew = id === "new";
  const session = await getSession();
  const requestedWorkspace = (await searchParams).workspace;
  const admin = session ? isVoxAdmin(session.email) : false;
  const adminBot = session && admin && !requestedWorkspace && !isNew
    ? (await listAdminBots()).find((bot) => bot.id === id)
    : undefined;
  const workspaceId = session && admin
    ? requestedWorkspace || adminBot?.workspaceId || session.workspaceId
    : session?.workspaceId;
  const agent = isNew ? blankAgent() : await getAgentById(id, workspaceId);

  if (!agent) notFound();
  // Orientation runs in the person's own workspace, by its owner or an admin.
  const canOrient = !isNew && session && workspaceId === session.workspaceId
    && (["Owner", "Admin"].includes(session.role ?? "") || admin);
  const orientation = canOrient ? await getOrientation(agent.id, session.workspaceId) : null;

  return (
    <>
      <Topbar title={isNew ? "New agent" : agent.name} />
      <div className="space-y-6 p-4 sm:p-6">
        <Link
          href="/dashboard/agents"
          className="inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" /> Back to agents
        </Link>
        {orientation && (
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-white/60 p-4">
            <div>
              <p className="text-sm font-semibold text-ink">
                {orientation.status === "done" ? "Orientation complete" : orientation.status === "in_progress" ? "Orientation in progress" : "Orientation"}
              </p>
              <p className="text-sm text-muted-foreground">
                {orientation.status === "done"
                  ? `${agent.name} learned ${orientation.facts.length} things about the business. Run it again when things change.`
                  : `A short spoken meeting where ${agent.name || "the bot"} learns how the business works and asks for anything it needs.`}
              </p>
            </div>
            <Link href={`/dashboard/agents/${agent.id}/orientation`} className="liquid-glass-lime inline-flex h-10 items-center rounded-full px-5 text-sm font-semibold">
              {orientation.status === "done" ? "Redo orientation" : orientation.status === "in_progress" ? "Continue orientation" : "Start orientation"}
            </Link>
          </div>
        )}
        <AgentBuilder agent={agent} isNew={isNew} workspaceId={workspaceId} />
      </div>
    </>
  );
}
