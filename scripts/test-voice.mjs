import assert from "node:assert/strict";
import { registerHooks } from "node:module";
const hooks = registerHooks({
  resolve(name, ctx, next) {
    if (name.startsWith(".") && !name.endsWith(".ts")) return next(name + ".ts", ctx);
    return next(name, ctx);
  },
});
const { Floor, LiveConversation } = await import("../src/lib/assistant/live-conversation.ts");
const { RealtimeDrop } = await import("../src/lib/assistant/realtime.ts");
const release = [];
for (const ms of [100, 500, 1000, 3000, 6000, 10000, 30000]) {
  for (const ongoing of [false, true]) {
    const floor = new Floor();
    let i = 0, first;
    for (; i * 30 < ms; i++) if (floor.sample(i * 30, .04, .04).duck) first ??= i * 30;
    const last = (i - 1) * 30;
    while (floor.sample(i * 30, 0, ongoing ? .04 : 0).duck && i < 3000) i++;
    assert.equal(first, 60);
    release.push(i * 30 - last);
  }
}
console.log("Release after speech (ms, with and without continuing output)", release);
assert.ok(release.every(ms => ms >= 350 && ms <= 380));
assert.equal(new Set(release).size, 1);


const { ConversationController, isEndCommand, voiceAction } = await import("../src/lib/assistant/conversation-controller.ts");
const { completion, turnDelay, quickInterjection, correctionHint, eagerness, fillerOnly } = await import("../src/lib/voice/turn-taking.ts");
const { aside, voiceInstructions, voiceOpening, guestName } = await import("../src/lib/assistant/voice-conversation.ts");
const { LiveVoice, phraseEnd, spokenText } = await import("../src/lib/assistant/live-voice.ts");
const { Ears } = await import("../src/lib/assistant/ears.ts");
const wait = ms => new Promise(r => setTimeout(r, ms));
const ends = ["End chat.", "End the chat.", "End this chat.", "End conversation.", "End the conversation.",
  "Close chat.", "Close the chat.", "Close the Drop.", "Stop the conversation.", "Disconnect.",
  "You can disconnect now.", "That's all, goodbye.", "We're done here.", "Vox, please end chat.", "Close this session please!"];
for (const text of ends) {
  assert.equal(voiceAction({ text, name: "Vox", final: true, source: "user" }), "end_conversation", text);
  for (const source of ["assistant", "tool"]) assert.equal(voiceAction({ text, final: true, source }), undefined);
  assert.equal(voiceAction({ text, final: false, source: "user" }), undefined);
  assert.equal(voiceAction({ text, final: true, uncertain: true, source: "user" }), undefined);
  assert.equal(voiceAction({ text, final: true, echo: "You said " + text, source: "user" }), undefined);
}
for (const text of ["Stop", "Wait", "What happens when I say end chat?", "Can you explain the end chat feature?",
  "Don't end the chat.", "I didn't say end chat.", "Make sure the end chat button works.",
  "When I say end chat later, close the conversation.", "Why doesn't the end chat command work?", '"End chat"',
  "“End chat.”", "End chat?", "End chat with the client later", "Tell me how to disconnect", "Stop talking."]) {
  assert.equal(isEndCommand(text, "Vox"), false, text);
}
const backchannels = ["Mm-hmm", "Yeah", "Right", "Okay", "Exactly", "I see", "Sure", "Go on", "Carry on", "Absolutely", "Ehe"];
for (const cue of backchannels) assert.equal(quickInterjection(cue), "resume", cue);
const stops = ["Wait", "Stop", "S-stop", "St-st-stop!", "Stop stop!", "Okay, wait.", "No.", "Hold on.",
  "Can I say something?", "That's not what I meant.", "Let me explain", "Hold on, give me a moment.", "Chimbomira"];
for (const cue of stops) assert.equal(quickInterjection(cue), "stop", cue);
for (const cue of ["Yeah, but…", "Actually...", "No, no, don't send it"]) assert.notEqual(quickInterjection(cue), "resume");
const hesitant = ["Um...", "Uh...", "Er...", "Like...", "You know...", "How do I put this...", "What do you call it...",
  "The thing is...", "Basically...", "And then...", "Because...", "So what I want is...", "I, I, I...",
  "To, to, to...", "Sorry, what I meant was...", "I was trying to", "I want you to create", "I, I, I wanted to ask... um",
  "Can you, can you, can you", "I was, I was saying that the client...", "NdInoda", "b-b-", "let me think"];
