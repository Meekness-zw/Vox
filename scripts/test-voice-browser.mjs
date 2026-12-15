// Offline integration. Exercise the rendered production React component with
// real Web Audio tracks, synthetic provider events and no external requests.
import { spawn } from "node:child_process";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { once } from "node:events";
import ts from "typescript";
const require = createRequire(import.meta.url);
const modules = {};
for (const [id, pkg, file] of [
  ["react", "react", "react"], ["react/jsx-runtime", "react", "react-jsx-runtime"],
  ["react-dom", "react-dom", "react-dom"], ["react-dom/client", "react-dom", "react-dom-client"],
  ["scheduler", "scheduler", "scheduler"],
]) {
  modules[id] = readFileSync(join(dirname(require.resolve(pkg)), "cjs", file + ".production.js"), "utf8");
}
const sources = [
  "components/dashboard/assistant-orb.tsx", "lib/voice/turn-taking.ts", "lib/conversation-style.ts",
  ...["conversation-controller", "client-auth", "voice-conversation", "live-conversation", "realtime",
    "echo-route", "playout", "live-voice", "ears"].map(s => "lib/assistant/" + s + ".ts"),
];
for (const path of sources) {
  modules[path.split("/").pop().split(".")[0]] = ts.transpileModule(readFileSync("src/" + path, "utf8"), {
    fileName: path, compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, target: ts.ScriptTarget.ES2022 },
  }).outputText;
}

