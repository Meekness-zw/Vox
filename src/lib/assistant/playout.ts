import { playThroughCallAudio } from "./echo-route";

export type PlayoutMode = "play" | "hold" | "drop";

/**
 * The live voice's speaker. "hold" pauses mid-sentence and keeps everything
 * that arrives, "play" carries on from the same word, "drop" discards it.
 */
export interface Playout {
  /** What is audible right now, for the echo check and the orb. */
  meter: AnalyserNode;
  attach: (stream: MediaStream) => void;
  set: (mode: PlayoutMode) => void;
  /** Discard what is waiting, except the newest `ms`. */
  keep: (ms: number) => void;
  close: () => void;
}

/** Null when the browser can't do it: the caller then mutes instead. */
export async function createPlayout(ctx: AudioContext, signal: AbortSignal): Promise<Playout | null> {
  if (!ctx.audioWorklet || typeof AudioWorkletNode === "undefined") return null;
  let release: (() => void) | null = null;
  let source: MediaStreamAudioSourceNode | undefined;
  try {
    await ctx.audioWorklet.addModule("/voice-playout.js");
    if (signal.aborted || ctx.state === "closed") return null;
    const node = new AudioWorkletNode(ctx, "voice-playout", { numberOfInputs: 1, numberOfOutputs: 1, channelCount: 1, channelCountMode: "explicit", outputChannelCount: [1] });
    const meter = ctx.createAnalyser();
    meter.fftSize = 1024;
    node.connect(meter);
    // As call audio, so the browser keeps it out of the microphone.
    release = await playThroughCallAudio(ctx, meter, signal);
    if (!release || signal.aborted) { release?.(); node.disconnect(); return null; }
    const resume = () => { if (ctx.state !== "running" && ctx.state !== "closed") void ctx.resume().catch(() => {}); };
    ctx.addEventListener("statechange", resume);
    let mode: PlayoutMode = "play";
    return {
      meter,
      attach(stream) {
        source?.disconnect();
        source = ctx.createMediaStreamSource(stream);
        source.connect(node);
      },
      set(next) {
        if (next === mode) return;
        mode = next;
        node.port.postMessage({ mode });
      },
      keep(ms) { node.port.postMessage({ keep: ms }); },
      close() {
        ctx.removeEventListener("statechange", resume);
        source?.disconnect();
        node.disconnect();
        meter.disconnect();
        release?.();
      },
    };
  } catch {
    release?.();
    return null;
  }
}
