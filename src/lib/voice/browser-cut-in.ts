import { isUserSpeech, quickInterjection, turnDelay } from "./turn-taking";

type Recognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start(): void;
  abort(): void;
  onresult: (event: { resultIndex: number; results: ArrayLike<{ 0: { transcript: string }; isFinal: boolean }> }) => void;
  onend: () => void;
  onerror: (event: { error: string }) => void;
};

/** Browser-only listener for the meeting room and voice preview. Owns the
 * microphone until the normal listener takes over or the speaker cuts in. */
export function watchForCutIn(options: {
  output: () => string;
  interrupt: () => void;
  interim: (text: string) => void;
  finish: (text: string) => void;
  unavailable?: () => void;
  patient?: boolean;
}) {
  const browser = window as unknown as {
    SpeechRecognition?: new () => Recognition;
    webkitSpeechRecognition?: new () => Recognition;
  };
  const Ctor = browser.SpeechRecognition ?? browser.webkitSpeechRecognition;
  if (!Ctor) { options.unavailable?.(); return () => {}; }
  const rec = new Ctor();
  rec.lang = "en-US";
  rec.continuous = true;
  rec.interimResults = true;
  let closed = false;
  let claimed = false;
  let start = 0;
  let latest = "";
  let timer: ReturnType<typeof setTimeout> | undefined;
  const close = () => {
    closed = true;
    clearTimeout(timer);
    try { rec.abort(); } catch {}
  };
  const finish = () => {
    if (closed) return;
    close();
    options.interim("");
    options.finish(quickInterjection(latest) === "stop" ? "" : latest);
  };
  rec.onresult = event => {
    if (closed) return;
    const parts = [];
    for (let i = start; i < event.results.length; i++) parts.push(event.results[i][0].transcript);
    const text = parts.join(" ").trim();
    if (!text) return;
    if (!claimed) {
      const kind = quickInterjection(text);
      if (kind === "resume" || !isUserSpeech(text, options.output())) {
        while (start < event.results.length && event.results[start].isFinal) start++;
        return;
      }
      // Give an uncertain first syllable time to resolve before cutting audio.
      if (!kind && !text.includes(" ") && !event.results[event.results.length - 1].isFinal) return;
      claimed = true;
      options.interrupt();
    }
    latest = text;
    options.interim(text);
    clearTimeout(timer);
    timer = setTimeout(finish, turnDelay(text, options.patient ? "patient" : "natural"));
  };
  rec.onerror = event => {
    if (!closed && event.error !== "no-speech" && !claimed) { close(); options.unavailable?.(); }
  };
  rec.onend = () => {
    if (closed) return;
    if (claimed) { if (!options.patient) finish(); return; }
    start = 0;
    timer = setTimeout(() => {
      if (closed) return;
      try { rec.start(); } catch { close(); options.unavailable?.(); }
    }, 250);
  };
  try { rec.start(); } catch { close(); options.unavailable?.(); }
  return close;
}
