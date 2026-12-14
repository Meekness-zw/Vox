import { ArrowDownRight, ArrowUpRight } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

export function StatCard({
  icon,
  label,
  value,
  delta,
  suffix,
  invertDelta = false,
}: {
  icon?: React.ReactNode;
  label: string;
  value: string;
  delta?: number;
  suffix?: string;
  /** when true, a negative delta is "good" (e.g. avg call duration) */
  invertDelta?: boolean;
}) {
  const positive =
    delta === undefined ? true : invertDelta ? delta < 0 : delta >= 0;
  return (
    <Card className="ws-stat">
      <div className="ws-label">
        {icon}
        {label}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-1">
        <div className="ws-number">
          {value}
          {suffix && (
            <span className="ml-1 text-base font-normal text-muted-foreground">
              {suffix}
            </span>
          )}
        </div>
        {delta !== undefined && (
          <div
            className={cn(
              "flex items-center gap-0.5 text-xs font-medium",
              positive ? "text-success" : "text-danger",
            )}
          >
            {delta >= 0 ? (
              <ArrowUpRight className="size-3.5" />
            ) : (
              <ArrowDownRight className="size-3.5" />
            )}
            {Math.abs(delta)}%
          </div>
        )}
      </div>
    </Card>
  );
}
