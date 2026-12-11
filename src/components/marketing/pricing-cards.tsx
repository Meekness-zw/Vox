import Link from "next/link";
import { ArrowUpRight, Check } from "lucide-react";
import { plans } from "@/lib/pricing";
import { cn } from "@/lib/utils";

export function PricingCards() {
  return (
    <div className="grid gap-3 sm:grid-cols-2 sm:gap-4 lg:grid-cols-4">
      {plans.map((plan) => {
        const featured = Boolean(plan.highlighted);
        return (
          <div
            key={plan.id}
            className={cn(
              "relative flex flex-col rounded-[1.5rem] p-7",
              featured ? "glass-dark text-white lg:-my-3 lg:py-10" : "glass"
            )}
          >
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-semibold">{plan.name}</h3>
              {featured && (
                <span className="rounded-full bg-signal px-3 py-1 text-xs font-semibold text-signal-foreground">
                  Most popular
                </span>
              )}
            </div>
            <div className="mt-6 flex items-baseline gap-1">
              <span className="text-5xl font-light tracking-[-0.05em]">{plan.priceLabel}</span>
              {plan.price !== null && (
                <span className={cn("text-base", featured ? "text-white/55" : "text-muted-foreground")}>
                  /month
                </span>
              )}
            </div>
            <p
              className={cn(
                "mt-3 min-h-[4.5rem] text-base leading-6",
                featured ? "text-white/65" : "text-muted-foreground"
              )}
            >
              {plan.tagline}
            </p>

            <Link
              href={
                plan.id === "enterprise"
                  ? "mailto:meeknesskaboti@gmail.com?subject=Auvryx%20Enterprise"
                  : "/signup"
              }
              className={cn(
                featured ? "liquid-glass-lime" : "liquid-glass-dark",
                "group mt-6 inline-flex h-10 w-full items-center justify-between rounded-full pl-5 pr-1.5 text-sm font-semibold"
              )}
            >
              {plan.cta}
              <span
                className={cn(
                  "flex size-7 items-center justify-center rounded-full transition-transform group-hover:rotate-45",
                  featured ? "bg-ink text-signal" : "bg-signal text-signal-foreground"
                )}
              >
                <ArrowUpRight />
              </span>
            </Link>

            <ul
              className={cn(
                "mt-7 space-y-3 border-t pt-6 text-[15px]",
                featured ? "border-white/10" : "border-border"
              )}
            >
              {plan.features.map((f) => (
                <li key={f} className="flex items-start gap-2.5">
                  <span
                    className={cn(
                      "mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full",
                      featured ? "bg-signal text-signal-foreground" : "border border-white/70 bg-white/60"
                    )}
                  >
                    <Check className="size-3" strokeWidth={3} />
                  </span>
                  <span>{f}</span>
                </li>
              ))}
              {plan.upcoming?.map((f) => (
                <li key={f} className={cn("flex items-start gap-2.5", featured ? "text-white/70" : "text-muted-foreground")}>
                  <span
                    className={cn(
                      "mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full border border-dashed",
                      featured ? "border-signal/60" : "border-ink/25"
                    )}
                  />
                  <span>
                    {f}{" "}
                    <span
                      className={cn(
                        "ml-0.5 rounded-full px-1.5 py-px align-[1px] font-mono text-[10px] uppercase tracking-[0.06em]",
                        featured ? "bg-white/10 text-signal" : "bg-ink/5 text-ink/60"
                      )}
                    >
                      Soon
                    </span>
                  </span>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}