async function run() {
  const cache = {
    navigation: { usePathname: () => "/", useRouter: () => ({ push() {} }) },
    link: () => null, "particle-orb": { ParticleOrb: () => null }, "lucide-react": new Proxy({}, { get: () => () => null }),
    utils: { cn: (...values) => values.filter(Boolean).join(" ") },
    "drop-style": {
      useDropStyle: () => [{ side: "right", voiceId: "" }, () => {}], useSharedVoice: () => "",
      dropSizes: () => [52, 76], dropVars: () => ({}), dropGlow: () => ({}),
    },
  };
  function load(path) {
    const id = window.sources[path] ? path : path.split("/").pop();
    if (!cache[id]) {
      if (!window.sources[id]) throw Error("Missing browser test module " + path);
      const record = { exports: {} };
      cache[id] = record.exports;
      new Function("module", "exports", "require", window.sources[id])(record, record.exports, load);
      cache[id] = record.exports;
    }
    return cache[id];
  }
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const assert = (value, message) => { if (!value) throw Error(message); };
  const until = async (check, message, limit = 4000) => {
    const start = performance.now();
    while (!check()) {
      if (performance.now() - start > limit) throw Error(message + " " + document.body.innerText.slice(-120));
      await wait(15);
    }
  };
  const events = [], tracks = [], peers = [], audio = [], tests = [], errors = [];
  let protocol = "live", work, late, requests = 0, confirms = 0, recognition, speaking = false;
  addEventListener("vox:voice-timing", e => events.push(e.detail));
  addEventListener("error", e => errors.push(e.message));
  addEventListener("unhandledrejection", e => errors.push(String(e.reason)));
  const ctx = new AudioContext();
  const tone = frequency => {
    const dest = ctx.createMediaStreamDestination();
    const oscillator = ctx.createOscillator(), gain = ctx.createGain();
    oscillator.frequency.value = frequency;
    gain.gain.value = 0;
    oscillator.connect(gain).connect(dest);
    oscillator.start();
    return { stream: dest.stream, gain: gain.gain };
  };
  let mic;
  navigator.mediaDevices.getUserMedia = async () => {
    mic = tone(330);
    tracks.push(...mic.stream.getTracks());
    return mic.stream;
  };
  window.Audio = class extends Audio { constructor() { super(); audio.push(this); } };
  window.RTCPeerConnection = class {
    constructor() { peers.push(this); this.output = tone(550); }
    addTrack() {}
    createDataChannel() {
      this.channel = { readyState: "connecting", send() {}, close() { this.readyState = "closed"; } };
      return this.channel;
    }
    async createOffer() { return { sdp: "v=0\r\nm=audio" }; }
    async setLocalDescription() {}
    async setRemoteDescription() {
      this.ontrack({ streams: [this.output.stream] });
      this.channel.readyState = "open";
      this.channel.onopen();
      if (protocol === "live") this.emit({ type: "session.started" });
    }
    emit(event) { this.channel.onmessage?.({ data: JSON.stringify(event) }); }
    close() { this.closed = true; this.output.stream.getTracks().forEach(t => t.stop()); }
  };
  window.fetch = async (url, init) => {
    const data = JSON.parse(init?.body || "{}");
    if (url === "/api/assistant/realtime") {
      requests++;
      if (protocol === "pending") await new Promise(r => { late = r; });
      return new Response("v=0 fake", { headers: { "x-vox-protocol": protocol === "early" ? "live" : protocol } });
    }
    if (url === "/api/assistant/jobs") return Response.json({ finished: [], running: [] });
    if (data.confirm) confirms++;
    if (url === "/api/assistant" && data.messages && !data.reflect) {
      await new Promise(r => { work = r; });
      return new Response(JSON.stringify({ type: "text", delta: "Obsolete answer" }));
    }
    return new Response("", { status: url === "/api/tts" ? 501 : 503 });
  };
  const React = load("react"), root = load("react-dom/client").createRoot(document.querySelector("#root"));
  const { AssistantOrb } = load("assistant-orb");
  root.render(React.createElement(AssistantOrb, { firstName: "Test", assistantName: "Vox", mode: "client" }));
  const open = () => document.querySelector('[aria-label="Talk to Vox"]');
  const close = () => document.querySelector('[aria-label="End the conversation"]');
  const start = async (p = "live") => {
    protocol = p;
    await until(open, "Missing opener");
    const index = events.length;
    open().click();
    await until(close, "Drop did not expand");
    if (p === "pending" || p === "backup") return;
    if (p === "early") {
      await until(() => peers.at(-1)?.channel?.readyState === "open", "No data channel");
      return peers.at(-1);
    }
    const name = p === "live" ? "Live" : "Realtime";
    await until(() => events.slice(index).some(e => e.event === "connected" && e.protocol === name), "Missing attribution " + p);
    return peers.at(-1);
  };
  const collapsed = async label => {
    await until(open, label + " failed to collapse");
    assert(!close() && tracks.every(t => t.readyState === "ended"), label + " leaked a microphone");
    assert(peers.every(p => p.closed && p.channel?.readyState === "closed"), label + " leaked a peer");
    assert(audio.every(a => a.paused && !a.srcObject), label + " leaked a speaker");
    assert(!speaking && !recognition?.active, label + " leaked the browser listener or speech");
    tests.push(label);
  };
  const live = (p, delta, t = 0, role = "input") => p.emit({
    type: "session." + role + "_transcript.delta", delta, start_ms: t, end_ms: t + 180,
  });
  const rt = (p, transcript, id = "user") => {
    p.emit({ type: "input_audio_buffer.speech_started", item_id: id });
    p.emit({ type: "input_audio_buffer.speech_stopped", item_id: id });
    p.emit({ type: "conversation.item.input_audio_transcription.completed", item_id: id, transcript });
  };
  const matched = {};
  for (const mode of ["live", "realtime"]) {
    const p = await start(mode);
    const player = audio.at(-1);
    p.output.gain.value = .07;
    if (mode === "realtime") {
      p.emit({ type: "response.created", response: { id: "answer" } });
      p.emit({ type: "output_audio_buffer.started", response_id: "answer" });
    }
    await wait(250);
    const samples = [];
    for (let i = 0; i < 10; i++) {
      assert(!player.muted, "Unwanted mute before matched trial");
      const startAt = performance.now();
      mic.gain.value = .09;
      await until(() => player.muted, "No gate on " + mode, 1000);
      samples.push(Math.round(performance.now() - startAt));
      mic.gain.value = 0;
      await until(() => !player.muted, mode + " gate stuck", 1100);
      await wait((i * 13) % 31);
    }
    samples.sort((a,b) => a - b);
    matched[mode] = { n: samples.length, median: (samples[4] + samples[5]) / 2, p95: samples.at(-1) };
    close().click();
    await collapsed(mode + " matched local gate");
  }
  let peer = await start("early");
  live(peer, "End chat");
  await collapsed("Live caption before readiness");
  peer = await start();
  live(peer, "End chat");
  live(peer, " later when I'm done", 200);
  await wait(850);
  assert(close(), "Provisional command executed");
  live(peer, "End chat.", 2000);
  await collapsed("Live listening and negated partial");
  peer = await start();
  peer.output.gain.value = .07;
  live(peer, "Here is the answer", 0, "output");
  await wait(300);
  const before = performance.now();
  mic.gain.value = .09;
  await until(() => audio.at(-1).muted, "No local suppression", 950);
  const suppression = Math.round(performance.now() - before);
  mic.gain.value = 0;
  live(peer, "Close the Drop.", 2000);
  await collapsed("Live speaking");
  peer = await start();
  live(peer, "Check my revenue.");
  peer.emit({ type: "session.delegation.created", delegation: { id: "test", target: "client" } });
  await until(() => work, "Workspace never received request");
  live(peer, "End chat", 1800);
  await collapsed("Live tool lookup");
  work();
  await wait(150);
  assert(open(), "Late tool reply reopened the Drop");
  peer = await start("realtime");
  peer.emit({ type: "response.created", response: { id: "generating" } });
  rt(peer, "End the chat.");
  await collapsed("Realtime generation");
  peer = await start("realtime");
  const delayed = peer.channel.onmessage;
  peer.connectionState = "disconnected";
  peer.onconnectionstatechange();
  rt(peer, "Disconnect.");
  rt(peer, "Disconnect.");
  delayed({ data: JSON.stringify({ type: "output_audio_buffer.started", response_id: "old" }) });
  await collapsed("Realtime disconnect grace, duplicate and late events");
  peer = await start("realtime");
  rt(peer, "What happens when I say end chat?");
  rt(peer, "Don't end the chat.", "negative");
  assert(close(), "Question or negation closed session");
  const button = close();
  rt(peer, "End chat", "close");
  button.click();
  await collapsed("Simultaneous manual and voice close");
  await start("pending");
  await until(() => late, "No initialization");
  close().click();
  late();
  await collapsed("Manual close during pending negotiation");
  peer = await start();
  live(peer, "Meet my client");
  live(peer, " tomorrow at ten.", 210);
  await wait(2200);
  assert(!audio.at(-1).muted && !peer.closed, "False introduction remained muted");
  live(peer, "Vox, I'd like you to meet my client", 2800);
  await wait(1100);
  live(peer, " her name is Sarah", 4350);
  await until(() => peer.closed && peers.at(-1) !== peer && document.body.innerText.includes("Demo"), "No demo transition");
  await until(() => peers.at(-1).channel?.onmessage && document.body.innerText.includes("Live"), "Demo did not connect");
  live(peers.at(-1), "End chat");
  await collapsed("Guest demo after false introduction");
  window.RTCPeerConnection = undefined;
  window.SpeechRecognition = class {
    start() { recognition = Object.assign(this, { active: true }); }
    abort() { this.active = false; }
  };
  Object.defineProperty(window, "speechSynthesis", { value: {
    getVoices: () => [], speak() { speaking = true; }, cancel() { speaking = false; }, pause() {}, resume() {},
  } });
  await start("backup");
  await until(() => recognition?.active && speaking, "No browser fallback");
  recognition.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: "End chat" } }] });
  await collapsed("Browser fallback synthesis");
  const count = requests, last = events.length;
  const idle = performance.now();
  await wait(60_100);
  const observed = performance.now() - idle;
  assert(open() && requests === count && !events.slice(last).some(e => e.event === "connected"), "Unexpected reconnection");
  await collapsed("60 seconds inactive");
  await start("backup");
  await until(() => recognition?.active, "Fresh session could not listen");
  close().click();
  await collapsed("Reopen after termination");
  assert(confirms === 0, "Unexpected business confirmation");
  assert(!errors.length, errors.join("; "));
  root.unmount();
  await ctx.close();
  return { tests, matched, suppression, observed, confirms, tracks: tracks.length, offers: requests };
}

