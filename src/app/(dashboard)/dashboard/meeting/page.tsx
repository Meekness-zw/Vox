import { redirect } from "next/navigation";
import { Topbar } from "@/components/dashboard/topbar";
import { BusinessAiLocked } from "@/components/dashboard/business-ai-locked";
import { MeetingRoom, type MeetingReport } from "@/components/dashboard/meeting-room";
import { requireSession } from "@/lib/auth/session-cookies";
import { workspaceHasBusinessAi } from "@/lib/entitlements";
import { getAnalytics } from "@/lib/analytics";
import { getBookkeepingSummary } from "@/lib/business-operations";
import { formatMinorMoney } from "@/lib/currency";
import { getWorkspaceName } from "@/lib/repository";
import { isVoxAdmin } from "@/lib/admin";
import { getAssistantName } from "@/lib/assistant/name";
import { formatNumber } from "@/lib/utils";

export const dynamic = "force-dynamic";
export const metadata = { title: "Meeting room" };

const delta = (value?: number) =>
  value === undefined ? undefined : `${value >= 0 ? "+" : ""}${value}% vs previous 14 days`;

export default async function MeetingPage() {
  const session = await requireSession();
  // Same people who can use the strategist: it is the meeting's brain.
  if (!["Owner", "Admin", "Bookkeeper"].includes(session.role ?? "")) redirect("/dashboard");
  if (!(await workspaceHasBusinessAi(session.workspaceId, session.email))) {
    return (
      <BusinessAiLocked
        title="Meeting room"
        what="In the meeting room you talk through your reports with your AI, out loud, like a meeting with a colleague."
      />
    );
  }

  const [analytics, books, businessName, assistantName] = await Promise.all([
    getAnalytics(session.workspaceId),
    getBookkeepingSummary(session.workspaceId).catch(() => undefined),
    getWorkspaceName(session.workspaceId),
    getAssistantName(session.workspaceId, isVoxAdmin(session.email) && !session.actingAsWorkspace ? "admin" : "client"),
  ]);
  const { kpis } = analytics;
  const money = (cents: number) => (books ? formatMinorMoney(cents, books.currency) : "");

  // The report on the left of the meeting. Each topic is also something the
  // owner can tap to steer the meeting there.
  const report: MeetingReport = {
    businessName,
    assistantName,
    demo: !analytics.live,
    topics: [
      {
        id: "activity",
        title: "Customer activity",
        ask: "Let's go through customer activity. How are calls and chats going?",
        figures: [
          { label: "Calls answered", value: formatNumber(kpis.callsAnswered), note: delta(kpis.callsAnsweredDelta) },
          { label: "Chats", value: formatNumber(kpis.chatEngagement), note: delta(kpis.chatEngagementDelta) },
          { label: "Estimated sentiment", value: `${kpis.csat}`, note: delta(kpis.csatDelta) },
        ],
      },
      {
        id: "bookings",
        title: "Bookings",
        ask: "Talk me through bookings and conversion. What is working and what is not?",
        figures: [
          { label: "Appointments", value: formatNumber(kpis.appointmentsBooked), note: delta(kpis.appointmentsDelta) },
          { label: "Booking conversion", value: `${kpis.conversionRate}%`, note: delta(kpis.conversionDelta) },
        ],
      },
      {
        id: "money",
        title: "Money",
        ask: "How are the finances looking? Walk me through cash, revenue and expenses.",
        figures: books && books.entryCount > 0
          ? [
              { label: "Cash", value: money(books.cashCents) },
              { label: "Revenue", value: money(books.revenueCents) },
              { label: "Expenses", value: money(books.expenseCents) },
              { label: "Net profit", value: money(books.profitCents) },
            ]
          : [{ label: "Books", value: "No entries yet", note: "Record income and expenses in Business Copilot" }],
      },
      {
        id: "next",
        title: "What to do next",
        ask: "What are the three most important things I should do this week to grow the business?",
        figures: [],
      },
    ],
  };

  return (
    <>
      <Topbar title="Meeting room" showSearch={false} />
      <main className="p-4 sm:p-6">
        <MeetingRoom report={report} />
      </main>
    </>
  );
}
