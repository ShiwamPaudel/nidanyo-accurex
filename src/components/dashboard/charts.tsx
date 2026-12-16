"use client";

import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { money } from "@/lib/utils";

// Set in globals.css, with their own values for dark mode.
const GREEN = "hsl(var(--chart-1))";
const BLUE = "hsl(var(--chart-2))";
const GRID = "hsl(var(--chart-grid))";
const MUTED = "hsl(var(--muted-foreground))";

const compact = new Intl.NumberFormat("en-IN", { notation: "compact", maximumFractionDigits: 1 });

function Columns({
  data,
  series,
  stacked,
  isMoney,
  label,
}: {
  data: object[];
  series: { key: string; name: string; color: string }[];
  stacked?: boolean;
  isMoney?: boolean;
  label: string;
}) {
  return (
    <div role="img" aria-label={label}>
      <ResponsiveContainer width="100%" height={240}>
        <BarChart data={data} margin={{ top: 8, right: 4, left: 0, bottom: 0 }} barGap={2}>
          <CartesianGrid vertical={false} stroke={GRID} />
          <XAxis dataKey="label" tickLine={false} axisLine={{ stroke: GRID }} fontSize={11} stroke={MUTED} minTickGap={12} />
          <YAxis tickLine={false} axisLine={false} fontSize={11} stroke={MUTED} width={40} allowDecimals={false} tickFormatter={(v: number) => (isMoney ? compact.format(v) : String(v))} />
          <Tooltip
            formatter={(v: number, name) => [isMoney ? money(v) : v, name]}
            contentStyle={{ borderRadius: 10, border: "1px solid hsl(var(--border))", background: "hsl(var(--popover))", fontSize: 12 }}
            itemStyle={{ color: "hsl(var(--foreground))" }}
            cursor={{ fill: "hsl(var(--foreground) / 0.05)" }}
          />
          {series.length > 1 && <Legend iconType="square" iconSize={9} wrapperStyle={{ fontSize: 12, paddingTop: 6 }} formatter={(v: string) => <span style={{ color: MUTED }}>{v}</span>} />}
          {series.map((s, i) => (
            <Bar
              key={s.key}
              dataKey={s.key}
              name={s.name}
              fill={s.color}
              stackId={stacked ? "all" : undefined}
              // Gap between stacked parts.
              stroke={stacked ? "hsl(var(--card))" : undefined}
              strokeWidth={stacked ? 1 : 0}
              radius={!stacked || i === series.length - 1 ? [4, 4, 0, 0] : 0}
              maxBarSize={20}
              isAnimationActive={false}
            />
          ))}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function PatientsChart({ data }: { data: { label: string; walkIns: number; clients: number }[] }) {
  return (
    <Columns
      data={data}
      stacked
      label="Patients per day over the last 14 days, walk-in and from clients"
      series={[
        { key: "walkIns", name: "Walk-in", color: GREEN },
        { key: "clients", name: "From clients", color: BLUE },
      ]}
    />
  );
}

export function SalesChart({ data }: { data: { label: string; billed: number; collected: number }[] }) {
  return (
    <Columns
      data={data}
      isMoney
      label="Billed and collected per day over the last 14 days"
      series={[
        { key: "billed", name: "Billed", color: GREEN },
        { key: "collected", name: "Collected", color: BLUE },
      ]}
    />
  );
}

export function HoursChart({ data }: { data: { label: string; count: number }[] }) {
  return <Columns data={data} label="Patients by hour of the day over the last 30 days" series={[{ key: "count", name: "Patients", color: GREEN }]} />;
}
