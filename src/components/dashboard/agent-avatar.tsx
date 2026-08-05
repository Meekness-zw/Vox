"use client";

import { useState } from "react";
import { safeImageUrl } from "@/lib/media-url";
import { cn } from "@/lib/utils";

function initials(name: string) {
  const words = name.trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "AI";
  return words.slice(0, 2).map((word) => word[0]?.toUpperCase() ?? "").join("") || "AI";
}

/**
 * The bot's face in the dashboard, inbox and widget. Falls back to initials
 * when no picture is set, when the URL is not a public https image, or when
 * the image fails to load — a broken avatar should never blank out a message.
 */
export function AgentAvatar({ name, avatarUrl, className }: {
  name: string;
  avatarUrl?: string | null;
  className?: string;
}) {
  const src = safeImageUrl(avatarUrl);
  // Remembering which URL failed (rather than a flag) means a newly-entered one
  // is retried automatically, with no effect needed to reset the state.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const shell = cn(
    "flex items-center justify-center overflow-hidden rounded-full bg-muted text-xs font-semibold text-muted-foreground",
    className
  );

  if (!src || failedSrc === src) {
    return <div className={shell} aria-hidden="true">{initials(name)}</div>;
  }

  return (
    <div className={shell}>
      {/* Avatars are arbitrary customer URLs, so next/image's allowlist cannot cover them. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={src}
        alt=""
        className="size-full object-cover"
        loading="lazy"
        onError={() => setFailedSrc(src)}
      />
    </div>
  );
}
