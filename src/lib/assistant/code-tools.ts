import { sql } from "@/lib/db";
import { scrub } from "@/lib/scrub";
import { addAuditEvent } from "@/lib/repository";
import { codeConnected, fixBranch, fixState, github, GitHubError, listFiles, readFile, searchCode, WORKFLOW } from "@/lib/github";
import { text } from "./tools";
import type { AssistantContext, AssistantTool } from "./types";

/**
 * Finding and fixing mistakes in the app's own code. A fix is written and
 * checked away from the live site, on its own branch; nothing goes live until
 * the owner says so, and the last one can be undone.
 */

const KIND = "code_fix";

const readCode: AssistantTool = {
  name: "read_code",
  kind: "read",
  description:
    "Read the app's own code. Give `find` to search it, `path` to read a file (with startLine for a later part), or neither to list the files. " +
    "Website: src/ (Next.js, TypeScript). Calls and AI replies: bot-service/ (Python). Find the cause here before using fix_code.",
  parameters: {
    type: "object",
    properties: { path: { type: "string" }, startLine: { type: "number" }, find: { type: "string" }, folder: { type: "string", description: "Only list files under this folder" } },
  },
  async run(_ctx, args) {
    const path = text(args, "path", { max: 300 });
    if (path) {
      const lines = (await readFile(path)).split("\n");
      const start = Math.max(1, Math.round(Number(args.startLine) || 1));
      let shown = "", line = start;
      for (; line <= lines.length && shown.length < 7000; line++) shown += `${line}: ${lines[line - 1].slice(0, 400)}\n`;
      return { data: { path, lines: lines.length, code: scrub(shown), ...(line <= lines.length ? { continueFrom: line } : {}) } };
    }
    const find = text(args, "find", { max: 150 });
    if (find) return { data: { find, files: await searchCode(find) } };
    const folder = text(args, "folder", { max: 200 })?.replace(/^\/|\/$/g, "");
    const files = (await listFiles()).filter((f) => !folder || f.startsWith(`${folder}/`));
    return { data: { files: files.slice(0, 220), total: files.length } };
  },
};

const fixCode: AssistantTool = {
  name: "fix_code",
  kind: "write",
  description:
    "Have a fix or change to the app's code written. A coding agent works on a separate copy, then the type check and all tests run. " +
    "It takes several minutes; you'll be told when it's ready, and it is not live until publish_fix. Describe the problem, the evidence (error, file, line), and what right looks like.",
  parameters: {
    type: "object",
    properties: {
      title: { type: "string", description: "A few plain words, e.g. Fix invoices failing without an email" },
      task: { type: "string", description: "Full instructions for the coding agent. No client's personal details." },
    },
    required: ["title", "task"],
  },
  async describe(_ctx, args) {
    if (!codeConnected()) throw new Error("The code isn't connected yet. It needs GITHUB_CODE_TOKEN in Vercel and ANTHROPIC_API_KEY in the repository's GitHub Actions secrets.");
    text(args, "task", { required: true, max: 12_000 });
    return `Write this code change on a separate copy and test it: ${text(args, "title", { required: true, max: 120 })!.replace(/[.\s]+$/, "")}. Nothing goes live until you approve it.`;
  },
  async run(ctx, args) {
    const title = text(args, "title", { required: true, max: 120 })!;
    const task = scrub(text(args, "task", { required: true, max: 12_000 })!);
    if (!sql) throw new Error("The database is not connected.");
    const id = `job_${crypto.randomUUID()}`;
    await sql`insert into assistant_jobs (id, workspace_id, user_id, kind, title) values (${id}, ${ctx.workspaceId}, ${ctx.userId}, ${KIND}, ${title})`;
    try {
      await github(`/actions/workflows/${WORKFLOW}/dispatches`, { method: "POST", body: { ref: "main", inputs: { job_id: id, title, task } } });
    } catch (error) {
      const reason = error instanceof Error ? error.message : "GitHub didn't accept it.";
      await sql`delete from assistant_jobs where id = ${id}`;
      return { data: { error: reason } };
    }
    await addAuditEvent(ctx.workspaceId, ctx.email, "code.fix_started", { jobId: id, title });
    return { data: { jobId: id, started: title }, cards: [{ title, subtitle: "Being written and tested" }] };
  },
};

/** Fixes that have finished since we last looked become news for the owner. */
export async function syncCodeJobs(owner: Pick<AssistantContext, "userId" | "workspaceId">) {
  if (!sql || !codeConnected()) return;
  const jobs = await sql`
    select id, title, created_at from assistant_jobs
    where kind = ${KIND} and status = 'running' and user_id = ${owner.userId} and workspace_id = ${owner.workspaceId}`;
  await Promise.all(jobs.map(async (job) => {
    const now = await fixState(String(job.id)).catch((e) => { console.warn("Code fix status", e instanceof Error ? e.message : e); return null; });
    const late = Date.now() - new Date(job.created_at).getTime() > 55 * 60_000;
    if (!now && !late) return;
    if (now?.state === "running" && !late) return;
    const [status, result] = now?.state === "ready"
      ? ["done", `"${job.title}" is written and passed its checks. ${now.summary} It isn't live yet: shall I publish it?`]
      : ["failed", now?.state === "failed" ? `${now.reason}. Nothing went live.` : "it took too long. Nothing went live."];
    await sql!`update assistant_jobs set status = ${status}, result = ${result.slice(0, 1000)}, finished_at = now(), href = ${now?.state === "failed" ? now.url ?? null : null}
      where id = ${job.id} and status = 'running'`;
  }));
}

