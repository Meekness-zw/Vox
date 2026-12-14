import Link from "next/link";
import Image from "next/image";
import { cn } from "@/lib/utils";

export function Logo({
  className,
  href = "/",
  showText = true,
  inverted = false,
}: {
  className?: string;
  href?: string;
  showText?: boolean;
  /** White mark for dark surfaces; the blue tick goes white with it. */
  inverted?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-label="Auvryx home"
      className={cn("flex items-center", className)}
    >
      <Image
        src="/05-ax-symbol-transparent.png"
        alt="Auvryx"
        width={243}
        height={147}
        unoptimized
        priority
        className={cn("h-8 w-auto", inverted && "brightness-0 invert")}
      />
      {showText && (
        <span className="ml-2 text-xl font-semibold tracking-[0.08em]">Auvryx</span>
      )}
    </Link>
  );
}