const server = createServer((req, res) => {
  if (req.url === "/test.js") {
    res.writeHead(200, { "content-type": "application/javascript" });
    res.end("window.sources=" + JSON.stringify(modules) + ";window.result=(" + run.toString() + ")();");
  } else res.end('<!doctype html><meta charset="utf-8"><div id="root"></div><script src="/test.js"></script>');
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const profile = mkdtempSync(join(tmpdir(), "vox-browser-"));
const chrome = spawn(process.env.CHROME_PATH || (process.platform === "darwin"
  ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome"),
["--headless=new", "--no-first-run", "--disable-background-networking", "--no-default-browser-check",
  "--disable-background-timer-throttling", "--disable-renderer-backgrounding",
  "--remote-debugging-pipe", "--autoplay-policy=no-user-gesture-required", "--mute-audio", "--user-data-dir=" + profile],
{ stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
let buffer = "", n = 0;
chrome.on("exit", code => {
  for (const resolve of pending.values()) resolve({error: { message: "Chrome exited: " + code }});
});
const pending = new Map();
chrome.stdio[4].on("data", chunk => {
  buffer += chunk;
  const frames = buffer.split("\0");
  buffer = frames.pop();
  for (const frame of frames) {
    const msg = JSON.parse(frame);
    pending.get(msg.id)?.(msg);
    pending.delete(msg.id);
  }
});
async function cdp(method, params = {}, sessionId) {
  if (chrome.exitCode !== null || chrome.signalCode !== null) throw Error("Browser terminated");
  const id = ++n;
  const response = new Promise(resolve => pending.set(id, resolve));
  chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
  const data = await response;
  if (data.error) throw Error(data.error.message);
  return data.result;
}
const timeout = setTimeout(() => chrome.kill(), 145_000);
try {
  const { targetId } = await cdp("Target.createTarget", { url: "http://127.0.0.1:" + server.address().port });
  const { sessionId } = await cdp("Target.attachToTarget", { targetId, flatten: true });
  let result;
  console.log("Running offline Drop in Chrome");
  do {
    await new Promise(r => setTimeout(r, 100));
    result = await cdp("Runtime.evaluate", { expression: "window.result", returnByValue: true, awaitPromise: true }, sessionId);
  } while (!result.exceptionDetails && result.result.type === "undefined");
  if (result.exceptionDetails) throw Error(result.exceptionDetails.exception?.description || result.exceptionDetails.text);
  console.log(result.result.value);
} finally {
  clearTimeout(timeout);
  server.close();
  chrome.kill();
  if (chrome.exitCode === null && chrome.signalCode === null) await once(chrome, "exit");
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
