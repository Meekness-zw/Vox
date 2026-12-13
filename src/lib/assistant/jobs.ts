import { after } from "next/server";
import { sql, isDbEnabled } from "@/lib/db";
import type { AssistantContext } from "./types";

/**
 * Work the AI does in the background ("build their bot and tell me when it's
 * done"). The job runs after the reply is sent; its outcome is kept so the
 * drop can tell the person when it finishes, even if they've closed it.
 */

export type AssistantJob = {
  id: string;
  kind: string;
  title: string;
  status: "running" | "done" | "failed";
  result: string;
  href: string | null;
  createdAt: string;
  finishedAt: string | null;
};

type Row = {
  id: string; kind: string; title: string; status: AssistantJob["status"]; result: string;
  href: string | null; created_at: Date; finished_at: Date | null;
};
const toJob = (r: Row): AssistantJob => ({
  id: r.id, kind: r.kind, title: r.title, status: r.status, result: r.result, href: r.href,
  createdAt: r.created_at.toISOString(), finishedAt: r.finished_at ? r.finished_at.toISOString() : null,
});

/** What a job reports when it finishes: a sentence to say, and where to look. */
export type JobOutcome = { result: string; href?: string };

export async function startJob(
  ctx: AssistantContext,
  kind: string,
  title: string,
  work: () => Promise<JobOutcome>,
): Promise<string> {
  if (!isDbEnabled || !sql) throw new Error("Background work needs the database.");
  const id = `job_${crypto.randomUUID()}`;
  await sql`
    insert into assistant_jobs (id, workspace_id, user_id, kind, title)
    values (${id}, ${ctx.workspaceId}, ${ctx.userId}, ${kind}, ${title.slice(0, 200)})`;
  after(async () => {
    try {
      const outcome = await work();
      await sql!`
        update assistant_jobs set status = 'done', result = ${outcome.result.slice(0, 1000)},
          href = ${outcome.href ?? null}, finished_at = now() where id = ${id}`;
    } catch (error) {
      const message = error instanceof Error ? error.message : "It failed.";
      console.error("Assistant job failed", kind, error);
      await sql!`
        update assistant_jobs set status = 'failed', result = ${message.slice(0, 1000)}, finished_at = now()
        where id = ${id}`.catch(() => undefined);
    }
  });
  return id;
}

/** Jobs still running, and finished ones the person hasn't been told about. */
type JobOwner = Pick<AssistantContext, "userId" | "workspaceId">;
export async function jobsFor(owner: JobOwner): Promise<{ running: AssistantJob[]; finished: AssistantJob[] }> {
  if (!isDbEnabled || !sql) return { running: [], finished: [] };
  try {
    const rows = await sql<Row[]>`
      select * from assistant_jobs
      where user_id = ${owner.userId} and workspace_id = ${owner.workspaceId}
        and (status = 'running' and created_at > now() - interval '1 hour'
          or status <> 'running' and announced_at is null and finished_at > now() - interval '3 days')
      order by created_at desc limit 20`;
    const jobs = rows.map(toJob);
    return { running: jobs.filter((j) => j.status === "running"), finished: jobs.filter((j) => j.status !== "running") };
  } catch {
    return { running: [], finished: [] }; // table not created yet
  }
}

export async function markAnnounced(owner: JobOwner, ids: string[]) {
  if (!isDbEnabled || !sql || !ids.length) return;
  await sql`update assistant_jobs set announced_at = now() where user_id = ${owner.userId} and workspace_id = ${owner.workspaceId} and id = any(${ids})`;
}

/** For the AI's own picture of what it has on the go. */
export async function recentJobs(owner: JobOwner, limit = 8): Promise<AssistantJob[]> {
  if (!isDbEnabled || !sql) return [];
  try {
    const rows = await sql<Row[]>`
      select * from assistant_jobs where user_id = ${owner.userId} and workspace_id = ${owner.workspaceId}
      order by created_at desc limit ${limit}`;
    return rows.map(toJob);
  } catch {
    return [];
  }
}
