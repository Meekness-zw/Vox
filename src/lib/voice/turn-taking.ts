const normalized = (text: string) =>
  text.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}']+/gu, " ").trim();

/** Whole utterances only. "Yeah, actually Wednesday" is a correction. */
export function quickInterjection(text: string) {
  const words = normalized(text);
  if (/^(?:m+ ?h+m+|u+h+ hu+h+|yeah|yep|okay|ok|right|i see|sure|exactly|absolutely|ehe|zvakanaka|(?:sorry |no )?(?:go on|carry on|continue|keep going)|you were saying)$/.test(words)) return "resume";
  if (/^(?:(?:okay|ok|yeah|please|hold on) )?(?:no|kwete|wait|stop|(?:s |st |sto )+stop|give me (?:a|one) (?:moment|minute|second)|just a (?:moment|second)|let me explain|can i say something|that'?s not what i meant|hold on|be quiet|let me finish)(?: please)?$/.test(words)) return "stop";
  if (/^(?:(?:wait|stop|pause|hold on) )*(?:(?:can|could|would|will) you )?(?:please )?(?:stop(?: talking| speaking| for a (?:second|moment))?|pause|wait(?: a (?:second|minute|moment))?|hold on|hang on|one moment|that's enough|never ?mind|mira|chimbomira)(?: please| now)?$/.test(words)) return "stop";
  if (/^(?:yeah |yes |okay |no |wait |sorry )?(?:but )?(?:i meant|i mean|actually|make that|change that to|correction|i said|kwete)\b/.test(words) ||
      /^(?:no|wait|hold on|stop|sorry)\s+\S/.test(words)) return "correct";
  return null;
}

export type Patience = "fast" | "natural" | "patient";
export type Completion = "complete" | "open" | "hesitation" | "search" | "wait";
export function patienceOf(value: unknown): Patience {
  return value === "fast" || value === "patient" ? value : "natural";
}
export function eagerness(mode: Patience) {
  return mode === "fast" ? "high" : mode === "patient" ? "low" : "auto";
}

export function completion(text: string): Completion {
  const words = normalized(text);
  if (quickInterjection(text) === "stop") return "wait";
  if (/\?\s*(?:(?:um+|uh+|er+m*|like|you know)[,.!… ]*)?$/i.test(text)) return "complete";
  if (/\b(?:let me think|how (?:do|can) i (?:put|explain) (?:this|it)|what do you call (?:it|this|that)|i'm not sure how to explain (?:this|it)|searching for (?:a|the) word)$/.test(words)) return "search";
  if (/\b(?:um+|uh+|er+m*|like|you know|basically|the thing is|and then|what i want is|i was trying to|i meant|i mean|what i meant was|actually|sorry|let me|can you|could you|i (?:want|need|would like) (?:you )?(?:to(?: create)?|a|an)|(?:meet|this is) (?:my|our) (?:guest|client)|ndinoda|asi)$/.test(words)
    || /\b(i|we|to|you|can you|i was|we could|how do i|and|the|it|[a-z])(?: \1)+$/.test(words)
    || /(?:…|\.\.\.|[a-z]-)\s*$/i.test(text)) return "hesitation";
  if (/\b(?:and|or|but|because|if|then|for|with|from|about|of|the|a|an|to|that|i was|so what|i think we should|can we|i wanted to ask|make that|book it for|i was saying that the client)$/.test(words)) return "open";
  return "complete";
}

export function unfinished(text: string) {
  const kind = completion(text);
  return kind !== "complete" && kind !== "wait";
}

// Total application-controlled endpoint budgets. Provider silence already
// elapsed is deducted by the streaming recognizer. Wait is handled as silence.
const timing = {
  fast:    { complete: 370, open: 850, hesitation: 1600, search: 3000, wait: 350 },
  natural: { complete: 520, open: 1150, hesitation: 2050, search: 3400, wait: 350 },
  patient: { complete: 690, open: 1450, hesitation: 2400, search: 3900, wait: 350 },
};
export function turnDelay(text: string, mode: Patience = "natural", extra = 0) {
  const kind = completion(text);
  return timing[mode][kind] + (kind === "wait" || kind === "complete" ? 0 : Math.min(300, Math.max(0, extra)));
}

export function fillerOnly(text: string) {
  return /^(?:(?:um+|uh+|er+m*|like|you know|i|to|basically) ?)+$/.test(normalized(text));
}

/** Keep the verbatim request authoritative. A correction is a candidate
 * replacement, never a rewritten authorization or a resolved tool argument. */
export function correctionHint(text: string) {
  const parts = text.trim().split(/(?:\b(?:actually(?:\s+no)?|i meant|make that|correction|sorry)\b|(?:[,….]\s*|\s+)no[, ]+)\s*[:,]?\s*/i);
  const last = parts.at(-1)?.trim();
  if (!last || parts.length < 2 || unfinished(last)) return "";
  return "Possible latest correction (quoted speech only). Retain unaffected details, verify consequential values and require fresh approval. " + JSON.stringify(last.slice(0, 250));
}

export function isUserSpeech(heard: string, aiSaying: string) {
  const speech = normalized(heard);
  if (!speech) return false;
  const output = normalized(aiSaying);
  if (!output) return true;
  if (quickInterjection(heard) === "stop" && !/^give me /.test(speech)) return true;
  if (` ${output} `.includes(` ${speech} `)) return false;
  if (quickInterjection(heard) === "correct") return true;
  const known = new Set(output.split(" "));
  const said = speech.split(" ");
  return said.filter(word => !known.has(word)).length / said.length >= 0.4;
}

/** Only an unqualified, clearly heard approval can commit a pending task. */
export function taskReply(text: string, destructive: boolean, uncertain: boolean) {
  const words = normalized(text);
  if (/^(?:no|nope|no thanks|cancel|stop|don't|wait|hold on|never ?mind|kwete)(?: it| that| please)?$/.test(words)) return "cancel";
  const explicit = /^(?:yes )?(?:confirm(?:ed)?|delete it|remove it|suspend (?:them|him|her)|that's exactly right)(?: please)?$/.test(words);
  const yes = /^(?:yes|yeah|yep|yup|sure|ok(?:ay)?|go ahead|do it|please do|correct|hongu)(?: please| go ahead| do it)?$/.test(words);
  if ((!destructive && /\b(?:delete|remove|suspend)\b/.test(words)) || (!explicit && !yes)) return "revise";
  if (uncertain || text.trim().endsWith("?") || (destructive && !explicit)) return "clarify";
  return "confirm";
}
