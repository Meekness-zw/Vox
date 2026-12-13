const normalized = (text: string) =>
  text.toLowerCase().replace(/’/g, "'").replace(/[^\p{L}\p{N}']+/gu, " ").trim();

/** Whole utterances only. "Yeah, actually Wednesday" is a correction. */
export function quickInterjection(text: string) {
  const words = normalized(text);
  if (/^(?:m+ ?h+m+|u+h+ hu+h+|yeah|yep|okay|ok|right|i see|ehe|zvakanaka|(?:sorry |no )?(?:go on|carry on|continue|keep going)|you were saying)$/.test(words)) return "resume";
  if (/^(?:(?:wait|stop|pause|hold on) )*(?:(?:can|could|would|will) you )?(?:please )?(?:stop(?: talking| speaking| for a (?:second|moment))?|pause|wait(?: a (?:second|minute|moment))?|hold on|hang on|one moment|that's enough|never ?mind|mira|chimbomira)(?: please| now)?$/.test(words)) return "stop";
  if (/^(?:yeah |yes |okay |no |wait |sorry )?(?:but )?(?:i meant|i mean|actually|make that|change that to|correction|i said|kwete)\b/.test(words) ||
      /^(?:no|wait|hold on|stop|sorry)\s+\S/.test(words)) return "correct";
  return null;
}

/** A short pause after a false start has a different meaning than after a question. */
export function unfinished(text: string) {
  return /(?:…|\.\.\.)\s*$/.test(text) ||
    /\b(?:um+|uh+|erm+|and|or|but|because|i mean|i meant|i need to|i want to|let me think|ndinoda|asi)$/.test(normalized(text));
}

export function turnDelay(text: string) {
  return unfinished(text) ? 1750 : 680;
}

export function isUserSpeech(heard: string, aiSaying: string) {
  const speech = normalized(heard);
  if (!speech) return false;
  const output = normalized(aiSaying);
  if (!output) return true;
  if (quickInterjection(heard) === "stop") return true;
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
