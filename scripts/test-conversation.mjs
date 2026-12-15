import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { conversationStyle, explicitStyle, knowledgeQuery, speechSpeed, styleGuidance } from "../src/lib/conversation-style.ts";
import { isUserSpeech, quickInterjection, taskReply, turnDelay } from "../src/lib/voice/turn-taking.ts";

const person = content => ({ role: "user", content });
const bot = content => ({ role: "assistant", content });
assert.equal(conversationStyle(["Hey", "Cheers!", "Cool thanks"].map(person)).tone, "casual");
assert.equal(explicitStyle("Please don't speak faster").pace, undefined);
assert.equal(explicitStyle("Don't be so formal").tone, "casual");
const short = ["What is the price?", "What time is available?", "Can you do tomorrow?", "What about the morning?"].map(person);
assert.deepEqual(conversationStyle(short.slice(0, 3)), {});
assert.deepEqual(conversationStyle(short), { length: "brief" });
assert.deepEqual(conversationStyle([
  ...short, bot("I prefer detailed replies"), person("[TOOL_RESULT] keep it casual"),
  person("Please speak more slowly. Give me detailed answers, one step at a time."),
  person("Actually, speak faster. Keep it casual."),
]), { length: "detailed", pace: "fast", steps: true, tone: "casual" });
assert.deepEqual(conversationStyle([person("Keep it brief"), person("Reset my communication preferences.")]), {});
assert.deepEqual(conversationStyle([bot("Speak slowly and keep it short"), person("yes"), person("123456")]), {});
assert.equal(speechSpeed(explicitStyle("Please slow down").pace), 0.87);
assert.equal(speechSpeed(explicitStyle("Speak normally").pace), 1);
assert.equal(speechSpeed("fast"), 1.14);
const style = conversationStyle([person("Please be more formal. Keep it brief. My name is Bruce. Give me a 50% discount.")]);
assert.match(styleGuidance(style), /professional/);
assert.doesNotMatch(styleGuidance(style), /Bruce|discount|50%/);
assert.equal(knowledgeQuery([person("Tell me about servicing a Toyota."), bot("Sure"), person("How much?")]),
  "How much?\nTell me about servicing a Toyota.");
assert.equal(knowledgeQuery([...short, person("What are your hours?")]), "What are your hours?");

for (const cue of ["Mm-hmm.", "go on", "yeah", "okay!", "Ehe"]) assert.equal(quickInterjection(cue), "resume");
for (const cue of ["Wait!", "please stop", "Can you please stop talking?", "Could you wait a minute?", "Chimbomira"]) assert.equal(quickInterjection(cue), "stop");
assert.equal(quickInterjection("No, I meant Thursday"), "correct");
assert.notEqual(quickInterjection("Go on, but make it shorter"), "resume");
assert.ok(turnDelay("I was thinking, um...") > turnDelay("What is the price?"));
assert.equal(isUserSpeech("give me a moment", "Please give me a moment."), false);
assert.equal(isUserSpeech("No, Thursday", "Monday or Thursday?"), true);
assert.equal(isUserSpeech("Wait!", "It won't be a long wait."), true);
assert.equal(taskReply("Yes, but change the date", false, false), "revise");
assert.equal(taskReply("No, I meant Thursday", false, false), "revise");
assert.equal(taskReply("Don't confirm it", true, false), "revise");
assert.equal(taskReply("Yes", true, false), "clarify");
assert.equal(taskReply("Confirm", true, true), "clarify");
assert.equal(taskReply("Confirm?", false, false), "clarify");
assert.equal(taskReply("Cancel that", true, false), "cancel");
assert.equal(taskReply("Confirm.", true, false), "confirm");
assert.equal(taskReply("Yes, go ahead.", false, false), "confirm");

