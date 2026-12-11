import { sql, isDbEnabled } from "@/lib/db";
import { requestAssistantTurn, type AssistantTurnMessage } from "@/lib/python-bot";
import type { AssistantContext } from "./types";

const MAX_NOTES = 900;
/** How they work keeps growing, so it gets more room. */
const MAX_WORK_NOTES = 3_000;

type Profile = { style: string; work: string };

async function getProfile(userId: string): Promise<Profile> {
  if (!isDbEnabled || !sql) return { style: "", work: "" };
  try {
    const rows = await sql!<{ style_notes: string; work_notes: string | null }[]>`
      select style_notes, work_notes from assistant_profiles where user_id = ${userId}`;
    return { style: rows[0]?.style_notes ?? "", work: rows[0]?.work_notes ?? "" };
  } catch {
    // Table or column not created yet: fall back to the talking notes alone.
    try {
      const rows = await sql!<{ style_notes: string }[]>`select style_notes from assistant_profiles where user_id = ${userId}`;
      return { style: rows[0]?.style_notes ?? "", work: "" };
    } catch {
      return { style: "", work: "" };
    }
  }
}

/** What the AI has learned about this person: how they talk, and how they work. */
export async function getStyleNotes(userId: string): Promise<string> {
  const { style, work } = await getProfile(userId);
  return [
    style ? `How they like to talk:\n${style}` : "",
    work ? `How they work, decide and handle clients (keep building on this):\n${work}` : "",
  ].filter(Boolean).join("\n\n");
}

/** Keep the newest notes when they run long: older ones were folded in by the learner. */
const trimWork = (notes: string) => (notes.length > MAX_WORK_NOTES ? notes.slice(notes.length - MAX_WORK_NOTES) : notes);

/** A lasting note the AI was asked, or chose, to keep. Saved at once. */
export async function addWorkNote(ctx: AssistantContext, note: string) {
  if (!isDbEnabled || !sql) throw new Error("Memory needs the database.");
  const clean = note.replace(/\s+/g, " ").trim();
  if (!clean) return;
  const { work } = await getProfile(ctx.userId);
  if (work.toLowerCase().includes(clean.toLowerCase())) return;
  const next = trimWork([work, `- ${clean}`].filter(Boolean).join("\n"));
  await sql!`
    insert into assistant_profiles (user_id, workspace_id, style_notes, work_notes, updated_at)
    values (${ctx.userId}, ${ctx.workspaceId}, '', ${next}, now())
    on conflict (user_id) do update set work_notes = excluded.work_notes, updated_at = now()`;
}

const LEARNER = [
  "You keep private notes on one person for their AI assistant, so it can work with them the way a trusted right hand would. There are two sets of notes.",
  "TALK: how they like to communicate. Formal or casual; brief or detailed; language, dialect, phrases they use; humour; how direct they are; what annoys them or what they've asked the assistant to do differently; how they like news delivered.",
  "WORK: how they run things, and it keeps growing. How they make decisions and what they weigh; how they handle clients (pricing, discounts, chasing payment, difficult clients, onboarding); their priorities and goals; rules of thumb and standing instructions; what they've pushed back on; recurring situations and what they did about them.",
  "Only note what the conversation actually shows. Keep everything from the old notes that is still true, merge duplicates, and change what the person contradicts. Never drop a WORK note just because it didn't come up.",
  "Never record secrets, passwords, card numbers or health details. Don't record figures that live in the records.",
  `Reply in exactly this form and nothing else:\nTALK:\n<short lines, at most ${MAX_NOTES} characters>\nWORK:\n<short lines starting with "- ", at most ${MAX_WORK_NOTES} characters>`,
].join("\n");

/** Learn every few exchanges, not every turn: it costs a model call. */
export function shouldLearn(messages: AssistantTurnMessage[]) {
  const said = messages.filter((m) => m.role === "user").length;
  return said === 2 || (said > 2 && said % 3 === 0);
}

/**
 * Update this person's style notes from the conversation so far. Runs after
 * the reply has been sent, so it never slows the conversation down.
 */
export async function learnStyle(ctx: AssistantContext, messages: AssistantTurnMessage[]) {
  if (!isDbEnabled || !sql || !messages.length) return;
  const old = await getProfile(ctx.userId);
  const transcript = messages
    .slice(-20)
    .map((m) => `${m.role === "user" ? "PERSON" : "ASSISTANT"}: ${m.content.slice(0, 800)}`)
    .join("\n");
  const result = await requestAssistantTurn({
    system: LEARNER,
    messages: [{
      role: "user",
      content: `OLD NOTES\nTALK:\n${old.style || "(none yet)"}\nWORK:\n${old.work || "(none yet)"}\n\nCONVERSATION\n${transcript}`,
    }],
    tools: [],
    voice: false,
  });
  const reply = result.reply.trim();
  const work = reply.match(/WORK:\s*([\s\S]*)$/i)?.[1].trim() ?? "";
  const talk = reply.match(/TALK:\s*([\s\S]*?)(?:\n\s*WORK:|$)/i)?.[1].trim() ?? "";
  // A malformed reply must never wipe what was learned.
  const style = (talk || old.style).slice(0, MAX_NOTES);
  const workNotes = trimWork(work && work.length >= old.work.length * 0.6 ? work : old.work);
  if (!style && !workNotes) return;
  await sql!`
    insert into assistant_profiles (user_id, workspace_id, style_notes, work_notes, turns_learned, updated_at)
    values (${ctx.userId}, ${ctx.workspaceId}, ${style}, ${workNotes}, 1, now())
    on conflict (user_id) do update
      set style_notes = excluded.style_notes,
          work_notes = excluded.work_notes,
          workspace_id = excluded.workspace_id,
          turns_learned = assistant_profiles.turns_learned + 1,
          updated_at = now()`;
}
