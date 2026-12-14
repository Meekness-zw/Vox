"use client";

import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties } from "react";
import { Check, Loader2, Play, RotateCcw, Square, X } from "lucide-react";
import type { VoiceOption } from "@/lib/python-bot";
import { apiFetch } from "@/lib/assistant/client-auth";
import { cn } from "@/lib/utils";

/**
 * How a user likes their AI drop to look, saved on this device. The voice is
 * the exception: it belongs to the business, so it's shared by every device
 * and every place the AI speaks (see useSharedVoice).
 */
export type DropStyle = {
  tint: string;
  accent: string;
  size: "small" | "medium" | "large";
  shimmer: number; // 0–100
  glow: number; // 0–100
  motion: "calm" | "normal" | "lively";
  side: "right" | "left";
  /** ElevenLabs voice; empty means the default voice. */
  listeningCues: boolean;
  patience: "fast" | "natural" | "patient";
  voiceId: string;
  voiceName: string;
  voiceGender: "female" | "male";
};

export const DEFAULT_DROP: DropStyle = {
  tint: "#8fcfff",
  accent: "#c8f24a",
  size: "medium",
  shimmer: 70,
  glow: 0,
  motion: "normal",
  side: "right",
  listeningCues: true,
  patience: "natural",
  voiceId: "",
  voiceName: "",
  voiceGender: "male",
};

export const DROP_PRESETS: { name: string; tint: string; accent: string }[] = [
  { name: "Water", tint: "#8fcfff", accent: "#c8f24a" },
  { name: "Ocean", tint: "#3b82f6", accent: "#22d3ee" },
  { name: "Lagoon", tint: "#2dd4bf", accent: "#a3e635" },
  { name: "Violet", tint: "#a78bfa", accent: "#60a5fa" },
  { name: "Rose", tint: "#fb7185", accent: "#f0abfc" },
  { name: "Sunset", tint: "#fbbf24", accent: "#fb7185" },
  { name: "Emerald", tint: "#34d399", accent: "#fde047" },
  { name: "Silver", tint: "#e5e7eb", accent: "#94a3b8" },
];

const KEY = "auvryx.drop.v1";
const CHANGED = "auvryx-drop-changed";
const HEX = /^#[0-9a-f]{6}$/i;
const VOICE_ID = /^[A-Za-z0-9_-]{10,40}$/;

function subscribe(onChange: () => void) {
  window.addEventListener(CHANGED, onChange);
  window.addEventListener("storage", onChange);
  return () => {
    window.removeEventListener(CHANGED, onChange);
    window.removeEventListener("storage", onChange);
  };
}

function parse(raw: string | null): DropStyle {
  if (!raw) return DEFAULT_DROP;
  try {
    const saved = JSON.parse(raw) as Partial<DropStyle>;
    const pick = <T extends string>(value: unknown, allowed: readonly T[], fallback: T) =>
      allowed.includes(value as T) ? (value as T) : fallback;
    const percent = (value: unknown, fallback: number) =>
      typeof value === "number" && value >= 0 && value <= 100 ? Math.round(value) : fallback;
    return {
      tint: typeof saved.tint === "string" && HEX.test(saved.tint) ? saved.tint : DEFAULT_DROP.tint,
      accent: typeof saved.accent === "string" && HEX.test(saved.accent) ? saved.accent : DEFAULT_DROP.accent,
      size: pick(saved.size, ["small", "medium", "large"] as const, DEFAULT_DROP.size),
      shimmer: percent(saved.shimmer, DEFAULT_DROP.shimmer),
      glow: percent(saved.glow, DEFAULT_DROP.glow),
      motion: pick(saved.motion, ["calm", "normal", "lively"] as const, DEFAULT_DROP.motion),
      side: pick(saved.side, ["right", "left"] as const, DEFAULT_DROP.side),
      listeningCues: saved.listeningCues !== false,
      patience: saved.patience === "fast" || saved.patience === "patient" ? saved.patience : "natural",
      voiceId: typeof saved.voiceId === "string" && VOICE_ID.test(saved.voiceId) ? saved.voiceId : "",
      voiceName: typeof saved.voiceName === "string" ? saved.voiceName.slice(0, 60) : "",
      voiceGender: pick(saved.voiceGender, ["female", "male"] as const, DEFAULT_DROP.voiceGender),
    };
  } catch {
    return DEFAULT_DROP;
  }
}

