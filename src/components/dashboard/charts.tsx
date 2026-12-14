"use client";

import {
  CartesianGrid,
  Cell,
  Line,
  ComposedChart,
  Area,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { VOLUME_SERIES } from "@/lib/chart-colors";

type VolumePoint = { day: string; calls: number; chats: number };
type OutcomePoint = { name: string; value: number; color: string };

const formatCount = (value: number) =>
  new Intl.NumberFormat("en-US").format(value);

const tooltipStyle = {
  borderRadius: 8,
  border: "1px solid var(--border)",
  background: "var(--card)",
  color: "var(--card-foreground)",
  fontSize: 12,
};

type TooltipEntry = { name?: string; dataKey?: string; value?: number };

/** Values and labels stay in text colours; the swatch alone carries identity. */
function VolumeTooltip({
  active,
  payload,
  label,
}: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string;
}) {
  if (!active || !payload?.length) return null;
  return (
    <div className="rounded-lg border border-border bg-card px-3 py-2 text-xs shadow-sm">
      <div className="mb-1.5 font-medium text-foreground">{label}</div>
      <div className="space-y-1">
        {payload.map((entry) => (
          <div key={entry.dataKey} className="flex items-center gap-2">
            <span
              aria-hidden="true"
              className="size-2 shrink-0 rounded-full"
              style={{
                background:
                  VOLUME_SERIES[entry.dataKey as keyof typeof VOLUME_SERIES],
              }}
            />
            <span className="text-muted-foreground">{entry.name}</span>
            <span className="ml-auto font-medium tabular-nums text-foreground">
              {formatCount(entry.value ?? 0)}
            </span>
          </div>
        ))}
      </div>
    </div>
  );
}

export function VolumeChart({ data }: { data: VolumePoint[] }) {
  return (
    <ResponsiveContainer width="100%" height={300}>
      <ComposedChart
        data={data}
        margin={{ top: 8, right: 8, left: -16, bottom: 0 }}
      >
        <defs>
          <linearGradient id="callVolume" x1="0" x2="0" y1="0" y2="1">
            <stop stopColor={VOLUME_SERIES.calls} stopOpacity={0.18} />
            <stop offset="1" stopColor={VOLUME_SERIES.calls} stopOpacity={0} />
          </linearGradient>
        </defs>
        <CartesianGrid
          strokeDasharray="3 3"
          stroke="var(--chart-grid)"
          vertical={false}
        />
        <XAxis
          dataKey="day"
          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
          tickLine={false}
          axisLine={false}
          minTickGap={18}
        />
        <YAxis
          orientation="left"
          allowDecimals={false}
          tickFormatter={formatCount}
          tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
          tickLine={false}
          axisLine={false}
          width={40}
        />
        <Tooltip
          content={<VolumeTooltip />}
          cursor={{ stroke: "var(--border)", strokeWidth: 1 }}
        />
        <Area
          fill="url(#callVolume)"
          type="monotone"
          dataKey="calls"
          name="Calls"
          stroke={VOLUME_SERIES.calls}
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
        />
        <Line
          type="monotone"
          dataKey="chats"
          name="Chats"
          strokeDasharray="5 4"
          stroke={VOLUME_SERIES.chats}
          strokeWidth={2}
          dot={false}
          activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--card)" }}
        />
      </ComposedChart>
    </ResponsiveContainer>
  );
}

export function OutcomeChart({ data }: { data: OutcomePoint[] }) {
  const hasData = data.some((d) => d.value > 0);
  if (!hasData) {
    return (
      <div className="flex h-[188px] items-center justify-center text-center text-sm text-muted-foreground">
        No outcomes yet — they&apos;ll appear as conversations come in.
      </div>
    );
  }
  return (
    <ResponsiveContainer width="100%" height={188}>
      <PieChart>
        <Pie
          data={data}
          dataKey="value"
          nameKey="name"
          innerRadius={64}
          outerRadius={88}
          paddingAngle={2}
          stroke="var(--card)"
        >
          {data.map((entry) => (
            <Cell key={entry.name} fill={entry.color} />
          ))}
        </Pie>
        <text
          x="50%"
          y="50%"
          dy="0.33em"
          textAnchor="middle"
          fill="currentColor"
          fontSize={24}
          fontWeight={530}
          pointerEvents="none"
        >
          {formatCount(data.reduce((total, item) => total + item.value, 0))}
        </text>
        <Tooltip contentStyle={tooltipStyle} />
      </PieChart>
    </ResponsiveContainer>
  );
}
