import { requestAssistantTurn } from "@/lib/python-bot";

/**
 * Someone spoke while the AI was talking or working. Before doing anything,
 * work out what they meant, the way a person in the room would:
 *
 * - aside:   not talking to the AI (on the phone, to someone else, background)
 * - resume:  "go on", "sorry, carry on": keep going
 * - stop:    stop talking or stop the task
 * - correct: changes or corrects what they asked: redo it with the change
 * - answer:  a quick question or comment about what it's saying right now
 * - queue:   a separate new request: finish this first, then do that
 */
export type InterjectionKind = "aside" | "resume" | "stop" | "correct" | "answer" | "queue";
const KINDS: InterjectionKind[] = ["aside", "resume", "stop", "correct", "answer", "queue"];

const JUDGE = [
  "You decide what a person meant when they spoke while their AI assistant was talking or working. You hear only their words, transcribed from a microphone that may also pick up other people in the room.",
  "Reply with exactly one word:",
  "aside: they weren't talking to the assistant (talking to someone else, on the phone, thinking aloud, background chatter, words that don't fit the conversation).",
  "resume: they want it to carry on (\"go on\", \"sorry, continue\", \"yeah\", \"mm-hm\", \"okay\").",
  "stop: they want it to stop talking or stop what it's doing (\"stop\", \"never mind\", \"forget it\", \"that's enough\").",
  "correct: they're correcting or changing what they asked for (\"no, I meant March\", \"not that client, the other one\").",
  "answer: a quick question or comment about what it's saying right now, that needs a reply before it continues.",
  "queue: a separate new request or topic while it's still busy with the current one.",
  "When unsure whether they were talking to the assistant at all, prefer aside if the words don't connect to the conversation, otherwise answer.",
].join("\n");

export async function judgeInterjection(input: {
  said: string;
  /** What the AI was saying when they spoke. */
  aiSaying: string;
  /** What the person had asked for. */
  lastRequest: string;
  busy: "speaking" | "thinking";
  /** What the assistant is called; saying it means they're talking to it. */
  name?: string;
}): Promise<InterjectionKind> {
  const result = await requestAssistantTurn({
    system: JUDGE,
    messages: [{
      role: "user",
      content: [
        `They had asked: ${input.lastRequest.slice(0, 600) || "(nothing yet)"}`,
        input.busy === "thinking" ? "The assistant was working on it, not speaking yet." : `The assistant was saying: ${input.aiSaying.slice(-600)}`,
        `Then they said: ${input.said.slice(0, 600)}`,
        input.name ? `The assistant's name is ${input.name}. If they said that name, they were talking to it: never aside.` : "",
      ].filter(Boolean).join("\n"),
    }],
    tools: [],
    voice: true,
  });
  const word = result.reply.trim().toLowerCase().match(/[a-z]+/)?.[0] ?? "";
  return (KINDS as string[]).includes(word) ? (word as InterjectionKind) : "answer";
}