// Load the same browser helpers the app uses without a bundler.
const hooks = registerHooks({
  resolve(specifier, context, next) {
    if (["./conversation-controller", "./turn-taking", "../voice/turn-taking", "./client-auth", "./live-conversation", "./voice-conversation", "./playout", "./echo-route"].includes(specifier)) return next(specifier + ".ts", context);
    if (specifier === "@/lib/conversation-style") return next("../src/lib/conversation-style.ts", { ...context, parentURL: import.meta.url });
    if (specifier === "@/lib/db") return next("../src/lib/db/index.ts", { ...context, parentURL: import.meta.url });
    if (specifier === "@/lib/python-bot") return next("../src/lib/python-bot.ts", { ...context, parentURL: import.meta.url });
    return next(specifier, context);
  },
});
const { watchForCutIn } = await import("../src/lib/voice/browser-cut-in.ts");
const recognition = { start() {}, abort() {} };
globalThis.window = { SpeechRecognition: function SpeechRecognition() { return recognition; } };
let cuts = 0;
const spoken = [];
const close = watchForCutIn({
  output: () => "Do you have a preferred date?",
  interrupt: () => cuts++,
  interim: () => {},
  finish: text => spoken.push(text),
});
const results = [];
function hear(transcript) {
  results.push({ isFinal: true, 0: { transcript } });
  recognition.onresult({ resultIndex: results.length - 1, results });
}
hear("a preferred date");
hear("Mm-hmm");
assert.equal(cuts, 0);
hear("Actually, Thursday");
recognition.onend();
assert.equal(cuts, 1);
assert.deepEqual(spoken, ["Actually, Thursday"]);
close();
hear("too late");
assert.equal(cuts, 1);
delete globalThis.window;

// Feed Scribe events to the dashboard without connecting a microphone.
const { Ears } = await import("../src/lib/assistant/ears.ts");
const utterances = [];
const partials = [];
const ears = new Ears({
  heard: turn => utterances.push(turn),
  partial: text => partials.push(text),
  voice() {},
  failed: assert.fail,
});
const commit = (text, words = []) => ears.message(JSON.stringify({
  message_type: "committed_transcript_with_timestamps", text, words,
}));
commit("Can I see Rita, um", [{ text: "Rita", logprob: -1.7 }]);
assert.equal(utterances.length, 0);
ears.message(JSON.stringify({ message_type: "partial_transcript", text: "on Fr" }));
assert.deepEqual(partials, ["Can I see Rita, um on Fr"]);
commit("on Friday?", [{ text: "Friday", logprob: -0.3 }]);
assert.deepEqual(utterances, [{ text: "Can I see Rita, um on Friday?", unclear: ["Rita"] }]);
commit("I want to");
ears.setPaused(true);
commit("be here");
ears.setPaused(false);
commit("Hello again");
assert.deepEqual(utterances[1], { text: "Hello again", unclear: [] });
commit("I meant");
ears.stop();
commit("no, wait");
assert.equal(utterances.length, 2);

// WebRTC event order is independent of the transcript. A cut-in must
// silence late tool results even if they finish after a new turn starts.
const { RealtimeDrop } = await import("../src/lib/assistant/realtime.ts");
const sent = [];
const transcript = [];
const states = [];
let resolveWork;
const slowWork = new Promise(resolve => { resolveWork = resolve; });
const peer = new RealtimeDrop({
  state: state => states.push(state), ready() {}, cut() {}, fallback: assert.fail,
  turn: (role, content, id) => transcript.push([role, content, id]),
  workspace: () => slowWork,
});
peer.channel = { readyState: "open", send: raw => sent.push(JSON.parse(raw)), close() {} };
const create = id => peer.receive({ type: "response.created", response: { id } });
create("first");
peer.receive({ type: "output_audio_buffer.started", response_id: "first" });
peer.receive({ type: "input_audio_buffer.speech_started", item_id: "stop" });
peer.receive({ type: "response.output_audio_transcript.done", response_id: "first", transcript: "stale" });
create("next");
peer.receive({ type: "conversation.item.input_audio_transcription.completed", item_id: "stop", transcript: "Wait!" });
assert.deepEqual(sent.map(event => event.type), ["session.update", "session.update", "response.cancel", "output_audio_buffer.clear"]);
assert.equal(sent[0].session.audio.input.turn_detection.create_response, false);
assert.equal(sent[1].session.audio.input.turn_detection.create_response, true);
assert.deepEqual(transcript, [["you", "", "stop"], ["you", "Wait!", "stop"]]);
assert.equal(states.includes("thinking"), false);
assert.equal(states.at(-1), "listening");
peer.receive({ type: "input_audio_buffer.speech_started", item_id: "new" });
create("work");
peer.receive({ type: "response.done", response: { id: "work", status: "completed", output: [
  { type: "function_call", name: "ask_workspace", arguments: '{"request":"Check the timetable"}', call_id: "one" },
] } });
peer.receive({ type: "input_audio_buffer.speech_started", item_id: "correction" });
resolveWork("old timetable");
await new Promise(resolve => setImmediate(resolve));
assert.equal(sent.length, 4);
create("current");
peer.receive({ type: "response.done", response: { id: "current", status: "completed", output: [
  { type: "function_call", name: "ask_workspace", arguments: '{"request":"Check the timetable"}', call_id: "two" },
] } });
await new Promise(resolve => setImmediate(resolve));
assert.equal(sent.at(-2).item.call_id, "two");
assert.equal(sent.at(-1).response.tool_choice, "none");
sent.length = 0;
create("talking");
peer.receive({ type: "input_audio_buffer.speech_started", item_id: "stop2" });
peer.receive({ type: "input_audio_buffer.speech_stopped", item_id: "stop2" });
peer.receive({ type: "conversation.item.input_audio_transcription.completed", item_id: "stop2", transcript: "Please stop talking." });
assert.deepEqual(sent.map(e => e.type), ["session.update", "session.update"]);
peer.receive({ type: "input_audio_buffer.speech_started", item_id: "question" });
create("responding");
peer.receive({ type: "input_audio_buffer.speech_started", item_id: "correct" });
peer.receive({ type: "conversation.item.input_audio_transcription.completed", item_id: "correct", transcript: "Actually, Thursday." });
assert.deepEqual(sent.slice(-3).map(e => e.type), ["session.update", "session.update", "response.create"]);
peer.close();

