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
  "TALK: how they like to communicate and how they want answers structured. Formal or casual; brief or detailed; lead with the answer or the reasoning; numbers first or the story first; how much challenge and pushback they welcome; language, dialect, phrases they use; humour; what annoys them or what they've asked the assistant to do differently.",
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

/* ---- Memory of past conversations --------------------------------------- */

export type JournalEntry = { at: string; summary: string; openItems: string };

/** The last few conversations, newest first. */
export async function getJournal(userId: string, limit = 6): Promise<JournalEntry[]> {
  if (!isDbEnabled || !sql) return [];
  try {
    const rows = await sql!<{ summary: string; open_items: string; created_at: Date }[]>`
      select summary, open_items, created_at from assistant_journal
      where user_id = ${userId} order by created_at desc limit ${limit}`;
    return rows.map((r) => ({ at: r.created_at.toISOString(), summary: r.summary, openItems: r.open_items }));
  } catch {
    return []; // table not created yet
  }
}

const REFLECTOR = [
  "You keep the private journal of an AI assistant's conversations with one person, so the next conversation picks up where this one left off.",
  "From the conversation, write:",
  "SUMMARY: two to four plain sentences: what was discussed, what was decided or done, and anything notable about how they approached it.",
  "OPEN: short lines starting with \"- \" for what's still open: follow-ups, things they said they'd do or want done, questions left hanging. Carry over items from the previous open list that weren't resolved; drop ones that were. Write \"- none\" if nothing is open.",
  "Only use what the conversation shows. Never record secrets, passwords or card numbers.",
  "Reply in exactly this form:\nSUMMARY:\n<text>\nOPEN:\n<lines>",
].join("\n");

/**
 * When a conversation ends: update what's known about the person and write
 * a journal entry, so every conversation teaches the next one.
 */
export async function reflectOnConversation(ctx: AssistantContext, messages: AssistantTurnMessage[]) {
  if (!isDbEnabled || !sql || messages.filter((m) => m.role === "user").length < 2) return;
  const [previous] = await getJournal(ctx.userId, 1);
  const transcript = messages
    .slice(-30)
    .map((m) => `${m.role === "user" ? "PERSON" : "ASSISTANT"}: ${m.content.slice(0, 1200)}`)
    .join("\n");
  const [result] = await Promise.all([
    requestAssistantTurn({
      system: REFLECTOR,
      messages: [{ role: "user", content: `PREVIOUS OPEN ITEMS\n${previous?.openItems || "(none)"}\n\nCONVERSATION\n${transcript}` }],
      tools: [],
      voice: false,
    }),
    learnStyle(ctx, messages).catch((error) => console.error("Assistant style learning failed", error)),
  ]);
  const reply = result.reply.trim();
  const summary = reply.match(/SUMMARY:\s*([\s\S]*?)(?:\n\s*OPEN:|$)/i)?.[1].trim() ?? "";
  const open = reply.match(/OPEN:\s*([\s\S]*)$/i)?.[1].trim() ?? "";
  if (!summary) return;
  await sql!`
    insert into assistant_journal (id, user_id, workspace_id, summary, open_items)
    values (${`jrn_${crypto.randomUUID()}`}, ${ctx.userId}, ${ctx.workspaceId}, ${summary.slice(0, 1500)},
      ${/^-?\s*none\.?$/i.test(open) ? "" : open.slice(0, 1500)})`;
}
