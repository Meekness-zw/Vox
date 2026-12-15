/**
 * Plays the assistant's live voice through a short delay line, so it can be
 * paused and picked up again without losing a word. The call keeps streaming
 * while someone makes a noise; that speech waits here instead of being muted.
 *
 * Modes: "play", "hold" (stop talking, keep what arrives), "drop" (throw away).
 */
class VoicePlayout extends AudioWorkletProcessor {
  constructor() {
    super();
    this.size = Math.ceil(sampleRate * 30);
    this.ring = new Float32Array(this.size);
    this.write = 0;
    this.read = 0;
    this.mode = "play";
    this.gain = 1;
    this.quiet = 0; // silent samples played in a row
    this.gap = 0; // where the last short silence was, to restart on a whole word
    this.port.onmessage = ({ data }) => {
      if (data.mode) this.change(data.mode);
      // The old sentence is no longer wanted: keep only the newest part.
      if (data.keep !== undefined) {
        this.read = Math.max(this.read, this.write - Math.round((data.keep / 1000) * sampleRate));
        this.gap = this.read;
      }
    };
  }

  change(mode) {
    if (mode === this.mode) return;
    if (mode === "play" && this.mode === "hold") {
      // Step back to the start of the word it was in the middle of, or a
      // fraction of a second if there was no recent break between words.
      const recent = this.read - this.gap <= sampleRate * 0.7;
      const back = recent ? this.gap : this.read - Math.round(sampleRate * 0.2);
      this.read = Math.max(0, back, this.floor || 0, this.write - this.size + 1024);
      this.quiet = 0;
    }
    this.mode = mode;
  }

  silent(at, length) {
    if (at + length > this.write) return false;
    let sum = 0;
    for (let i = 0; i < length; i++) sum += Math.abs(this.ring[(at + i) % this.size]);
    return sum / length < 0.0025;
  }

  process(inputs, outputs) {
    const input = inputs[0][0];
    const out = outputs[0][0];
    const n = out.length;
    for (let i = 0; i < n; i++) this.ring[(this.write + i) % this.size] = input ? input[i] : 0;
    this.write += n;
    if (this.write - this.read > this.size - 1024) this.read = this.write - this.size + 1024;

    if (this.mode === "drop") {
      this.read = this.floor = this.gap = this.write;
      this.gain = 0;
      return true;
    }
    const target = this.mode === "play" ? 1 : 0;
    if (!target && this.gain === 0) return true;

    // Catch up after a pause by shortening silences, never the words.
    while (target && this.quiet > sampleRate * 0.12 && this.write - this.read >= n * 2 && this.silent(this.read, n)) this.read += n;
    if (this.silent(this.read, n)) {
      this.quiet += n;
      if (this.quiet >= sampleRate * 0.015) this.gap = this.read;
    } else this.quiet = 0;

    for (let i = 0; i < n; i++) {
      out[i] = this.ring[(this.read + i) % this.size] * (this.gain + ((target - this.gain) * (i + 1)) / n);
    }
    for (let c = 1; c < outputs[0].length; c++) outputs[0][c].set(out);
    this.read += n;
    this.gain = target;
    return true;
  }
}
registerProcessor("voice-playout", VoicePlayout);