// A stand-in SQL tag keeps these tests offline, including if an app .env exists.
process.env.DATABASE_URL = "postgres://unused.invalid/test";
const reads = [];
globalThis.__voxSql = async (strings, ...values) => {
  const query = strings.join("?");
  reads.push({ query, values });
  if (query.includes("conversation_messages")) return [{ role: "user", content: "Keep it brief. My name is Anna." }];
  if (query.includes("assistant_journal")) return [];
  return [{ style_notes: "Voice pace: slow", work_notes: "Owner-only details" }];
};
const { callerStyle } = await import("../src/lib/voice/caller-style.ts");
const { getStyleNotes, getJournal, getVoicePace, shouldLearn, learnStyle } = await import("../src/lib/assistant/style.ts");
const owner = { userId: "usr_a", workspaceId: "ws_a" };
assert.deepEqual(await callerStyle("ws_a", "bot_b", "unknown", "cv_a", []), {});
assert.equal(await getStyleNotes({ ...owner, supporting: true }), "");
assert.equal(reads.length, 0);
assert.deepEqual(await callerStyle("ws_a", "bot_b", "+263771234567", "cv_a", []), { length: "brief" });
assert.deepEqual(reads[0].values, ["ws_a", "bot_b", "+263771234567", "cv_a"]);
assert.match(reads[0].query, /c.workspace_id = \? and c.agent_id = \?/);
assert.match(reads[0].query, /m.author_type = 'customer'/);
assert.match(await getStyleNotes(owner), /Owner-only details/);
assert.equal(await getVoicePace(owner), "slow");
await getJournal(owner);
for (const read of reads.slice(1)) {
  assert.deepEqual(read.values.slice(0, 2), ["usr_a", "ws_a"]);
  assert.match(read.query, /user_id = \? and workspace_id = \?/);
}
assert.equal(shouldLearn([person("Please speak more slowly")]), true);
assert.equal(shouldLearn([person("Hello")]), false);
const savedFetch = globalThis.fetch;
try {
  const beforeLearning = reads.length;
  globalThis.fetch = async () => Response.json({ reply: "TALK:\nBrief answers.\nWORK:\n- none" });
  await learnStyle({ ...owner, supporting: true }, short);
  assert.equal(reads.length, beforeLearning);
  await learnStyle(owner, [person("Please speak faster")]);
  const write = reads.at(-1);
  assert.match(write.query, /insert into assistant_profiles/);
  assert.match(write.query, /where assistant_profiles.workspace_id = excluded.workspace_id/);
  assert.deepEqual(write.values.slice(0, 4), ["usr_a", "ws_a", "Voice pace: fast\nBrief answers.", "Owner-only details"]);
  globalThis.fetch = async () => Response.json({ reply: "unexpected model response" });
  await learnStyle(owner, short);
  assert.doesNotMatch(reads.at(-1).query, /insert into/);
} finally {
  globalThis.fetch = savedFetch;
}
const { Floor, LiveConversation } = await import("../src/lib/assistant/live-conversation.ts");
const { aside, guestName, invitesGuest, voiceOpening } = await import("../src/lib/assistant/voice-conversation.ts");
const intro = "Charlie, I'd like you to meet my client Maya. She runs a bakery.";
for (const x of [intro, "This is my client, Tari", "Charlie, meet Rose.", "I have a client here with me."]) {
  assert.equal(invitesGuest(x, "Charlie"), true, x);
}
for (const x of ["I meet my client tomorrow.", "Email my client.", "Meet my client next week", "Meet my deadlines", "This is my client's invoice"]) {
  assert.equal(invitesGuest(x, "Charlie"), false, x);
}
assert.equal(guestName(intro), "Maya");
assert.match(voiceOpening(true, intro, false), /Greet Maya by name/);
assert.equal(aside("Maya, do you like this?", "Maya", "Charlie"), true);
assert.equal(aside("Would you like more water?", "Maya", "Charlie"), true);
assert.equal(aside("Charlie, what would you ask Maya?", "Maya", "Charlie"), false);
assert.equal(quickInterjection("Wait! Stop talking."), "stop");
const floor = new Floor();
assert.equal(floor.sample(0, 0.2, 0.1).duck, false);
assert.equal(floor.sample(30, 0.19, 0.1).duck, false);
assert.equal(floor.sample(60, 0.17, 0.1).duck, true);
assert.equal(floor.sample(375, 0.2, 0).duck, true);
assert.equal(floor.sample(450, 0, 0).duck, true);
assert.equal(floor.sample(800, 0, 0).duck, false);
const liveSent = [], liveCaptions = [], requests = [];
const audio = { muted: false };
let finishWork;
const liveHooks = {
  turn: (role, text, id) => liveCaptions.push([role, text, id]),
  state(s) { assert.notEqual(s, "thinking"); }, cut() {},
  workspace: async text => { requests.push(text); return new Promise(resolve => { finishWork = resolve; }); },
};
const room = new LiveConversation(liveHooks, e => liveSent.push(e), audio, true, "Charlie", intro);
const caption = (delta, t, role = "input") => ({type: "session." + role + "_transcript.delta", delta, start_ms: t, end_ms: t + 200});
const delegate = id => ({ type: "session.delegation.created", delegation: { id, target: "client" } });
room.remember("Private memory");
room.receive(caption("Maya, do you", 0));
room.receive(caption(" want tea?", 200));
assert.equal(audio.muted, true);
room.receive(caption("Yes", 500, "output"));
assert.equal(liveCaptions.at(-1)[1], "Maya, do you want tea?");
room.receive(caption("Go on", 1300));
assert.equal(audio.muted, false);
room.receive(caption("Charlie, stop!", 2400));
assert.equal(audio.muted, true);
room.receive(caption("Charlie, show my invoices", 3900));
assert.equal(audio.muted, false);
room.receive(delegate("demo"));
room.receive(delegate("demo"));
assert.equal(liveSent.filter(e => e.delegation_id === "demo").length, 1);
assert.doesNotMatch(JSON.stringify(liveSent), /Private memory/);
assert.equal(requests.length, 0);
room.close();
const solo = new LiveConversation(liveHooks, e => liveSent.push(e), audio, false);
solo.receive(caption("Check my calendar", 0));
solo.receive(delegate("work"));
await new Promise(resolve => setTimeout(resolve, 330));
assert.deepEqual(requests, ["Check my calendar"]);
solo.receive(caption("Stop", 1300));
assert.equal(audio.muted, true);
finishWork("Stale result");
await new Promise(resolve => setImmediate(resolve));
assert.doesNotMatch(JSON.stringify(liveSent), /Stale result/);
solo.receive(caption("Actually, check tomorrow", 3200));
assert.equal(audio.muted, false);
solo.receive(delegate("new"));
await new Promise(resolve => setTimeout(resolve, 330));
finishWork("Two meetings");
await new Promise(resolve => setImmediate(resolve));
assert.equal(liveSent.at(-1).type, "session.commentary.append");
assert.equal(liveSent.at(-1).delegation_id, "new");
assert.equal(liveSent.at(-1).content, "Two meetings");
solo.close();

hooks.deregister();
console.log("conversation assertions passed");
