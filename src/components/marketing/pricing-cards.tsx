import Link from "next/link";
import { ArrowUpRight, Check } from "lucide-react";
import { plans } from "@/lib/pricing";
import { cn } from "@/lib/utils";

export function PricingCards({ compact = false }: { compact?: boolean }) {
  return (
    <div className="av-price grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
      {plans.map((plan) => {
        const featured = Boolean(plan.highlighted);
        const highlights =
          plan.id === "enterprise"
            ? plan.features.slice(1, 4)
            : Object.values(plan.limits);
        return (
          <div
            key={plan.id}
            className={cn(
              "av-plan relative flex flex-col p-6",
              featured ? "av-featured text-white" : "glass",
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
              <span className="av-amount font-normal tracking-[-0.05em]">
                {plan.priceLabel}
              </span>
              {plan.price !== null && (
                <span
                  className={cn(
                    "text-base",
                    featured ? "text-white/55" : "text-muted-foreground",
                  )}
                >
                  /month
                </span>
              )}
            </div>
            <p
              className={cn(
                "mt-3 min-h-[4.5rem] text-base leading-6",
                featured ? "text-white/65" : "text-muted-foreground",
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
              className={cn("av-button mt-6", !featured && "av-ink")}
            >
              {plan.cta}
              <ArrowUpRight />
            </Link>

            <ul
              className={cn(
                "mt-7 space-y-3 border-t pt-6 text-[15px]",
                featured ? "border-white/10" : "border-border",
              )}
            >
              {(compact ? highlights : plan.features).map((f) => (
                <li key={f} className="flex items-start gap-2.5">
                  <span
                    className={cn(
                      "mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full",
                      featured
                        ? "bg-signal text-signal-foreground"
                        : "border border-white/70 bg-white/60",
                    )}
                  >
                    <Check className="size-3" strokeWidth={3} />
                  </span>
                  <span>{f}</span>
                </li>
              ))}
              {!compact &&
                plan.upcoming?.map((f) => (
                  <li
                    key={f}
                    className={cn(
                      "flex items-start gap-2.5",
                      featured ? "text-white/70" : "text-muted-foreground",
                    )}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex size-4.5 shrink-0 items-center justify-center rounded-full border border-dashed",
                        featured ? "border-signal/60" : "border-ink/25",
                      )}
                    />
                    <span>
                      {f}{" "}
                      <span
                        className={cn(
                          "ml-0.5 rounded-full px-1.5 py-px align-[1px] font-mono text-[10px] uppercase tracking-[0.06em]",
                          featured
                            ? "bg-white/10 text-signal"
                            : "bg-ink/5 text-ink/60",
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
