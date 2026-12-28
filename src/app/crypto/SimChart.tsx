"use client";

/** The replay in dollars: what each way of buying would have been worth, day by day, against the money spent. */

import { useMemo, useState } from "react";
import { nearestIndex } from "@/lib/calc/crypto_chart";
import { niceTicks } from "@/lib/calc/portfolio_chart";
import { formatCompactAmount } from "@/lib/currency";
import { usd } from "./format";

export type SimLine = { id: string; label: string; color: string; dashed?: boolean; points: { t: number; v: number }[] };

const W = 720;
const H = 270;
const PAD_L = 56;
const PAD_R = 16;
const PAD_T = 12;
const PAD_B = 12;
const MAX_POINTS = 500;

const day = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const dollars = (v: number) => usd(Math.round(v * 100));

/** At most MAX_POINTS evenly spaced indices, always keeping the first and last. */
function thinIndices(n: number): number[] {
  if (n <= MAX_POINTS) return Array.from({ length: n }, (_, i) => i);
  const out: number[] = [];
  for (let i = 0; i < MAX_POINTS; i++) out.push(Math.round((i * (n - 1)) / (MAX_POINTS - 1)));
  return out;
}

export function SimChart({ lines }: { lines: SimLine[] }) {
  const [hover, setHover] = useState<number | null>(null);

  const g = useMemo(() => {
    const base = lines[0]?.points ?? [];
    if (base.length < 2) return null;
    const idx = thinIndices(base.length);
    const all = lines.flatMap((l) => idx.map((i) => l.points[i]?.v).filter((v): v is number => v != null));
    const lo = Math.min(...all);
    const hi = Math.max(...all);
    const pad = (hi - lo) * 0.06 || hi * 0.05 || 1;
    const ticks = niceTicks(lo - pad, hi + pad, 4);
    const min = Math.min(ticks[0], lo - pad);
    const max = Math.max(ticks[ticks.length - 1], hi + pad);
    const t0 = base[0].t;
    const tN = base[base.length - 1].t;
    const x = (t: number) => PAD_L + ((t - t0) / (tN - t0 || 1)) * (W - PAD_L - PAD_R);
    const y = (v: number) => PAD_T + (1 - (v - min) / (max - min || 1)) * (H - PAD_T - PAD_B);
    const xs = idx.map((i) => x(base[i].t));
    const paths = lines.map((l) => idx.map((i, k) => `${k === 0 ? "M" : "L"}${xs[k].toFixed(1)} ${y(l.points[i].v).toFixed(1)}`).join(" "));
    return { idx, ticks, y, xs, paths };
  }, [lines]);

  if (!g) return <p className="text-sm text-zinc-500">Not enough history in this period to draw a chart.</p>;

  const k = hover ?? g.idx.length - 1;
  const i = g.idx[k];
  return (
    <div>
      <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2">
        <div className="text-xs text-zinc-500">{day(lines[0].points[i].t)}</div>
        <ul className="flex flex-wrap gap-x-5 gap-y-1">
          {lines.map((l) => (
            <li key={l.id} className="flex items-center gap-2 text-sm tabular-nums">
              <span className="inline-block w-4 h-0.5" style={{ background: l.dashed ? "transparent" : l.color, borderTop: l.dashed ? `2px dashed ${l.color}` : undefined }} aria-hidden />
              <span className="text-zinc-500">{l.label}</span>
              <span className="font-medium">{dollars(l.points[i].v)}</span>
            </li>
          ))}
        </ul>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full mt-3 touch-none"
        role="img"
        aria-label="What each way of buying would have been worth over time"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(nearestIndex(g.xs, ((e.clientX - r.left) / r.width) * W));
        }}
        onMouseLeave={() => setHover(null)}
      >
        {g.ticks.map((v) => (
          <g key={v}>
            <line x1={PAD_L} x2={W - PAD_R} y1={g.y(v)} y2={g.y(v)} className="stroke-zinc-200 dark:stroke-zinc-800" strokeWidth={1} />
            <text x={PAD_L - 8} y={g.y(v) + 3.5} textAnchor="end" className="fill-zinc-500 text-[10px] tabular-nums">
              {formatCompactAmount(Math.round(v * 100), "USD")}
            </text>
          </g>
        ))}
        {lines.map((l, n) => (
          <path key={l.id} d={g.paths[n]} fill="none" stroke={l.color} strokeWidth={l.dashed ? 1.25 : 1.75} strokeDasharray={l.dashed ? "5 4" : undefined} strokeLinejoin="round" />
        ))}
        {hover != null && (
          <g>
            <line x1={g.xs[k]} x2={g.xs[k]} y1={PAD_T} y2={H - PAD_B} className="stroke-zinc-400 dark:stroke-zinc-600" strokeWidth={1} />
            {lines.map((l) => (
              <circle key={l.id} cx={g.xs[k]} cy={g.y(l.points[i].v)} r={3.5} fill={l.color} />
            ))}
          </g>
        )}
      </svg>
    </div>
  );
}
