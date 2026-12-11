import Image from "next/image";
import { cn } from "@/lib/utils";

/** The non-interactive VR portrait and its floating feature labels. */
export function HeroPhoto() {
  return (
    <div
      className={cn(
        "relative mx-auto mt-2 aspect-square w-full max-w-md overflow-hidden rounded-[1.5rem]",
        "lg:absolute lg:inset-y-0 lg:right-0 lg:mt-0 lg:aspect-auto lg:w-[56%] lg:max-w-none lg:overflow-visible lg:rounded-none"
      )}
    >
      <div
        aria-hidden="true"
        className="absolute inset-0 lg:-top-[30%]"
      >
        <Image
          src="/vr-woman-original.webp"
          alt=""
          fill
          priority
          sizes="(min-width: 1024px) 56vw, 100vw"
          className="object-cover object-[50%_20%]"
        />
      </div>

      <PinnedPill className="left-[8%] top-[30%] lg:left-[18%] lg:top-[28%]" side="right">
        Answers every call
      </PinnedPill>
      <PinnedPill className="right-[6%] top-[62%] lg:right-[8%] lg:top-[58%]" side="left">
        Books appointments
      </PinnedPill>
    </div>
  );
}

/** A frosted glass label with a small marker beside the portrait. */
function PinnedPill({
  className,
  side,
  children,
}: {
  className?: string;
  side: "left" | "right";
  children: React.ReactNode;
}) {
  return (
    <div className={cn("pointer-events-none absolute z-20 flex items-center", side === "left" && "flex-row-reverse", className)}>
      <span className="whitespace-nowrap rounded-full border border-white/70 bg-white/55 px-3.5 py-1.5 text-sm text-ink shadow-[0_6px_18px_rgba(0,0,0,0.2)] backdrop-blur-xl">
        {children}
      </span>
      <span className="size-2 rounded-full border-2 border-white/90 bg-white/55 shadow" />
    </div>
  );
}
