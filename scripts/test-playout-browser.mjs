// Offline: pause the real audio worklet in Chrome and check no sound is lost.
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawn } from "node:child_process";
import { once } from "node:events";
import ts from "typescript";
const js = path => ts.transpileModule(readFileSync(path, "utf8"), { compilerOptions: { module: ts.ModuleKind.ESNext, target: ts.ScriptTarget.ES2022 } }).outputText;

async function run() {
  const { createPlayout } = await import(location.origin + "/playout.js");
  const wait = ms => new Promise(r => setTimeout(r, ms));
  // Each "word" is a steady level, so the recording shows which were played.
  const rate = 48000, words = 12, word = .3, space = .05;
  async function recordWith(pauses, dropAfter) {
    const ctx = new OfflineAudioContext(1, rate * 8, rate);
    await ctx.audioWorklet.addModule("/voice-playout.js");
    const buffer = ctx.createBuffer(1, rate * 8, rate), data = buffer.getChannelData(0);
    for (let w = 0; w < words; w++) data.fill((w + 1) / 20, w * (word + space) * rate, (w * (word + space) + word) * rate);
    const source = new AudioBufferSourceNode(ctx, { buffer });
    const node = new AudioWorkletNode(ctx, "voice-playout", { outputChannelCount: [1] });
    source.connect(node).connect(ctx.destination);
    source.start();
    const at = (t, message) => void ctx.suspend(t).then(async () => { node.port.postMessage(message); await wait(30); void ctx.resume(); });
    for (const [from, to] of pauses) { at(from, { mode: "hold" }); if (dropAfter !== undefined) at(to - .1, { keep: dropAfter }); at(to, { mode: "play" }); }
    const out = (await ctx.startRendering()).getChannelData(0);
    const heard = Array(words).fill(0);
    let silentInPause = true;
    for (let i = 0; i < out.length; i++) {
      const w = Math.round(out[i] * 20) - 1;
      if (w >= 0 && Math.abs(out[i] * 20 - w - 1) < .01) heard[w] += 1 / rate;
      for (const [from, to] of pauses) if (i > (from + .01) * rate && i < (to - .01) * rate && out[i] !== 0) silentInPause = false;
    }
    return { heard, silentInPause };
  }
  const plain = await recordWith([]), paused = await recordWith([[1.2, 1.9]]), twice = await recordWith([[.5, .9], [1.6, 2.4]]);
  const dropped = await recordWith([[1.2, 1.9]], 0);
  // And the live route, through the local call connection.
  const ctx = new AudioContext();
  await ctx.resume();
  const end = new AbortController();
  const live = await createPlayout(ctx, end.signal);
  let sound = 0, hush = 1;
  if (live) {
    const tone = new OscillatorNode(ctx, { frequency: 440 }), dest = ctx.createMediaStreamDestination();
    tone.connect(dest); tone.start();
    live.attach(dest.stream);
    const peak = () => { const b = new Float32Array(live.meter.fftSize); live.meter.getFloatTimeDomainData(b); return Math.max(...b.map(Math.abs)); };
    await wait(300); sound = peak();
    live.set("hold"); await wait(150); hush = peak();
    live.close();
  }
  return { plain, paused, twice, dropped, live: !!live, sound, hush };
}

const server = createServer((req, res) => {
  const body = { "/voice-playout.js": () => readFileSync("public/voice-playout.js", "utf8"),
    "/playout.js": () => js("src/lib/assistant/playout.ts").replace('"./echo-route"', '"/echo-route.js"'),
    "/echo-route.js": () => js("src/lib/assistant/echo-route.ts") }[req.url];
  res.writeHead(200, { "content-type": body ? "application/javascript" : "text/html" });
  res.end(body ? body() : "<!doctype html>");
});
server.listen(0, "127.0.0.1");
await once(server, "listening");
const profile = mkdtempSync(join(tmpdir(), "vox-playout-"));
const chrome = spawn(process.env.CHROME_PATH || (process.platform === "darwin" ? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" : "google-chrome"),
  ["--headless=new", "--no-first-run", "--remote-debugging-pipe", "--autoplay-policy=no-user-gesture-required", "--mute-audio", "--user-data-dir=" + profile],
  { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
let buffer = "", n = 0;
const pending = new Map();
chrome.stdio[4].on("data", chunk => {
  const frames = (buffer += chunk).split("\0");
  buffer = frames.pop();
  for (const frame of frames) { const msg = JSON.parse(frame); pending.get(msg.id)?.(msg); pending.delete(msg.id); }
});
const cdp = async (method, params, sessionId) => {
  const id = ++n, reply = new Promise(r => pending.set(id, r));
  chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
  const data = await reply;
  if (data.error) throw Error(data.error.message);
  return data.result;
};
const timeout = setTimeout(() => chrome.kill(), 60_000);
try {
  const { targetId } = await cdp("Target.createTarget", { url: "http://127.0.0.1:" + server.address().port });
  const { sessionId } = await cdp("Target.attachToTarget", { targetId, flatten: true });
  for (let ready = false; !ready; await new Promise(r => setTimeout(r, 50))) {
    const page = await cdp("Runtime.evaluate", { expression: "location.protocol === 'http:' && document.readyState === 'complete'", returnByValue: true }, sessionId);
    ready = page.result.value;
  }
  const { result, exceptionDetails } = await cdp("Runtime.evaluate", { expression: "(" + run + ")()", returnByValue: true, awaitPromise: true }, sessionId);
  if (exceptionDetails) throw Error(exceptionDetails.exception?.description || exceptionDetails.text);
  const r = result.value;
  console.log(JSON.stringify(r, (k, v) => typeof v === "number" ? Math.round(v * 1000) / 1000 : v));
  for (const name of ["plain", "paused", "twice"]) {
    assert.ok(r[name].heard.every(s => s >= .29), name + " lost part of a word");
    assert.ok(r[name].silentInPause, name + " made sound while paused");
  }
  assert.ok(r.dropped.heard.some(s => s < .05), "The old sentence was not dropped");
  assert.ok(r.live, "The live speaker route did not start");
  assert.ok(r.sound > .5 && r.hush < .001, "Live pause failed");
  console.log("Playout passed");
} finally {
  clearTimeout(timeout);
  server.close();
  chrome.kill();
  if (chrome.exitCode === null && chrome.signalCode === null) await once(chrome, "exit");
  rmSync(profile, { recursive: true, force: true, maxRetries: 3 });
}
