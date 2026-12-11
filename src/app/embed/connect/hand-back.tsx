"use client";

import { useEffect, useState } from "react";

/** Gives the drop its token, then closes the pop-up. */
export function HandBack({ token }: { token: string }) {
  const [sent, setSent] = useState(true);
  useEffect(() => {
    const opener = window.opener as Window | null;
    if (!opener) { queueMicrotask(() => setSent(false)); return; }
    opener.postMessage({ type: "auvryx-drop-token", token }, location.origin);
    const timer = setTimeout(() => window.close(), 600);
    return () => clearTimeout(timer);
  }, [token]);
  return sent ? (
    <>
      <h1 className="text-lg font-semibold">You&apos;re connected</h1>
      <p className="mt-2 text-sm text-white/70">Your AI is ready on your dashboard. This window will close.</p>
    </>
  ) : (
    <>
      <h1 className="text-lg font-semibold">Open this from your dashboard</h1>
      <p className="mt-2 text-sm text-white/70">Tap the drop on your own dashboard to connect it.</p>
    </>
  );
}
