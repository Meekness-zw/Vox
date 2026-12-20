import { notFound } from "next/navigation";
import { Topbar } from "@/components/dashboard/topbar";
import { ReviewQueue } from "@/components/dashboard/review-queue";
import { requireSession } from "@/lib/auth/session-cookies";
import { sql } from "@/lib/db";
import { workspaceHasBusinessAi } from "@/lib/entitlements";
import { pilotAvailable, readBoard } from "@/lib/follow-ups/store";

export const dynamic = "force-dynamic";

export default async function FollowUpsPage({ searchParams }: { searchParams: Promise<{ quote?: string }> }) {
  const session = await requireSession();
  if (!pilotAvailable(session) || !(await workspaceHasBusinessAi(session.workspaceId))) notFound();
  const board = await readBoard(sql, session);
  const { quote } = await searchParams;
  return (
    <>
      <Topbar title="Quote follow-ups" showSearch={false} />
      <ReviewQueue initial={board} selected={quote} owner={session.role === "Owner"} />
    </>
  );
}
