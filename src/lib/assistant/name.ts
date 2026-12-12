import { sql, isDbEnabled } from "@/lib/db";
import { listAgents } from "@/lib/repository";
import type { AssistantMode } from "./types";

/**
 * What the AI is called. Each business names its own (during onboarding or
 * in Settings); the Auvryx admin's is Charlie. Without a chosen name the
 * drop takes its bot's name, so the business talks to one assistant, by name.
 */

export const ADMIN_ASSISTANT_NAME = "Charlie";
const FALLBACK = "your assistant";

/** Letters, spaces, apostrophes, hyphens and dots; 1 to 40 characters. */
export function cleanAssistantName(raw: unknown): string | null {
  const name = String(raw ?? "").replace(/\s+/g, " ").trim();
  if (!name) return null;
  if (name.length > 40 || !/^[\p{L}\p{N}][\p{L}\p{N} '.\-]*$/u.test(name)) {
    throw new Error("Use a name of up to 40 letters, like Charlie or Ama.");
  }
  return name;
}

const cache = new Map<string, { at: number; name: string | null }>();

export async function getChosenAssistantName(workspaceId: string): Promise<string | null> {
  if (!isDbEnabled || !sql) return null;
  const hit = cache.get(workspaceId);
  if (hit && Date.now() - hit.at < 60_000) return hit.name;
  try {
    const rows = await sql<{ assistant_name: string | null }[]>`
      select assistant_name from workspaces where id = ${workspaceId}`;
    const name = rows[0]?.assistant_name?.trim() || null;
    cache.set(workspaceId, { at: Date.now(), name });
    return name;
  } catch {
    return null; // column not created yet
  }
}

export async function getAssistantName(workspaceId: string, mode: AssistantMode): Promise<string> {
  const chosen = await getChosenAssistantName(workspaceId);
  if (chosen) return chosen;
  if (mode === "admin") return ADMIN_ASSISTANT_NAME;
  const agents = await listAgents(workspaceId).catch(() => []);
  return (agents.find((a) => a.status === "active") ?? agents[0])?.name?.trim() || FALLBACK;
}

/** Swap one name for another as a whole word ("Sam" never touches "Samora"). */
export function swapName(text: string, from: string, to: string) {
  const old = from.trim();
  if (!old || old === to) return text;
  const escaped = old.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return text.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "gu"), to);
}

export async function setAssistantName(workspaceId: string, name: string | null) {
  if (!sql) throw new Error("The database is not connected.");
  await sql`update workspaces set assistant_name = ${name} where id = ${workspaceId}`;
  cache.delete(workspaceId);
}
