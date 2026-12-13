"use client";

import { useEffect, useState } from "react";
import { AssistantOrb } from "@/components/dashboard/assistant-orb";
import { apiFetch, setDropToken } from "@/lib/assistant/client-auth";
import type { AssistantMode } from "@/lib/assistant/types";

type Me = { mode: AssistantMode; firstName: string; conversationScope: string };
type State = { kind: "checking" } | { kind: "signed-out"; note?: string } | { kind: "ready"; me: Me };

const storageKey = (key: string) => `auvryx.dropToken.${key}`;

function postSize(width: number, height: number, side: "left" | "right" = "right") {
  window.parent.postMessage({ type: "auvryx-drop-size", width, height, side }, "*");
}

/**
 * Signs the drop in, then shows it. First time on a browser: a sign-in
 * pop-up on Auvryx. With seamless sign-in, the client's server vouches for
 * the person and no pop-up is needed.
 */
export function EmbedDrop({ embedKey }: { embedKey: string }) {
  const [state, setState] = useState<State>({ kind: "checking" });

  useEffect(() => {
    let live = true;
    async function check(token: string, fromSignIn = false) {
      setDropToken(token);
      const response = await apiFetch("/api/embed/me").catch(() => null);
      if (!live) return;
      if (response?.ok) {
        localStorage.setItem(storageKey(embedKey), token);
        setState({ kind: "ready", me: (await response.json()) as Me });
      } else {
        localStorage.removeItem(storageKey(embedKey));
        setDropToken("");
        // Say why, rather than quietly asking them to sign in again.
        const note = response?.status === 403
          ? ((await response.json()) as { error?: string }).error
          : fromSignIn
            ? "That sign-in didn't work here. Sign in as this business's owner or an admin, then tap again."
            : undefined;
        setState({ kind: "signed-out", note });
      }
    }
    async function start() {
      const pass = new URLSearchParams(location.hash.slice(1)).get("pass");
      if (pass) {
        const response = await fetch("/api/embed/session", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ key: embedKey, pass }),
        }).catch(() => null);
        if (response?.ok) return check(((await response.json()) as { token: string }).token);
      }
      const saved = localStorage.getItem(storageKey(embedKey));
      if (saved) return check(saved);
      if (live) setState({ kind: "signed-out" });
    }
    function onMessage(event: MessageEvent) {
      if (event.origin !== location.origin || event.data?.type !== "auvryx-drop-token") return;
      void check(String(event.data.token), true);
    }
    window.addEventListener("message", onMessage);
    void start();
    return () => { live = false; window.removeEventListener("message", onMessage); };
  }, [embedKey]);

  useEffect(() => {
    if (state.kind !== "ready") postSize(state.kind === "signed-out" && state.note ? 300 : 120, 120);
  }, [state]);

  if (state.kind === "ready") return <AssistantOrb key={state.me.conversationScope} conversationScope={state.me.conversationScope} mode={state.me.mode} firstName={state.me.firstName} embedded />;
  if (state.kind === "checking") return null;
  return (
    <div className="fixed bottom-4 right-4 flex items-center gap-2">
      {state.note && <p className="glass-dark max-w-44 rounded-2xl px-3 py-2 text-[11px] leading-4 text-white/80">{state.note}</p>}
      <button
        type="button"
        onClick={() => window.open(`/embed/connect?key=${encodeURIComponent(embedKey)}`, "auvryx-connect", "width=460,height=680")}
        title="Sign in to your Auvryx AI"
        aria-label="Sign in to your Auvryx AI"
        className="relative flex size-[72px] items-center justify-center"
      >
        <span className="drop-ripple" />
        <span className="water-drop size-14" data-state="idle" />
      </button>
    </div>
  );
}
