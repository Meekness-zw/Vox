import { cn } from "@/lib/utils";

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
    <section className={cn("av-page-top", className)}>
      <div className="av-wrap">
        <p className="av-label">{eyebrow}</p>
        <h1>{title}</h1>
        {children && <div className="av-copy">{children}</div>}
      </div>
    </section>
  );
}
