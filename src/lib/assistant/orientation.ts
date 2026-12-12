import { sql, isDbEnabled } from "@/lib/db";
import { getAgentById, getCompanyProfile, getWorkspaceName, listKnowledgeSources } from "@/lib/repository";
import { ingestSource } from "@/lib/rag";
import type { Agent } from "@/lib/types";
import type { AssistantTurnMessage } from "@/lib/python-bot";
import { VOICE_STYLE, cleanHistory, say, streamStep, toolResultMessage, type Emit } from "./engine";
import type { AssistantContext } from "./types";

/**
 * A new bot's orientation: before it starts work, it interviews the owner
 * about the business (what they do, their vision, how they want customers
 * treated) and asks for anything it needs. What it learns is kept and saved
 * to the business's knowledge, so every answer the bot gives uses it.
 */

export const ORIENTATION_TOPICS = [
  "vision", "services", "prices", "hours", "booking", "policies",
  "faqs", "customers", "tone", "handoff", "location", "payments", "other",
] as const;

export type OrientationFact = { topic: string; fact: string };
export type OrientationRequest = { item: string; why: string };
export type Orientation = {
  agentId: string;
  status: "not_started" | "in_progress" | "done";
  facts: OrientationFact[];
  requests: OrientationRequest[];
  summary: string;
  completedAt: string | null;
};

const EMPTY = (agentId: string): Orientation => ({
  agentId, status: "not_started", facts: [], requests: [], summary: "", completedAt: null,
});

type Row = {
  agent_id: string; status: Orientation["status"]; facts: unknown; requests: unknown;
  summary: string; knowledge_source_id: string | null; completed_at: Date | null;
};

export async function getOrientation(agentId: string, workspaceId: string): Promise<Orientation> {
  if (!isDbEnabled || !sql) return EMPTY(agentId);
  try {
    const rows = await sql<Row[]>`
      select * from bot_orientations where agent_id = ${agentId} and workspace_id = ${workspaceId}`;
    const row = rows[0];
    if (!row) return EMPTY(agentId);
    return {
      agentId,
      status: row.status,
      facts: Array.isArray(row.facts) ? (row.facts as OrientationFact[]) : [],
      requests: Array.isArray(row.requests) ? (row.requests as OrientationRequest[]) : [],
      summary: row.summary,
      completedAt: row.completed_at ? row.completed_at.toISOString() : null,
    };
  } catch {
    return EMPTY(agentId); // table not created yet
  }
}

async function update(agentId: string, workspaceId: string, patch: {
  status?: Orientation["status"]; facts?: OrientationFact[]; requests?: OrientationRequest[]; summary?: string;
}) {
  if (!sql) throw new Error("The database is not connected.");
  const now = new Date();
  await sql`
    insert into bot_orientations (agent_id, workspace_id, status, facts, requests, summary, started_at, completed_at, updated_at)
    values (${agentId}, ${workspaceId}, ${patch.status ?? "in_progress"}, ${sql.json(patch.facts ?? [])},
      ${sql.json(patch.requests ?? [])}, ${patch.summary ?? ""}, ${now},
      ${patch.status === "done" ? now : null}, ${now})
    on conflict (agent_id) do update set
      status = coalesce(${patch.status ?? null}, bot_orientations.status),
      facts = coalesce(${patch.facts ? sql.json(patch.facts) : null}, bot_orientations.facts),
      requests = coalesce(${patch.requests ? sql.json(patch.requests) : null}, bot_orientations.requests),
      summary = coalesce(${patch.summary ?? null}, bot_orientations.summary),
      started_at = coalesce(bot_orientations.started_at, ${now}),
      completed_at = case when ${patch.status ?? ""} = 'done' then ${now} else bot_orientations.completed_at end,
      updated_at = ${now}`;
}

/**
 * Write everything learned so far into the knowledge base as one document,
 * replacing the previous version, so the bot answers customers with it.
 */