for (const cue of hesitant) assert.ok(turnDelay(cue) >= 1500, cue);
assert.ok(turnDelay("How do I, how do I put this...") >= 3000);
assert.equal(completion("What's today’s revenue? Um..."), "complete");
for (const cue of ["Very, very expensive", "One one zero", "Can you, can you, can you check my revenue?", "To, to, to make the business more profitable."]) {
  assert.equal(completion(cue), "complete", cue);
  assert.equal(fillerOnly(cue), false);
}
assert.equal(turnDelay("Price?"), 520);
assert.deepEqual(["fast","natural","patient"].map(eagerness), ["high","auto","low"]);
assert.ok(turnDelay("I need a", "fast") < turnDelay("I need a", "patient"));
for (const [original, latest] of [
  ["Show me March's revenue... sorry, February.", "February"],
  ["Send it to John... no, James.", "James"],
  ["Book it for Tuesday, actually make that Thursday.", "Thursday"],
  ["Create an invoice for five hundred... no, fifty dollars.", "fifty dollars"],
  ["Send it to Sarah, actually no, send it to Tendai.", "Tendai"],
  ["Monday... no Tuesday... actually Wednesday afternoon.", "Wednesday afternoon"],
]) assert.ok(correctionHint(original).includes(latest), original);
assert.ok(aside("John, please close the door.", "", "Vox"));
assert.ok(aside("John, can you pass me that file?", "", "Vox"));
assert.ok(!aside("Vox, can you check that file for me?", "", "Vox"));
assert.equal(guestName("Meet my client... her name is Sarah"), "Sarah");
assert.match(voiceOpening(true, "Meet my client... her name is Sarah", false), /Greet Sarah/);
assert.doesNotMatch(voiceInstructions("Vox", true, false), /rare quiet listening cue/);
assert.match(voiceInstructions("Vox", true, false), /Listen silently/);
for (const demo of [true, false]) {
  const prompt = voiceInstructions("Custom name", demo);
  for (const term of ["Custom name", "joke", "serious concern", "Shona", "stutter", "Never complete", "end chat", "mm-hmm"]) assert.ok(prompt.includes(term), term);
  if (demo) { assert.doesNotMatch(prompt, /ask_workspace/); assert.match(prompt, /No private memory/); }
}
// Timed acoustic fixtures. Randomize the position of the first 30 ms poll.
const delays = [];
for (let offset = 0; offset < 30; offset++) {
  const detector = new Floor();
  for (let i = 0; i < 60; i++) assert.equal(detector.sample(i * 30, .003 + (i % 3) * .0005, 0).duck, false);
  for (let i = 0; i < 8; i++) {
    const ms = offset + i * 30;
    if (detector.sample(1800 + ms, .013, .032).duck) { delays.push(ms); break; }
  }
}
assert.equal(delays.length, 30);
assert.ok(delays.at(-1) < 100);
for (const scenario of ["keyboard", "short cough", "speaker leak", "correlated echo", "room"]) {
  const floor = new Floor();
  for (let i = 0; i < 200; i++) {
    const input = scenario === "keyboard" && i % 6 === 0 ? .07 : scenario === "short cough" && i < 2 ? .1 :
      scenario === "correlated echo" ? .05 : scenario === "speaker leak" ? .009 : .004;
    assert.equal(floor.sample(i * 30, input, .06, scenario === "correlated echo").duck, false, scenario);
  }
}
const metrics = [];
const flow = new ConversationController(e => metrics.push(e));
assert.ok(flow.start());
const owner = flow.session;
const rev = flow.revise("r", "Monday");
const next = flow.revise("r", "Monday, no Tuesday");
assert.equal(flow.current(rev), false);
assert.equal(flow.commit(rev), false);
assert.equal(flow.commit(next), true);
assert.equal(flow.commit(next), false);
assert.ok(Object.isFrozen(next));
assert.equal(rev.text, "Monday");
const serial = flow.response;
flow.invalidate();
assert.equal(flow.owns(owner, serial), false);
flow.later(() => assert.fail("late session timer"), 10);
let ended = 0;
flow.end(() => { ended++; assert.equal(flow.owns(owner), false); });
flow.end(() => ended++);
assert.equal(ended, 1);
assert.equal(flow.state, "inactive");
assert.equal(flow.current(flow.revise("late", "late")), false);
assert.equal(flow.active, false);
flow.start("patient");
assert.equal(flow.owns(owner), false);
assert.doesNotMatch(JSON.stringify(metrics), /Monday|Tuesday/);
assert.ok(metrics.every((e,i) => !i || metrics[i-1].at <= e.at));
flow.end(() => {});
function fixture() {
  const flow = new ConversationController(() => {});
  flow.start();
  const turns = [], guest = [], work = [], sent = [], audio = { muted: false };
  const events = {
    flow, idle() {}, fallback: assert.fail, state() {}, ready() {}, cut: () => flow.invalidate(),
    turn: (role, text, id, partial) => { if (!partial) turns.push({ role, text, id }); },
    workspace: async text => { work.push(text); return "done"; },
    guest: (stage, text) => guest.push([stage, text]),
  };
  const live = new LiveConversation(events, e => sent.push(e), audio, false, "Vox");
  const say = (delta, t, role = "input") => live.receive({ type: "session." + role + "_transcript.delta", delta, start_ms: t, end_ms: t + 100 });
  const delegate = id => live.receive({type: "session.delegation.created", delegation: { id, target: "client" }});
  return { flow, live, events, say, delegate, turns, guest, work, sent, audio };
}
await Promise.all([
  ...[["Meet my client", " tomorrow.", "reject"], ["This is my client", "'s invoice.", "reject"],
      ["Vox, I'd like you to meet my client", " her name is Sarah", "accept"]].map(async ([first, rest, result]) => {
    const f = fixture();
    f.say(first, 0);
    assert.equal(f.audio.muted, true);
    f.delegate("pending");
    f.say("Private result", 120, "output");
    f.say(rest, result === "accept" ? 1700 : 220);
    assert.equal(f.turns.length, 0);
    await wait(2320);
    assert.deepEqual(f.guest.map(e => e[0]), ["pending", result]);
    if (result === "reject") {
      assert.equal(f.audio.muted, false);
      assert.equal(f.turns.at(-1).text, first + rest);
      assert.deepEqual(f.work, [first + rest]);
    } else assert.equal(f.work.length, 0);
    f.live.close();
  }),
  (async () => {
    const f = fixture();
    f.say("I want you to create", 0);
    f.delegate("invoice");
    await wait(1500);
    assert.equal(f.work.length, 0);
    assert.equal(f.audio.muted, true);
    f.say(" an invoice for James.", 1610);
    f.delegate("invoice");
    await wait(730);
    assert.deepEqual(f.work, ["I want you to create an invoice for James."]);
    assert.equal(f.turns.length, 1);
    f.live.close();
  })(),
  (async () => {
    const f = fixture();
    f.say("Check Monday", 0);
    let resolve;
    f.events.workspace = () => new Promise(done => { resolve = done; });
    f.delegate("first");
    await wait(360);
    f.say(", no Tuesday", 380);
    f.say(", actually Wednesday afternoon", 560);
    resolve("stale result");
    await wait(10);
    assert.doesNotMatch(JSON.stringify(f.sent), /stale result/);
    f.live.close();
    f.say("after close", 1800);
    assert.equal(f.turns.length, 0);
  })(),
]);
// Cut-ins over a pausable speaker: a noise or someone else's conversation
// resumes the same sentence. Words for the assistant drop it.
{
  const overlapped = ({ said, speechMs = 120, yields, replies }) => {
    const f = fixture(), calls = [], clock = performance.now;
    let now = 10_000;
    performance.now = () => now;
    try {
      f.live.playout = { set: mode => { if (calls.at(-1) !== mode) calls.push(mode); }, keep: ms => calls.push("keep " + ms), close() {} };
      const tick = (duck, incoming) => { now += 30; f.live.weigh(now, duck, incoming); f.live.duck = duck; f.live.syncSpeaker(); };
      for (let i = 0; i < 20; i++) tick(false, .05);
      const start = now, speechEnd = start + speechMs + 350;
      let resumedAt = 0, told = false;
      while (now < start + speechMs + 3200) {
        const t = now - start;
        if (said && !told && t > Math.min(200, speechMs)) { told = true; f.say(said, 1000); }
        tick(now < speechEnd, (yields && t > 300 && !(replies && t > replies)) ? 0 : .05);
        if (!resumedAt && calls.at(-1) === "play" && calls.includes("hold")) resumedAt = now - speechEnd;
      }
      return { calls: [...calls], resumedAt, sent: f.sent.map(e => e.content ?? "") };
    } finally { performance.now = clock; f.live.close(); }
  };
  const noise = overlapped({});
  assert.deepEqual(noise.calls, ["play", "hold", "play"]);
  assert.ok(noise.resumedAt <= 60, "A noise resumes straight away " + noise.resumedAt);
  assert.deepEqual(overlapped({ said: "John, please close the door.", speechMs: 1200 }).calls, ["play", "hold", "play"]);
  assert.deepEqual(overlapped({ said: "Mm-hmm" }).calls, ["play", "hold", "play"]);
  const real = overlapped({ said: "What about the March invoices?", speechMs: 1200, yields: true, replies: 1400 });
  assert.equal(real.calls[1], "hold");
  assert.match(real.calls[2], /^keep \d+$/);
  assert.equal(real.calls.at(-1), "play");
  const stop = overlapped({ said: "Stop.", speechMs: 400, yields: true });
  assert.equal(stop.calls.at(-1), "drop");
  assert.ok(overlapped({ yields: true }).sent.some(t => /carry on from that exact point/.test(t)));
  assert.ok(!real.sent.some(t => /carry on from that exact point/.test(t)));
}
const interrupted = fixture();
interrupted.say("Meet my client", 0);
interrupted.say("Stop.", 1500);
assert.equal(interrupted.guest.at(-1)[0], "reject");
interrupted.live.close();
const rt = new RealtimeDrop(interrupted.events);
let messages = 0;
rt.channel = { readyState: "open", send() { messages++; }, close() {} };
rt.close();
rt.receive({ type: "response.created", response: { id: "late" } });
rt.receive({ type: "output_audio_buffer.started", response_id: "late" });
assert.equal(messages, 0);
// Realtime transcription can lag function generation. Hold the request
// until the matching user item completes, then reject stale and duplicate IDs.
const delayed = fixture();
const stream = new RealtimeDrop(delayed.events);
const sent = [];
stream.channel = { readyState: "open", send: raw => sent.push(JSON.parse(raw)), close() {} };
stream.speaker = { muted: false, pause() {} };
const begin = item_id => stream.receive({ type: "input_audio_buffer.speech_started", item_id });
const commit = (item_id, transcript) => stream.receive({ type: "conversation.item.input_audio_transcription.completed", item_id, transcript });
const answer = id => stream.receive({ type: "response.created", response: { id } });
begin("first");
answer("lookup");
stream.receive({ type: "response.done", response: { id: "lookup", status: "completed", output: [
  { type: "function_call", name: "ask_workspace", arguments: JSON.stringify({ request: "Uncorrected March" }), call_id: "lookup" },
] } });
assert.equal(delayed.work.length, 0);
commit("first", "Check March, sorry February.");
commit("first", "Duplicate");
await new Promise(r => setImmediate(r));
assert.deepEqual(delayed.work, ["Check March, sorry February."]);
answer("reading");
stream.receive({ type: "output_audio_buffer.started", response_id: "reading" });
begin("ack");
commit("ack", "Mm-hmm.");
assert.equal(sent.at(-1).response.tool_choice, "none");
stream.receive({ type: "output_audio_buffer.started", response_id: "reading" });
assert.equal(stream.speaker.muted, true);
begin("intro");
stream.receive({ type: "conversation.item.input_audio_transcription.delta", item_id: "intro", delta: "This is my client" });
assert.equal(delayed.guest.at(-1)[0], "pending");
assert.equal(stream.speaker.muted, true);
commit("intro", "This is my client's invoice.");
assert.equal(delayed.guest.at(-1)[0], "reject");
commit("first", "End chat");
assert.ok(!delayed.turns.some(t => t.text === "End chat"));
stream.close();
delayed.live.close();
const heard = [];
const ears = new Ears({ voice() {}, partial() {}, failed: assert.fail, heard: e => heard.push(e.text) });
for (const text of ["I, I, I wanted to ask... um", "can you check my sales?"]) {
  ears.message(JSON.stringify({ message_type: "committed_transcript_with_timestamps", text }));
}
assert.deepEqual(heard, ["I, I, I wanted to ask... um can you check my sales?"]);
ears.stop();
assert.equal(phraseEnd("Call Dr. "), -1);
assert.equal(phraseEnd("The amount is 2.50"), -1);
assert.ok(phraseEnd("Call Dr. Moyo. Then follow up.") > 8);
assert.equal(spokenText("**Total** $2,450.50 on 2026-12-14."), "Total 2450 dollars and 50 cents on 14 December 2026.");
assert.doesNotMatch(spokenText("See [it](https://example.com) https://example.com"), /https/);
const socket = globalThis.WebSocket;
try {
  let stopped = 0, started = 0;
  globalThis.WebSocket = class {
    static OPEN = 1; readyState = 1;
    send() {} close() { this.closed = true; }
  };
  const voice = new LiveVoice({
    currentTime: 0,
    createBuffer: () => ({ duration: .05, getChannelData: () => new Float32Array(1) }),
    createBufferSource: () => ({ connect() {}, start() { started++; }, stop() { stopped++; }, disconnect() {} }),
  }, {}, { voiceId: "mock", token: "test", model: "eleven_flash_v2_5" }, { start() {}, fail: assert.fail });
  const receive = voice.ws.onmessage;
  receive({ data: '{"audio":"AAA="}' });
  receive({ data: '{"audio":"AAA="}' });
  voice.stop();
  receive({ data: '{"audio":"AAA="}' });
  await voice.done;
  assert.equal(started, 2);
  assert.equal(stopped, 2);
  assert.equal(voice.sources.size, 0);
  assert.ok(voice.ws.closed);
} finally { globalThis.WebSocket = socket; }
hooks.deregister();
console.log({ commands: ends.length, backchannels: backchannels.length, stops: stops.length, hesitation: hesitant.length,
  syntheticOnsetMs: { n: delays.length, median: (delays[14] + delays[15]) / 2, p95: delays[28] } });
