import { getBookkeepingSummary, listBusinessAnalyses } from "./business-operations";
import { getAnalytics } from "./analytics";
import { formatMinorMoney } from "./currency";
import { requestStrategistReply, type StrategistAnswer, type BotMessage } from "./python-bot";
import { getCompanyProfile, getWorkspaceName, listAgents } from "./repository";

export const MAX_STRATEGIST_TURNS = 30;
export const MAX_STRATEGIST_MESSAGE = 4_000;

/**
 * Everything the strategist is allowed to know about a workspace, assembled
 * from data the platform already holds. Deliberately aggregate-only: no
 * customer names, contact details, or individual ledger rows leave the
 * platform, matching the existing business-research boundary.
 */
async function buildContext(workspaceId: string) {
  const [profile, workspaceName, financials, analytics, agents, analyses] = await Promise.all([
    getCompanyProfile(workspaceId),
    getWorkspaceName(workspaceId),
    getBookkeepingSummary(workspaceId).catch(() => undefined),
    getAnalytics(workspaceId).catch(() => undefined),
    listAgents(workspaceId).catch(() => []),
    listBusinessAnalyses(workspaceId).catch(() => []),
  ]);

  const businessContext = [
    profile ? `Business: ${profile.businessName}` : `Business: ${workspaceName}`,
    profile && `Industry: ${profile.industry}`,
    profile && `Description: ${profile.description}`,
    profile && `Services: ${profile.services}`,
    profile && `Opening hours: ${profile.businessHours}`,
    profile && `Languages served: ${profile.languages}`,
    profile && `Timezone: ${profile.timezone ?? "not specified"}`,
    !profile && "No detailed company profile has been supplied yet.",
    agents.length
      ? `Active AI agents: ${agents.filter((agent) => agent.status === "active").map((agent) => `${agent.name} (${agent.type})`).join(", ") || "none"}`
      : "No AI agents configured yet.",
    analyses.length
      ? `Previous analyses on file: ${analyses.slice(0, 5).map((analysis) => analysis.title).join("; ")}`
      : "No previous strategy analyses on file.",
  ].filter(Boolean).join("\n");

  const financialSummary = financials
    ? [
        `Currency: ${financials.currency}`,
        `Cash balance: ${formatMinorMoney(financials.cashCents, financials.currency)}`,
        `Revenue recorded: ${formatMinorMoney(financials.revenueCents, financials.currency)}`,
        `Expenses recorded: ${formatMinorMoney(financials.expenseCents, financials.currency)}`,
        `Net profit: ${formatMinorMoney(financials.profitCents, financials.currency)}`,
      ].join("\n")
    : "No bookkeeping records yet.";

  const operationsSummary = analytics
    ? [
        "Customer activity, last 14 days:",
        `Conversations answered: ${analytics.kpis.callsAnswered}`,
        `Appointments booked: ${analytics.kpis.appointmentsBooked}`,
        `Conversion rate: ${analytics.kpis.conversionRate}%`,
        `Average handling time: ${Math.round(analytics.kpis.avgDurationSec)}s`,
        `Customer satisfaction: ${analytics.kpis.csat}`,
        analytics.live ? "" : "Note: these are demo figures, not live data.",
      ].filter(Boolean).join("\n")
    : "No conversation analytics available yet.";

  return { businessContext, financialSummary, operationsSummary };
}

/**
 * Answer one turn of a private strategy conversation for a workspace owner.
 * Web search is opt-in per turn because it costs money on every call.
 */
export async function askStrategist(input: {
  workspaceId: string;
  messages: BotMessage[];
  allowWebSearch?: boolean;
}): Promise<StrategistAnswer> {
  const messages = input.messages
    .filter((message) => message.content.trim().length > 0)
    .slice(-MAX_STRATEGIST_TURNS);
  if (!messages.length) throw new Error("Ask the strategist a question first.");
  if (messages.some((message) => message.content.length > MAX_STRATEGIST_MESSAGE)) {
    throw new Error(`Keep each message under ${MAX_STRATEGIST_MESSAGE} characters.`);
  }

  const context = await buildContext(input.workspaceId);
  return requestStrategistReply({
    messages,
    businessContext: context.businessContext,
    financialSummary: context.financialSummary,
    operationsSummary: context.operationsSummary,
    allowWebSearch: input.allowWebSearch,
  });
}
