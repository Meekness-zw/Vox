import { cn } from "@/lib/utils";

/** The dark header panel that opens each inner marketing page. */
export function PageHero({
  eyebrow,
  title,
  children,
  className,
}: {
  eyebrow: string;
  title: React.ReactNode;
  children?: React.ReactNode;
  className?: string;
}) {
  return (
    <section className="mx-auto max-w-7xl px-3 sm:px-4">
      <div
        className={cn(
          "glass-dark relative overflow-hidden rounded-[2rem] px-6 py-16 text-white sm:px-10 sm:py-20",
          className
        )}
      >
        <div
          className="absolute -right-32 -top-32 size-[28rem] rounded-full bg-signal/15 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative max-w-3xl">
          <span className="font-mono text-xs font-medium uppercase tracking-[0.08em] text-white/60">
            {eyebrow}
          </span>
          <h1 className="mt-5 text-balance text-5xl font-semibold leading-[1.06] tracking-[-0.025em] sm:text-7xl">
            {title}
          </h1>
          {children && (
            <div className="mt-6 max-w-xl text-lg leading-8 text-white/65">{children}</div>
          )}
        </div>
      </div>
    </section>
  );
}
