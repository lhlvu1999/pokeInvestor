"use client";

/** Portfolio value against what the coins you held had cost, day by day, with a hover readout. */

import { useMemo, useState } from "react";
import { buildPairChart, nearestIndex, type PairPoint } from "@/lib/calc/crypto_chart";
import { usd } from "./format";

const W = 720;
const H = 240;
const dollars = (v: number) => usd(Math.round(v * 100));

export function ValueChart({ points }: { points: PairPoint[] }) {
  const chart = useMemo(() => buildPairChart(points, { width: W, height: H }), [points]);
  const [hover, setHover] = useState<number | null>(null);
  if (!chart) return <p className="text-sm text-zinc-500">Not enough history yet to draw a chart.</p>;

  const i = hover ?? chart.points.length - 1;
  const p = chart.points[i];
  const gain = p.value - p.cost;
  const up = chart.points[chart.points.length - 1].value >= chart.points[chart.points.length - 1].cost;
  const color = up ? "#10b981" : "#f43f5e";

  return (
    <div>
      <div className="flex flex-wrap items-end gap-x-6 gap-y-1">
        <div>
          <div className="text-xs text-zinc-500">
            {new Date(p.t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" })} · value
          </div>
          <div className="text-2xl font-semibold tabular-nums">{dollars(p.value)}</div>
        </div>
        <div className="text-sm tabular-nums text-zinc-500">
          cost {dollars(p.cost)} ·{" "}
          <span className={gain >= 0 ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}>
            {gain >= 0 ? "+" : "−"}
            {dollars(Math.abs(gain))}
          </span>
        </div>
      </div>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full mt-3 touch-none"
        role="img"
        aria-label="Portfolio value against cost over time"
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(nearestIndex(chart.xs, ((e.clientX - r.left) / r.width) * W));
        }}
        onMouseLeave={() => setHover(null)}
      >
        <path d={chart.valueArea} fill={color} opacity={0.08} />
        <path d={chart.costPath} fill="none" stroke="#a1a1aa" strokeWidth={1.25} strokeDasharray="5 4" />
        <path d={chart.valuePath} fill="none" stroke={color} strokeWidth={1.75} strokeLinejoin="round" />
        {hover != null && (
          <g>
            <line x1={chart.xs[i]} x2={chart.xs[i]} y1={chart.padY} y2={H - chart.padY} stroke="#71717a" />
            <circle cx={chart.xs[i]} cy={chart.yOf(p.value)} r={3.5} fill={color} />
          </g>
        )}
      </svg>
      <div className="mt-2 flex gap-4 text-xs text-zinc-500">
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 h-0.5" style={{ background: color }} /> Value
        </span>
        <span className="flex items-center gap-1.5">
          <span className="inline-block w-4 border-t border-dashed border-zinc-400" /> Cost of what you held
        </span>
      </div>
    </div>
  );
}
