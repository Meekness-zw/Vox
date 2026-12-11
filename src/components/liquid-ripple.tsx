"use client";

import { useEffect } from "react";

const LIQUID = ".liquid-glass, .liquid-glass-dark, .liquid-glass-lime";

/**
 * Water on the liquid glass buttons: pressing one drops a ripple where the
 * finger or pointer landed (from the centre for keyboard presses) and the
 * button wobbles like a drop of water settling. One listener for the whole
 * document, so every liquid button gets it without any wiring. The CSS skips
 * the animation entirely when the visitor prefers reduced motion.
 */
export function LiquidRipple() {
  useEffect(() => {
    function splash(el: HTMLElement, x: number, y: number) {
      const rect = el.getBoundingClientRect();
      // A clipping layer so ripples stay inside the button's rounded shape
      // without setting overflow on the button itself.
      let pool = el.querySelector<HTMLElement>(":scope > .liquid-pool");
      if (!pool) {
        pool = document.createElement("span");
        pool.className = "liquid-pool";
        pool.setAttribute("aria-hidden", "true");
        el.appendChild(pool);
      }
      const lx = x - rect.left;
      const ly = y - rect.top;
      // Big enough to reach the farthest corner from the touch point.
      const reach = Math.hypot(Math.max(lx, rect.width - lx), Math.max(ly, rect.height - ly)) * 2;
      for (const delay of [0, 140]) {
        const drop = document.createElement("span");
        drop.className = "liquid-drop";
        drop.style.left = `${lx}px`;
        drop.style.top = `${ly}px`;
        drop.style.width = drop.style.height = `${reach}px`;
        drop.style.animationDelay = `${delay}ms`;
        drop.addEventListener("animationend", () => drop.remove(), { once: true });
        pool.appendChild(drop);
      }
      el.classList.remove("liquid-wobble");
      void el.offsetWidth; // restart the wobble if pressed again mid-animation
      el.classList.add("liquid-wobble");
    }

    function onPointerDown(e: PointerEvent) {
      if (e.button !== 0) return;
      const el = (e.target as Element | null)?.closest<HTMLElement>(LIQUID);
      if (el) splash(el, e.clientX, e.clientY);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Enter" && e.key !== " ") return;
      const el = (e.target as Element | null)?.closest<HTMLElement>(LIQUID);
      if (!el || el !== e.target) return;
      const r = el.getBoundingClientRect();
      splash(el, r.left + r.width / 2, r.top + r.height / 2);
    }
    function onAnimationEnd(e: AnimationEvent) {
      if (e.animationName === "liquid-wobble") (e.target as HTMLElement).classList.remove("liquid-wobble");
    }

    document.addEventListener("pointerdown", onPointerDown, { passive: true });
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("animationend", onAnimationEnd);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("animationend", onAnimationEnd);
    };
  }, []);

  return null;
}