export async function saveOrientationKnowledge(ctx: AssistantContext, agent: Agent) {
  if (!sql) return;
  const state = await getOrientation(agent.id, ctx.workspaceId);
  if (!state.facts.length) return;
  const business = await getWorkspaceName(ctx.workspaceId);
  const byTopic = new Map<string, string[]>();
  for (const { topic, fact } of state.facts) byTopic.set(topic, [...(byTopic.get(topic) ?? []), fact]);
  const text = [
    `Orientation notes for ${business}, from ${agent.name}'s interview with ${ctx.name || "the owner"}.`,
    state.summary && `Summary: ${state.summary}`,
    ...[...byTopic].map(([topic, facts]) => `${topic[0].toUpperCase()}${topic.slice(1)}:\n${facts.map((f) => `- ${f}`).join("\n")}`),
  ].filter(Boolean).join("\n\n");

  const old = await sql<{ knowledge_source_id: string | null }[]>`
    select knowledge_source_id from bot_orientations where agent_id = ${agent.id}`;
  const { sourceId } = await ingestSource({
    workspaceId: ctx.workspaceId,
    name: `Orientation notes: ${agent.name}`,
    type: "Manual Q&A",
    content: text,
  });
  await sql`update bot_orientations set knowledge_source_id = ${sourceId} where agent_id = ${agent.id}`;
  const previous = old[0]?.knowledge_source_id;
  if (previous && previous !== sourceId) {
    await sql`delete from knowledge_chunks where source_id = ${previous} and workspace_id = ${ctx.workspaceId}`;
    await sql`delete from knowledge_sources where id = ${previous} and workspace_id = ${ctx.workspaceId}`;
  }
}

const TOOLS = [
  {
    name: "remember",
    description:
      "Save one useful thing the owner just told you, as a short self-contained fact a receptionist could use " +
      "(\"Haircuts are $25 and take 30 minutes\"). Call it in the same reply as your next question.",
    parameters: {
      type: "object",
      properties: {
        topic: { type: "string", enum: [...ORIENTATION_TOPICS] },
        fact: { type: "string", description: "One clear fact, in plain words" },
      },
      required: ["topic", "fact"],
    },
  },
  {
    name: "need_from_owner",
    description:
      "Note something the owner should send you later because it's better as a document or needs looking up " +
      "(a price list, menu, policy, staff contacts).",
    parameters: {
      type: "object",
      properties: { item: { type: "string" }, why: { type: "string" } },
      required: ["item", "why"],
    },
  },
  {
    name: "finish_orientation",
    description: "Call when the important areas are covered or they want to wrap up, after thanking them.",
    parameters: {
      type: "object",
      properties: { summary: { type: "string", description: "Two or three sentences on what you learned" } },
      required: ["summary"],
    },
  },
  {
    name: "pause_orientation",
    description: "Call when they want to stop for now and continue another time.",
    parameters: { type: "object", properties: {} },
  },
];

const ROLE: Record<string, string> = {
  voice: "phone receptionist",
  chat: "website and messaging assistant",
};

async function systemPrompt(ctx: AssistantContext, agent: Agent, state: Orientation, voice: boolean) {
  const [business, profile, sources] = await Promise.all([
    getWorkspaceName(ctx.workspaceId),
    getCompanyProfile(ctx.workspaceId).catch(() => undefined),
    listKnowledgeSources(ctx.workspaceId).catch(() => []),
  ]);
  const learned = state.facts.length
    ? state.facts.map((f) => `- [${f.topic}] ${f.fact}`).join("\n")
    : "(nothing yet)";
  return [
    `You are ${agent.name}, the new AI ${ROLE[agent.type] ?? "assistant"} for ${business}. This is your orientation: a relaxed interview with ${ctx.name || "the owner"} before you start working, so you understand the business and can do an excellent job for their customers.`,
    "Run it like a sharp new hire on their first day. Ask one question at a time and keep each turn short. React naturally to what they say (a few words, not a recap), then ask the next thing. Follow up when an answer is vague: you need specifics a receptionist can use (exact prices, how long things take, booking rules, what to do when you can't answer).",
    "Cover, roughly in this order, skipping anything you already know: what the business does and what makes it different; their vision and goals; services and prices; opening hours and busy times; how bookings work; cancellation, refund and other policies; the questions customers ask most; who the customers are; the character they want customers to feel (formal or casual, energetic or calm, phrases to use or avoid, how to show empathy, when humor fits, and one example of a reply that sounds like their brand); when and how to hand a customer to a person; location, parking or delivery; payment methods. Adapt each follow-up to what they have already told you. If something is unclear, confirm it rather than asking from scratch. Do not turn this into a checklist read aloud: ask one relevant question at a time in a natural conversation.",
    "Every time they tell you something useful, call remember with one crisp, self-contained fact, in the same reply as your next question. Never read facts back one by one.",
    "When something is better as a document (a price list, menu, policy), call need_from_owner and tell them they can add it under Knowledge later.",
    "When the important areas are covered (usually ten to fifteen questions), or they want to wrap up, sum up what you learned in two or three sentences, thank them, and call finish_orientation. If they want to stop for now, tell them it's saved and they can continue any time, and call pause_orientation.",
    "Messages starting with [TOOL_RESULT] come from the app, not the person.",
    "Their words reach you through speech recognition and can be misheard. Words marked [heard unclearly: …] may be wrong. Never save a fact you're unsure you heard right (especially prices, names, numbers and times): ask about just that bit first.",
    `THE BUSINESS SO FAR\n${profile
      ? [`Name: ${profile.businessName}`, `Industry: ${profile.industry}`, `Description: ${profile.description}`, `Services: ${profile.services}`, `Hours: ${profile.businessHours}`, `Languages: ${profile.languages}`].join("\n")
      : "No company profile yet."}`,
    `YOUR SETUP\nGreeting: ${agent.greeting}\nPersonality: ${agent.personality}\nHours: ${agent.businessHours}\nHand-off: ${agent.escalation}\nInstructions: ${agent.systemPrompt.slice(0, 1500)}`,
    `DOCUMENTS ON FILE\n${sources.length ? sources.map((s) => `- ${s.name}`).join("\n") : "(none)"}`,
    `LEARNED IN THIS ORIENTATION SO FAR\n${learned}`,
    state.requests.length ? `ALREADY ASKED THEM TO SEND\n${state.requests.map((r) => `- ${r.item}`).join("\n")}` : "",
    voice ? VOICE_STYLE : "Use short, plain sentences.",
  ].filter(Boolean).join("\n\n");
}

