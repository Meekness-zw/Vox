import Link from "next/link";
import Image from "next/image";
import { cn } from "@/lib/utils";

export function Logo({
  className,
  href = "/",
  showText = true,
}: {
  className?: string;
  href?: string;
  showText?: boolean;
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
        width={48}
        height={32}
        priority
        className="h-8 w-auto"
      />
      {showText && (
        <span className="ml-2 text-xl font-semibold tracking-[0.08em]">Auvryx</span>
      )}
    </Link>
  );
}
