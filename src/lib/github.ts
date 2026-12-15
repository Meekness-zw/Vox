/**
 * The app's own code on GitHub: read it, start a fix, and publish one.
 * Needs GITHUB_CODE_TOKEN, a fine-grained token for this repository only.
 */

const REPO = () => process.env.GITHUB_CODE_REPO?.trim() || "Meekness-zw/Vox";
export const WORKFLOW = "right-hand.yml";
export const codeConnected = () => Boolean(process.env.GITHUB_CODE_TOKEN?.trim());

export class GitHubError extends Error {
  status: number;
  constructor(status: number, message: string) { super(message); this.status = status; }
}

export async function github<T = Record<string, unknown>>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = process.env.GITHUB_CODE_TOKEN?.trim();
  if (!token) throw new Error("The code isn't connected yet. It needs GITHUB_CODE_TOKEN in Vercel: a GitHub token for this repository.");
  const response = await fetch(path.startsWith("/search") ? `https://api.github.com${path}` : `https://api.github.com/repos/${REPO()}${path}`, {
    method: init.method ?? "GET",
    headers: {
      authorization: `Bearer ${token}`, accept: "application/vnd.github+json", "x-github-api-version": "2022-11-28",
      "user-agent": "auvryx-app", ...(init.body ? { "content-type": "application/json" } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
  if (!response.ok) {
    const { message = "" } = (await response.json().catch(() => ({}))) as { message?: string };
    throw new GitHubError(response.status,
      response.status === 401 ? "GitHub refused the token. It may have expired; make a new GITHUB_CODE_TOKEN."
      : response.status === 403 ? `GitHub doesn't allow that with this token: ${message}`
      : `GitHub: ${message || `error ${response.status}`}`);
  }
  return (response.status === 204 ? {} : await response.json()) as T;
}

/** Each path part on its own, so a path can't reach another part of the API. */
const safePath = (path: string) => {
  const parts = path.replace(/^\/+/, "").split("/");
  if (parts.some((p) => !p || p === "." || p === "..")) throw new Error("That isn't a file path in the code.");
  return parts.map(encodeURIComponent).join("/");
};

export async function readFile(path: string) {
  const file = await github<{ type?: string; size: number; content?: string }>(`/contents/${safePath(path)}?ref=main`);
  if (file.type !== "file" || !file.content) throw new Error("That isn't a file I can read.");
  return Buffer.from(file.content, "base64").toString("utf8");
}

export async function listFiles() {
  const { tree } = await github<{ tree: { path: string; type: string }[] }>("/git/trees/main?recursive=1");
  return tree.filter((f) => f.type === "blob").map((f) => f.path);
}

export async function searchCode(words: string) {
  const query = `${words.replace(/["\\]/g, " ").replace(/\b(repo|org|user):\S*/gi, " ")} repo:${REPO()}`;
  const { items } = await github<{ items: { path: string }[] }>(`/search/code?per_page=12&q=${encodeURIComponent(query)}`);
  return items.map((i) => i.path);
}

export const fixBranch = (jobId: string) => `right-hand/${jobId}`;

type Run = { id: number; status: string; conclusion: string | null; html_url: string; display_title: string };

export type FixState = { state: "running" } | { state: "failed"; reason: string; url?: string } | { state: "ready"; summary: string };

/** How a fix that was started is getting on. */
export async function fixState(jobId: string): Promise<FixState> {
  const { workflow_runs } = await github<{ workflow_runs: Run[] }>(`/actions/workflows/${WORKFLOW}/runs?event=workflow_dispatch&per_page=50`);
  const run = workflow_runs.find((r) => r.display_title === `right-hand ${jobId}`);
  if (!run || run.status !== "completed") return { state: "running" };
  if (run.conclusion !== "success") {
    const { jobs } = await github<{ jobs: { steps?: { name: string; conclusion: string | null }[] }[] }>(`/actions/runs/${run.id}/jobs`);
    const step = jobs.flatMap((j) => j.steps ?? []).find((s) => s.conclusion === "failure")?.name;
    return { state: "failed", reason: step ? `it stopped at "${step}"` : `it ended as ${run.conclusion}`, url: run.html_url };
  }
  const { commit } = await github<{ commit: { message: string } }>(`/commits/${fixBranch(jobId)}`);
  // The first paragraph is the title, which they already know.
  return { state: "ready", summary: commit.message.split("\n\nCo-Authored-By")[0].split("\n\n").slice(1).join(" ").trim().slice(0, 700) };
}