/** One turn of the interview. Facts are saved as the owner talks. */
export async function orientationTurn(input: {
  ctx: AssistantContext;
  agent: Agent;
  messages: AssistantTurnMessage[];
  voice: boolean;
  emit: Emit;
}) {
  const { ctx, agent, voice, emit } = input;
  const working = cleanHistory(input.messages);
  if (!working.length || working[working.length - 1].role !== "user") throw new Error("Say something first.");
  let state = await getOrientation(agent.id, ctx.workspaceId);
  if (state.status === "not_started") await update(agent.id, ctx.workspaceId, { status: "in_progress" });
  const system = await systemPrompt(ctx, agent, state, voice);
  const written = { any: false };

  for (let step = 0; step < 3; step++) {
    const result = await streamStep(emit, written, { system, messages: working, tools: step < 2 ? TOOLS : [], voice });
    if (!result.actions.length) {
      if (!written.any) say(emit, written, "Sorry, say that again?");
      return;
    }
    state = await getOrientation(agent.id, ctx.workspaceId);
    let facts = state.facts;
    let requests = state.requests;
    let finish: string | null = null;
    let pause = false;
    for (const action of result.actions) {
      const args = action.arguments ?? {};
      if (action.name === "remember" && typeof args.fact === "string" && args.fact.trim()) {
        const topic = ORIENTATION_TOPICS.includes(args.topic as never) ? String(args.topic) : "other";
        const fact = args.fact.trim().slice(0, 400);
        if (!facts.some((f) => f.fact.toLowerCase() === fact.toLowerCase())) facts = [...facts, { topic, fact }].slice(-200);
      } else if (action.name === "need_from_owner" && typeof args.item === "string") {
        requests = [...requests, { item: args.item.slice(0, 200), why: String(args.why ?? "").slice(0, 300) }].slice(-30);
      } else if (action.name === "finish_orientation") {
        finish = String(args.summary ?? "").slice(0, 1200);
      } else if (action.name === "pause_orientation") {
        pause = true;
      }
    }
    await update(agent.id, ctx.workspaceId, {
      facts, requests,
      ...(finish !== null ? { status: "done" as const, summary: finish } : {}),
    });
    if (finish !== null || pause || facts.length % 6 === 0) {
      // Saved to the knowledge base as they go, and in full at the end.
      await saveOrientationKnowledge(ctx, agent).catch((error) => console.error("Orientation knowledge save failed", error));
    }
    if (finish !== null || pause) {
      if (!written.any) say(emit, written, finish !== null ? "Thank you, that's everything I need for now." : "No problem, it's all saved. We can pick this up any time.");
      emit({ type: "ui", action: { kind: "end" } });
      return;
    }
    // It already asked its next question while saving: nothing more to say.
    if (result.text) return;
    working.push(toolResultMessage("app", { saved: true, next: "Carry on with the interview." }));
  }
}

/** The bot whose orientation this is, if the person may run it (owner or admin). */
export async function orientationAgentFor(ctx: AssistantContext, agentId: string) {
  if (!["Owner", "Admin"].includes(ctx.role) && ctx.mode !== "admin") return null;
  if (!/^[\w-]{1,80}$/.test(agentId)) return null;
  return (await getAgentById(agentId, ctx.workspaceId)) ?? null;
}