export function useDropStyle(): [DropStyle, (patch: Partial<DropStyle> | null) => void] {
  const raw = useSyncExternalStore(subscribe, () => localStorage.getItem(KEY), () => null);
  const style = useMemo(() => parse(raw), [raw]);
  const update = (patch: Partial<DropStyle> | null) => {
    if (patch === null) localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, JSON.stringify({ ...style, ...patch }));
    window.dispatchEvent(new Event(CHANGED));
    // A new voice is the business's new voice, everywhere.
    if (patch === null) void shareVoice(null);
    else if ("voiceId" in patch) void shareVoice({ ...style, ...patch });
  };
  return [style, update];
}

function writeLocal(patch: Partial<DropStyle>) {
  localStorage.setItem(KEY, JSON.stringify({ ...parse(localStorage.getItem(KEY)), ...patch }));
  window.dispatchEvent(new Event(CHANGED));
}

/** Save the voice for the whole business (only the Owner or an Admin can). */
async function shareVoice(style: DropStyle | null) {
  await apiFetch("/api/assistant/voice-choice", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(style?.voiceId
      ? { id: style.voiceId, name: style.voiceName, gender: style.voiceGender }
      : { reset: true }),
  }).catch(() => undefined);
}

type SharedVoice = {
  chosen: { id: string; name: string; gender: DropStyle["voiceGender"] } | null;
  defaultId: string;
  canChange: boolean;
};

/**
 * Keeps this device on the business's one voice, and returns the default
 * voice to use when none is chosen. A voice picked on this device before
 * voices were shared becomes the business's voice, if they may set it.
 */
