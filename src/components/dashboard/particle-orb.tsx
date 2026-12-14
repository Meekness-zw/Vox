"use client";

import { useEffect, useRef, type RefObject } from "react";
import type { DropStyle } from "./drop-style";

type OrbProps = {
  size: number;
  state?: "idle" | "thinking" | "listening" | "recording" | "speaking";
  appearance?: Pick<DropStyle, "tint" | "accent" | "motion" | "shimmer">;
  remoteMeter?: RefObject<AnalyserNode | null>;
  analyser?: RefObject<AnalyserNode | null>;
};

export function ParticleOrb({
  size,
  state = "idle",
  appearance,
  analyser,
  remoteMeter,
}: OrbProps) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const phase = useRef(0);
  const {
    tint = "#356bff",
    accent = "#b6e0ff",
    motion = "normal",
    shimmer = 70,
  } = appearance ?? {};

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const scale = Math.min(3, Math.max(2, window.devicePixelRatio));
    el.width = el.height = Math.round(size * scale);
    ctx.setTransform(scale, 0, 0, scale, 0, 0);
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    const speaking = state === "speaking";
    const listening = state === "listening" || state === "recording";
    const thinking = state === "thinking";
    const pace = motion === "calm" ? 0.62 : motion === "lively" ? 1.55 : 1;
    const speed = speaking ? 1.75 : thinking ? 1.4 : listening ? 0.74 : 0.35;
    const samples = new Uint8Array(512);
    let energy = 0;
    let last = 0;
    let frame = 0;
    let visible = true;
    const half = size / 2;
    const rows = Math.round(size * 0.23) + 10;
    const columns = rows * 3;
    const dot = (size / rows) * 0.33;
    // Cache the longitude vectors. The latitude, twist and displacement change per frame.
    const points = Array.from({ length: columns }, (_, j) => {
      const a = (2 * Math.PI * j) / columns;
      return {
        x: Math.cos(a),
        z: Math.sin(a),
        wave: Math.sin(3 * a),
        cross: Math.cos(3 * a),
      };
    });
    const glow = ctx.createRadialGradient(half, half, 0, half, half, half);
    glow.addColorStop(0, tint + "38");
    glow.addColorStop(0.75, tint + "16");
    glow.addColorStop(1, tint + "00");

    function amplitude() {
      const node = remoteMeter?.current ?? analyser?.current;
      if (!node) return 0;
      node.getByteTimeDomainData(samples);
      let sum = 0;
      for (const s of samples) sum += ((s - 128) / 128) ** 2;
      return Math.min(1, Math.sqrt(sum / samples.length) * 5);
    }

    const draw = (now: number) => {
      const still = reduce.matches;
      if (!still) frame = requestAnimationFrame(draw);
      const elapsed = now - last;
      if (!still && last && elapsed < (state === "idle" ? 64 : 32)) return;
      last = now;
      if (!still) phase.current += Math.min(80, elapsed) * 0.001 * speed * pace;
      const t = phase.current;
      // Browser speech synthesis has no analysable output. Keep a gentle pulse
      // under the measured waveform for those voices and very soft syllables.
      const target = speaking
        ? still
          ? 0.55
          : Math.min(1, amplitude() + 0.18 + 0.11 * Math.sin(6 * t))
        : 0;
      energy += (target - energy) * (still ? 1 : target > energy ? 0.62 : 0.23);
      const radius = half * (0.77 + energy * 0.075 + (listening ? 0.035 : 0));
      const angle = 0.38 + 0.24 * Math.sin(t * 0.55);
      const c = Math.cos(angle),
        s = Math.sin(angle);
      ctx.clearRect(0, 0, size, size);
      ctx.globalAlpha = 1;
      ctx.fillStyle = glow;
      ctx.fillRect(0, 0, size, size);
      ctx.globalCompositeOperation = "lighter";
      for (let i = 0; i < rows; i++) {
        const v = (i + 0.5) / rows;
        const y = 2 * v - 1;
        const ring = Math.sqrt(1 - y * y);
        const twist = 2.5 * y + t * 0.68 + 0.8 * Math.sin(y * 5 - t);
        const a = Math.sin(twist),
          b = Math.cos(twist);
        const ripple = 0.09 * Math.sin(7 * y + t * 1.6);
        const fold = 0.29 + energy * 0.24;
        const sheen = 0.5 + 0.5 * Math.sin(9 * v + t * (thinking ? 3 : 1.2));
        ctx.fillStyle =
          (listening || speaking) && sheen > 0.88
            ? "#ffffff"
            : sheen > 0.58
              ? accent
              : tint;
        for (const p of points) {
          const wave = p.wave * b + p.cross * a;
          const r = ring * (1 + ripple + 0.085 * wave);
          const x = p.x * r;
          const z = p.z * r;
          const h = y + ring * ring * (fold * wave + 0.25 * z);
          const light = (z + 1.2) * 0.38;
          const d = dot * (0.63 + 0.42 * light + 0.25 * energy);
          ctx.globalAlpha = Math.min(
            1,
            (0.23 + 0.63 * light + energy * 0.26) *
              (0.78 + shimmer * 0.006 * sheen),
          );
          // Compress the outer folds smoothly before they reach the circular rim.
          const distance = (Math.sqrt(x * x + h * h) * radius) / half;
          const excess = distance - 0.8;
          const projected =
            excess > 0
              ? (radius * (0.8 + excess / (1 + 6 * excess))) / distance
              : radius;
          ctx.fillRect(
            half + projected * (x * c - h * s) - d / 2,
            half + projected * (x * s + h * c) - d / 2,
            d,
            d,
          );
        }
      }
      ctx.globalCompositeOperation = "source-over";
    };
    const refresh = () => {
      cancelAnimationFrame(frame);
      last = 0;
      if (visible && !document.hidden) draw(performance.now());
    };
    const observer = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      refresh();
    });
    observer.observe(el);
    document.addEventListener("visibilitychange", refresh);
    reduce.addEventListener("change", refresh);
    refresh();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener("visibilitychange", refresh);
      reduce.removeEventListener("change", refresh);
    };
  }, [size, state, analyser, remoteMeter, tint, accent, motion, shimmer]);

  return (
    <canvas
      ref={canvas}
      className="particle-orb"
      data-state={state}
      aria-hidden="true"
      width={size}
      height={size}
      style={{ width: size, height: size }}
    />
  );
}
