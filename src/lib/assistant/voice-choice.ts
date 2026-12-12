import { sql, isDbEnabled } from "@/lib/db";

/**
 * The one voice a business's AI speaks in: the drop, the meeting room and the
 * drop on their own website all use it, on every device, until they change it.
 */
export type AssistantVoice = { id: string; name: string; gender: "female" | "male" };

export const VOICE_ID = /^[A-Za-z0-9_-]{10,40}$/;

export function cleanVoice(raw: unknown): AssistantVoice | null {
  if (!raw || typeof raw !== "object") return null;
  const v = raw as Record<string, unknown>;
  if (typeof v.id !== "string" || !VOICE_ID.test(v.id)) return null;
  return {
    id: v.id,
    name: typeof v.name === "string" ? v.name.slice(0, 60) : "",
    gender: v.gender === "female" ? "female" : "male",
  };
}

export async function getAssistantVoice(workspaceId: string): Promise<AssistantVoice | null> {
  if (!isDbEnabled || !sql) return null;
  try {
    const rows = await sql<{ assistant_voice: unknown }[]>`
      select assistant_voice from workspaces where id = ${workspaceId}`;
    return cleanVoice(rows[0]?.assistant_voice);
  } catch {
    return null; // column not created yet
  }
}

export async function setAssistantVoice(workspaceId: string, voice: AssistantVoice | null) {
  if (!sql) throw new Error("The database is not connected.");
  await sql`update workspaces set assistant_voice = ${voice ? sql.json(voice) : null} where id = ${workspaceId}`;
}