export function useSharedVoice(): string {
  const [defaultId, setDefaultId] = useState("");
  useEffect(() => {
    let live = true;
    apiFetch("/api/assistant/voice-choice")
      .then((r) => (r.ok ? (r.json() as Promise<SharedVoice>) : null))
      .then((data) => {
        if (!live || !data) return;
        setDefaultId(data.defaultId || "");
        const mine = parse(localStorage.getItem(KEY));
        if (data.chosen) {
          if (data.chosen.id !== mine.voiceId) {
            writeLocal({ voiceId: data.chosen.id, voiceName: data.chosen.name, voiceGender: data.chosen.gender });
          }
        } else if (mine.voiceId && data.canChange) {
          void shareVoice(mine);
        }
      })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  return defaultId;
}

/** CSS variables the drop reads (see .water-drop in globals.css). */
export function dropVars(style: DropStyle): CSSProperties {
  return {
    "--drop-tint": style.tint,
    "--drop-accent": style.accent,
    "--drop-shimmer": (style.shimmer / 70).toFixed(2),
    "--drop-pace": style.motion === "calm" ? "1.6" : style.motion === "lively" ? "0.6" : "1",
  } as CSSProperties;
}

/** A soft halo in the drop's own colour. */
export function dropGlow(style: DropStyle): CSSProperties | undefined {
  if (!style.glow) return undefined;
  const radius = Math.round(4 + style.glow * 0.22);
  const alpha = Math.round(30 + style.glow * 1.9).toString(16).padStart(2, "0");
  return { filter: `drop-shadow(0 0 ${radius}px ${style.tint}${alpha})` };
}

/** Pixel sizes: [floating drop, drop while talking]. */
export function dropSizes(style: DropStyle): [number, number] {
  return style.size === "small" ? [48, 80] : style.size === "large" ? [68, 112] : [56, 96];
}

export function DropCustomizer({
  style,
  onChange,
  onClose,
  className,
}: {
  style: DropStyle;
  onChange: (patch: Partial<DropStyle> | null) => void;
  onClose: () => void;
  className?: string;
}) {
  return (
    <div role="dialog" aria-label="Customize your drop" className={cn("glass-dark max-h-[min(38rem,calc(100vh-9rem))] w-72 overflow-y-auto rounded-2xl p-4 text-white shadow-2xl", className)}>
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm font-semibold">Customize your drop</p>
        <div className="flex items-center">
          <button type="button" onClick={() => onChange(null)} title="Back to default" aria-label="Back to default" className="rounded-full p-1.5 text-white/60 hover:bg-white/10 hover:text-white">
            <RotateCcw className="size-3.5" />
          </button>
          <button type="button" onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-white/60 hover:bg-white/10 hover:text-white">
            <X className="size-4" />
          </button>
        </div>
      </div>

      <VoicePicker style={style} onChange={onChange} />

      <Label>Listening patience · next conversation</Label>
      <Choice value={style.patience} options={[["fast", "Fast"], ["natural", "Natural"], ["patient", "Patient"]]} onPick={(patience) => onChange({ patience })} />

      <label className="mt-2 flex items-center gap-2 text-xs text-white/80">
        <input type="checkbox" checked={style.listeningCues} onChange={e => onChange({ listeningCues: e.target.checked })} />
        Occasional listening cues in native voice
      </label>

      <Label>Colour</Label>
      <div className="grid grid-cols-4 gap-2">
        {DROP_PRESETS.map((preset) => {
          const active = preset.tint === style.tint && preset.accent === style.accent;
          return (
            <button
              key={preset.name}
              type="button"
              onClick={() => onChange({ tint: preset.tint, accent: preset.accent })}
              aria-pressed={active}
              className={cn("flex flex-col items-center gap-1 rounded-xl p-1.5 text-[10px] text-white/70 hover:bg-white/10", active && "bg-white/10 text-white")}
            >
              <span
                className={cn("size-7 rounded-full ring-1 ring-white/30", active && "ring-2 ring-white")}
                style={{ background: `radial-gradient(circle at 35% 30%, white 0 8%, ${preset.tint}aa 45%, ${preset.accent}99 100%)` }}
              />
              {preset.name}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex items-center gap-3 text-xs text-white/70">
        <label className="flex items-center gap-1.5">
          <input type="color" value={style.tint} onChange={(e) => onChange({ tint: e.target.value })} className="size-6 cursor-pointer rounded border-0 bg-transparent p-0" />
          Main
        </label>
        <label className="flex items-center gap-1.5">
          <input type="color" value={style.accent} onChange={(e) => onChange({ accent: e.target.value })} className="size-6 cursor-pointer rounded border-0 bg-transparent p-0" />
          Shimmer
        </label>
      </div>

      <Label>Size</Label>
      <Choice value={style.size} options={[["small", "Small"], ["medium", "Medium"], ["large", "Large"]]} onPick={(size) => onChange({ size })} />

      <Label>Movement</Label>
      <Choice value={style.motion} options={[["calm", "Calm"], ["normal", "Normal"], ["lively", "Lively"]]} onPick={(motion) => onChange({ motion })} />

      <Label>Shimmer</Label>
      <input type="range" min={0} max={100} value={style.shimmer} onChange={(e) => onChange({ shimmer: Number(e.target.value) })} className="w-full accent-white" aria-label="Shimmer" />

      <Label>Glow</Label>
      <input type="range" min={0} max={100} value={style.glow} onChange={(e) => onChange({ glow: Number(e.target.value) })} className="w-full accent-white" aria-label="Glow" />

      <Label>Corner</Label>
      <Choice value={style.side} options={[["left", "Bottom left"], ["right", "Bottom right"]]} onPick={(side) => onChange({ side })} />
    </div>
  );
}

/** Male or female, then any voice of that kind from the ElevenLabs account. */
function VoicePicker({ style, onChange }: { style: DropStyle; onChange: (patch: Partial<DropStyle>) => void }) {
  const [voices, setVoices] = useState<VoiceOption[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [playing, setPlaying] = useState("");
  const player = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    let live = true;
    apiFetch("/api/assistant/voices")
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("unavailable"))))
      .then((data: { voices?: VoiceOption[] }) => { if (live) setVoices(data.voices ?? []); })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; player.current?.pause(); };
  }, []);

  const ofGender = (voices ?? []).filter((v) => !v.gender || v.gender === style.voiceGender);

  function chooseGender(gender: DropStyle["voiceGender"]) {
    if (gender === style.voiceGender) return;
    const first = (voices ?? []).find((v) => v.gender === gender);
    onChange({ voiceGender: gender, voiceId: first?.id ?? "", voiceName: first?.name ?? "" });
  }

  async function preview(voice: VoiceOption) {
    player.current?.pause();
    if (playing === voice.id) { setPlaying(""); return; }
    setPlaying(voice.id);
    let url = voice.previewUrl;
    if (!url) {
      const response = await apiFetch("/api/tts", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: `Hi, I'm ${voice.name}. This is how I'd sound talking you through your day.`, voice: `elevenlabs:${voice.id}` }),
      }).catch(() => null);
      if (!response?.ok) { setPlaying(""); return; }
      url = URL.createObjectURL(await response.blob());
    }
    const audio = new Audio(url);
    player.current = audio;
    audio.onended = () => setPlaying("");
    audio.onerror = () => setPlaying("");
    void audio.play().catch(() => setPlaying(""));
  }

  return (
    <>
      <Label>Voice</Label>
      <Choice value={style.voiceGender} options={[["female", "Female"], ["male", "Male"]]} onPick={chooseGender} />
      <div className="mt-2 max-h-44 space-y-1 overflow-y-auto pr-1">
        {!voices && !failed && (
          <p className="flex items-center gap-2 py-2 text-xs text-white/50"><Loader2 className="size-3 animate-spin" /> Loading voices</p>
        )}
        {failed && <p className="py-2 text-xs text-white/50">Voices aren&apos;t available right now.</p>}
        {voices && !ofGender.length && <p className="py-2 text-xs text-white/50">No {style.voiceGender} voices in the account yet.</p>}
        {ofGender.map((voice) => {
          const chosen = voice.id === style.voiceId;
          return (
            <div key={voice.id} className={cn("flex items-center gap-2 rounded-xl px-2 py-1.5", chosen ? "bg-white/15" : "hover:bg-white/[0.07]")}>
              <button
                type="button"
                onClick={() => preview(voice)}
                aria-label={playing === voice.id ? `Stop ${voice.name}` : `Hear ${voice.name}`}
                className="flex size-7 shrink-0 items-center justify-center rounded-full bg-white/10 hover:bg-white/20"
              >
                {playing === voice.id ? <Square className="size-3" /> : <Play className="size-3" />}
              </button>
              <button
                type="button"
                onClick={() => onChange({ voiceId: voice.id, voiceName: voice.name, voiceGender: voice.gender === "female" ? "female" : voice.gender === "male" ? "male" : style.voiceGender })}
                aria-pressed={chosen}
                className="min-w-0 flex-1 text-left"
              >
                <span className="block truncate text-sm text-white/90">{voice.name}</span>
                <span className="block truncate text-[11px] text-white/50">
                  {[voice.accent, voice.description].filter(Boolean).join(" · ") || "ElevenLabs voice"}
                </span>
              </button>
              {chosen && <Check className="size-4 shrink-0 text-white" />}
            </div>
          );
        })}
      </div>
    </>
  );
}

function Label({ children }: { children: React.ReactNode }) {
  return <p className="mb-1.5 mt-3 font-mono text-[10px] uppercase tracking-[0.08em] text-white/50 first:mt-0">{children}</p>;
}

function Choice<T extends string>({ value, options, onPick }: { value: T; options: [T, string][]; onPick: (value: T) => void }) {
  return (
    <div className="flex gap-1 rounded-full bg-white/[0.06] p-1">
      {options.map(([key, label]) => (
        <button
          key={key}
          type="button"
          onClick={() => onPick(key)}
          aria-pressed={value === key}
          className={cn("flex-1 rounded-full px-2 py-1 text-xs", value === key ? "bg-white/20 font-medium text-white" : "text-white/60 hover:text-white")}
        >
          {label}
        </button>
      ))}
    </div>
  );
}
