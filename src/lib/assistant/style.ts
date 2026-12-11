import { sql, isDbEnabled } from "@/lib/db";
import { requestAssistantTurn, type AssistantTurnMessage } from "@/lib/python-bot";
import type { AssistantContext } from "./types";

const MAX_NOTES = 900;

/** What the AI has learned about how this person talks. Empty if nothing yet. */
export async function getStyleNotes(userId: string): Promise<string> {
  if (!isDbEnabled || !sql) return "";
  try {
    const rows = await sql!<{ style_notes: string }[]>`
      select style_notes from assistant_profiles where user_id = ${userId}`;
    return rows[0]?.style_notes ?? "";
  } catch {
    return ""; // table not created yet: the AI simply starts without notes
  }
}

const LEARNER = [
  "You keep short private notes on how one person likes to communicate with their AI assistant, so the assistant can talk to them the way they prefer.",
  "From the conversation, update the notes. Capture: formal or casual; brief or detailed; language and dialect, slang or phrases they use; humour; how direct they are; what annoys them or what they have asked the assistant to do differently; how they like numbers and news delivered; topics they care about most.",
  "Only note what the conversation actually shows. Keep anything from the old notes that is still true; change what the person contradicts.",
  "Never record secrets, passwords, card numbers or health details. Do not record business figures; those live in the records.",
  `Reply with the notes only: plain short lines, at most ${MAX_NOTES} characters. If there is nothing worth noting yet, reply with the old notes unchanged.`,
].join("\n");

/** Learn every few exchanges, not every turn: it costs a model call. */
export function shouldLearn(messages: AssistantTurnMessage[]) {
  const said = messages.filter((m) => m.role === "user").length;
  return said === 2 || (said > 2 && said % 4 === 0);
}

/**
 * Update this person's style notes from the conversation so far. Runs after
 * the reply has been sent, so it never slows the conversation down.
 */
export async function learnStyle(ctx: AssistantContext, messages: AssistantTurnMessage[]) {
  if (!isDbEnabled || !sql || !messages.length) return;
  const old = await getStyleNotes(ctx.userId);
  const transcript = messages
    .slice(-16)
    .map((m) => `${m.role === "user" ? "PERSON" : "ASSISTANT"}: ${m.content.slice(0, 800)}`)
    .join("\n");
  const result = await requestAssistantTurn({
    system: LEARNER,
    messages: [{ role: "user", content: `OLD NOTES\n${old || "(none yet)"}\n\nCONVERSATION\n${transcript}` }],
    tools: [],
    voice: false,
  });
  const notes = result.reply.trim().slice(0, MAX_NOTES);
  if (!notes) return;
  await sql!`
    insert into assistant_profiles (user_id, workspace_id, style_notes, turns_learned, updated_at)
    values (${ctx.userId}, ${ctx.workspaceId}, ${notes}, 1, now())
    on conflict (user_id) do update
      set style_notes = excluded.style_notes,
          workspace_id = excluded.workspace_id,
          turns_learned = assistant_profiles.turns_learned + 1,
          updated_at = now()`;
}
