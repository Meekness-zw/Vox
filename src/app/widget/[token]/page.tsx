import { notFound } from "next/navigation";
import { getAgentById, getWidgetByToken } from "@/lib/repository";
import { WidgetClient } from "./widget-client";
import { verifyWidgetEmbed } from "@/lib/widget-auth";

export const dynamic = "force-dynamic";

export default async function WidgetPage({ params, searchParams }: { params: Promise<{ token: string }>; searchParams: Promise<{ proof?: string }> }) {
  const { token } = await params;
  const config = await getWidgetByToken(token);
  if (!config) notFound();
  const allowed = Array.isArray(config.allowed_domains)
    ? config.allowed_domains.map(String)
    : [];
  const proof = (await searchParams).proof ?? "";
  if (allowed.length && !verifyWidgetEmbed(proof, token, allowed)) notFound();
  const agent = await getAgentById(String(config.agent_id), String(config.workspace_id));
  return <WidgetClient token={token} title={String(config.title)}
    welcome={String(config.welcome_message)} color={String(config.primary_color)} embedProof={proof}
    botName={agent?.name || String(config.title)} botAvatarUrl={agent?.avatarUrl} />;
}