/** The fix to act on: the one named, or the newest that is ready. */
async function readyFix(ctx: AssistantContext, args: Record<string, unknown>) {
  if (!sql) throw new Error("The database is not connected.");
  await syncCodeJobs(ctx);
  const wanted = text(args, "jobId", { max: 100 });
  const [job] = await sql`
    select id, title, status, result from assistant_jobs
    where kind = ${KIND} and user_id = ${ctx.userId} and workspace_id = ${ctx.workspaceId} and (${wanted ?? null}::text is null or id = ${wanted ?? null})
    order by created_at desc limit 1`;
  if (!job) throw new Error("There's no code change to publish.");
  if (job.status === "running") throw new Error(`"${job.title}" is still being written and tested.`);
  if (job.status === "failed") throw new Error(`"${job.title}" didn't pass, so there's nothing to publish.`);
  const branch = fixBranch(String(job.id));
  const compare = await github<{ ahead_by: number; files?: { filename: string; additions: number; deletions: number }[]; commits: { sha: string; commit: { message: string } }[] }>(`/compare/main...${branch}`);
  if (!compare.ahead_by) throw new Error(`"${job.title}" is already published.`);
  return { title: String(job.title), id: String(job.id), compare, head: compare.commits[compare.commits.length - 1].sha };
}

const publishFix: AssistantTool = {
  name: "publish_fix",
  kind: "write",
  destructive: true,
  description: "Put a finished code change live for every client. Uses the newest finished one unless you give its jobId.",
  parameters: { type: "object", properties: { jobId: { type: "string" } } },
  async describe(ctx, args) {
    const { title, compare, head } = await readyFix(ctx, args);
    const files = compare.files ?? [];
    const size = files.reduce((n, f) => n + f.additions + f.deletions, 0);
    return `Publish "${title}" to the live site for every client. It changes ${plural(size, "line")} in ${files.slice(0, 5).map((f) => f.filename).join(", ")}${files.length > 5 ? ` and ${files.length - 5} more files` : ""} (version ${head.slice(0, 7)}).`;
  },
  async run(ctx, args) {
    try {
      const { title, id, head } = await readyFix(ctx, args);
      // The exact version that was described, even if the branch moved since.
      const merge = await github<{ sha?: string }>("/merges", { method: "POST", body: { base: "main", head, commit_message: `${title}\n\nPublished by the owner through the Auvryx admin AI (${id}).` } });
      await addAuditEvent(ctx.workspaceId, ctx.email, "code.published", { jobId: id, title, sha: merge.sha });
      return { data: { published: title, version: merge.sha?.slice(0, 7), note: "The site updates in about 2 to 5 minutes. If the change touched SCHEMA in src/lib/db/index.ts, run change_database with standardUpdate after that. undo_publish reverses it." }, cards: [{ title: "Published", subtitle: title }] };
    } catch (error) {
      if (error instanceof GitHubError && error.status === 409) return { data: { error: "The code has changed in the same places since this was written. Start it again with fix_code." } };
      return { data: { error: error instanceof Error ? error.message : "It couldn't be published." } };
    }
  },
};

type Commit = { sha: string; parents: { sha: string }[]; commit: { message: string; tree: { sha: string } } };

async function lastPublished() {
  const head = await github<Commit>("/commits/main");
  if (head.parents.length !== 2 || !head.commit.message.includes("Published by the owner through the Auvryx admin AI")) {
    throw new Error("The newest change to the code wasn't published by me, so undoing it here could remove someone else's work. Use fix_code to reverse a specific change.");
  }
  return { head, title: head.commit.message.split("\n")[0] };
}

const undoPublish: AssistantTool = {
  name: "undo_publish",
  kind: "write",
  destructive: true,
  description: "Take the last published code change back off the live site, returning the code to how it was just before.",
  parameters: { type: "object", properties: {} },
  async describe() {
    const { head, title } = await lastPublished();
    return `Undo "${title}" (version ${head.sha.slice(0, 7)}) and put the live site back to how it was before it.`;
  },
  async run(ctx) {
    try {
      const { head, title } = await lastPublished();
      const before = await github<Commit>(`/commits/${head.parents[0].sha}`);
      const commit = await github<{ sha: string }>("/git/commits", { method: "POST", body: { message: `Undo "${title}"`, tree: before.commit.tree.sha, parents: [head.sha] } });
      await github("/git/refs/heads/main", { method: "PATCH", body: { sha: commit.sha, force: false } });
      await addAuditEvent(ctx.workspaceId, ctx.email, "code.undone", { title, sha: commit.sha });
      return { data: { undone: title, note: "The site updates in about 2 to 5 minutes. Database changes are not undone." }, cards: [{ title: "Undone", subtitle: title }] };
    } catch (error) {
      return { data: { error: error instanceof Error ? error.message : "It couldn't be undone." } };
    }
  },
};

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const codeTools: AssistantTool[] = [readCode, fixCode, publishFix, undoPublish];
