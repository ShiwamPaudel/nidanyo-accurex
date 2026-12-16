import { fmtDate } from "@/lib/datetime";

type Run = { id: string; value: number; zScore: number; status: string; runAt: Date | number; violations: string[] | null };

/** Levey-Jennings chart: control values against mean ±1/2/3 SD bands. */
export function LjChart({ runs, mean, sd, unit }: { runs: Run[]; mean: number; sd: number; unit?: string | null }) {
  const W = 760, H = 300, L = 58, R = 30, T = 14, B = 34;
  if (runs.length === 0) return <div className="flex h-56 items-center justify-center text-sm text-muted-foreground">No control runs in the last 30 days.</div>;
  const span = Math.max(3.6, ...runs.map((r) => Math.abs(r.zScore) + 0.4));
  const y = (z: number) => T + (H - T - B) * (1 - (z + span) / (2 * span));
  const x = (i: number) => (runs.length === 1 ? (L + W - R) / 2 : L + (W - L - R) * (i / (runs.length - 1)));
  const step = Math.max(1, Math.ceil(runs.length / 8));
  const fmt = (v: number) => (Math.abs(v) >= 100 ? v.toFixed(1) : Math.abs(v) >= 10 ? v.toFixed(2) : v.toFixed(3)).replace(/\.?0+$/, "");
  return (
    <svg viewBox={`0 0 ${W} ${H}`} width="100%" className="block" role="img" aria-label="Levey-Jennings control chart">
      {[[3, "hsl(var(--red-50))"], [2, "hsl(var(--amber-50))"], [1, "hsl(var(--green-50))"]].map(([k, c]) => (
        <rect key={k} x={L} y={y(+k)} width={W - L - R} height={y(-k) - y(+k)} fill={String(c)} />
      ))}
      {[-3, -2, -1, 0, 1, 2, 3].map((k) => (
        <g key={k}>
          <line x1={L} x2={W - R} y1={y(k)} y2={y(k)} stroke={k === 0 ? "hsl(var(--brand-700))" : "hsl(var(--border))"} strokeDasharray={k === 0 ? undefined : "4 4"} />
          <text x={L - 8} y={y(k) + 4} fontSize="11" textAnchor="end" fill="hsl(var(--muted-foreground))">{k === 0 ? `${fmt(mean)}` : `${k > 0 ? "+" : ""}${k}SD`}</text>
        </g>
      ))}
      <polyline fill="none" stroke="hsl(var(--brand-700))" strokeWidth="2" points={runs.map((r, i) => `${x(i)},${y(r.zScore)}`).join(" ")} />
      {runs.map((r, i) => {
        const c = r.status === "rejected" ? "hsl(var(--red-500))" : r.status === "warning" ? "hsl(var(--amber-600))" : "hsl(var(--brand-700))";
        return (
          <g key={r.id}>
            <circle cx={x(i)} cy={y(r.zScore)} r={r.status === "accepted" ? 4 : 6} fill={c} stroke="hsl(var(--card))" strokeWidth="1.5">
              <title>{`${fmtDate(r.runAt)} · ${fmt(r.value)}${unit ? ` ${unit}` : ""} (${r.zScore > 0 ? "+" : ""}${r.zScore.toFixed(1)} SD)${r.violations?.length ? ` · ${r.violations.join(", ")}` : ""}`}</title>
            </circle>
            {r.status !== "accepted" && (
              <text x={Math.min(x(i) + 10, W - R - 120)} y={y(r.zScore) + (r.zScore > 0 ? -8 : 16)} fontSize="11.5" fontWeight="700" fill={r.status === "rejected" ? "hsl(var(--red-700))" : "hsl(var(--amber-700))"}>
                {r.status === "rejected" ? `${r.violations?.join(", ")} · rejected` : "1-2s warning"}
              </text>
            )}
            {(i % step === 0 || (i === runs.length - 1 && i % step >= step / 2)) && (
              <text x={x(i)} y={H - 12} fontSize="11" textAnchor="middle" fill="hsl(var(--muted-foreground))">{fmtDate(r.runAt).replace(/,? \d{4}$/, "")}</text>
            )}
          </g>
        );
      })}
    </svg>
  );
}
