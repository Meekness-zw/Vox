/**
 * Derive presentation defaults from the person's own turns. Only these fixed
 * choices can travel between conversations, never quotes or customer facts.
 */
export type ConversationStyle = {
  length?: "brief" | "detailed";
  tone?: "casual" | "formal";
  pace?: "slow" | "normal" | "fast";
  steps?: boolean;
};

export function explicitStyle(text: string): ConversationStyle {
  const s = text.toLowerCase().replace(/[’]/g, "'").replace(/\s+/g, " ").trim();
  const result: ConversationStyle = {};
  if (/\b(?:keep (?:it|things|your (?:answers|replies|responses)) (?:short|brief|concise)|(?:prefer|give me|use) (?:short|brief|concise|shorter) (?:answers|replies|responses)|get to the point|just the answer|short version)\b/.test(s)) result.length = "brief";
  if (/\b(?:more detail|in (?:more )?detail|(?:prefer|give me|use) (?:detailed|longer) (?:answers|replies|responses)|don'?t keep it (?:short|brief))\b/.test(s)) result.length = "detailed";
  if (/\b(?:keep it|be|sound|speak|talk|stay|prefer(?: a)?|use(?: a)?) (?:more )?(?:casual|informal|relaxed|less formal)\b/.test(s)) result.tone = "casual";
  if (/\b(?:keep it|be|sound|speak|talk|stay|prefer(?: a)?|use(?: a)?) (?:more )?(?:formal|professional|less casual)\b/.test(s)) result.tone = "formal";
  if (/\b(?:step by step|one step at a time|one thing at a time)\b/.test(s)) result.steps = true;
  if (/\b(?:skip the steps|no steps|all at once)\b/.test(s)) result.steps = false;
  if (/\b(?:(?:speak|talk|read|say (?:it|that)) (?:a (?:little|bit) )?(?:more )?slow(?:er|ly)?|slow down|slower speech|taurai zvishoma nezvishoma)\b/.test(s)) result.pace = "slow";
  if (/\b(?:(?:speak|talk|read) (?:a (?:little|bit) )?(?:faster|more quickly)|speed up|faster speech)\b/.test(s)) result.pace = "fast";
  if (/\b(?:normal (?:speed|pace)|speak normally)\b/.test(s)) result.pace = "normal";
  if (/\b(?:don'?t|do not|never) (?:speak|talk|read) (?:more )?(?:slow(?:er|ly)?|fast(?:er)?)\b/.test(s)) delete result.pace;
  if (/\b(?:don'?t|do not|never) (?:be|sound|speak|talk) (?:so |too )?formal\b/.test(s)) result.tone = "casual";
  if (/\b(?:don'?t|do not|never) (?:be|sound|speak|talk) (?:so |too )?casual\b/.test(s)) result.tone = "formal";
  return result;
}

export function conversationStyle(messages: { role: string; content: string }[]): ConversationStyle {
  let style: ConversationStyle = {};
  const lengths: number[] = [];
  const tones: ("casual" | "formal")[] = [];
  for (const { role, content } of messages) {
    if (role !== "user" || content.startsWith("[TOOL_RESULT]")) continue;
    const text = content.replace(/^\[interrupted .*?\] /i, "").replace(/\[heard unclearly:.*$/i, "").trim();
    if (/\b(?:forget|reset|clear) (?:my |our )?(?:speaking|communication|conversation|style|voice) preferences\b/i.test(text)) {
      style = {};
      lengths.length = 0;
      tones.length = 0;
      continue;
    }
    const preferences = explicitStyle(text);
    if (Object.keys(preferences).length) {
      Object.assign(style, preferences);
      continue;
    }
    if (/^(?:hey|hiya|cheers|cool|awesome|yep|thanks a lot)\b/i.test(text)) tones.push("casual");
    else if (/^(?:dear|kindly|i would appreciate|would you kindly|may i please)\b/i.test(text)) tones.push("formal");
    const words = text.match(/[\p{L}]+/gu) ?? [];
    // Names, yes/no answers and codes say very little about a person's style.
    if (words.length >= 3 && !/[@]|https?:\/\//i.test(text)) lengths.push(words.length);
  }
  const lastThree = tones.slice(-3);
  if (!style.tone && lastThree.length === 3 && lastThree.every(t => t === lastThree[0])) style.tone = lastThree[0];
  const recent = lengths.slice(-8);
  if (!style.length && recent.length >= 4) {
    if (recent.filter(n => n <= 7).length >= recent.length * 0.75) style.length = "brief";
    if (recent.filter(n => n >= 24).length >= recent.length * 0.75) style.length = "detailed";
  }
  return style;
}

export function styleGuidance(style: ConversationStyle) {
  return [
    style.length === "brief" && "Lead with the answer and keep it brief.",
    style.length === "detailed" && "Include the useful reasoning and an example when helpful.",
    style.tone === "casual" && "Use relaxed everyday language.",
    style.tone === "formal" && "Keep a courteous, professional tone.",
    style.steps === true && "Guide them one step at a time. Pause for their response.",
    style.steps === false && "Give the whole answer together.",
  ].filter(Boolean).join(" ");
}

export function speechSpeed(pace?: ConversationStyle["pace"]) {
  return pace === "slow" ? 0.87 : pace === "fast" ? 1.14 : 1;
}

// Short follow-ups like "How much?" need the subject for knowledge retrieval.
// Prefer the most recent topic so a correction isn't buried in old results.
export function knowledgeQuery(messages: { role: string; content: string }[]) {
  const turns = messages.filter(m => m.role === "user" && !m.content.startsWith("[TOOL_RESULT]"));
  const latest = turns.at(-1)?.content.trim() ?? "";
  if (latest.split(/\s+/).length > 7 || !/\b(?:that|it|those|them|this|there|how much|what about|and|instead|marii|ko)\b/i.test(latest)) return latest;
  const topic = turns.slice(-4, -1).reverse().find(m => m.content.trim().length > 8);
  return topic ? `${latest}\n${topic.content.slice(0, 240)}` : latest;
}
