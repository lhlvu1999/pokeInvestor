"use client";

/**
 * How each compared coin moved from the same starting day: every line starts at 0% and shows the
 * change since then, so a $0.50 coin and a $50,000 coin can be read on one scale. Range buttons
 * switch between a week and a year without another request; hover for each coin's figure that day.
 */

import { useMemo, useState } from "react";
import { alignRebased, type CompareSeries } from "@/lib/calc/crypto_compare";
import { nearestIndex } from "@/lib/calc/crypto_chart";
import { niceTicks } from "@/lib/calc/portfolio_chart";
import { COMPARE_COLORS } from "./compareColors";
import { pct, tone } from "./format";

export type CompareLine = { id: string; symbol: string; name: string; points: { t: number; price: number }[] };

const RANGES = [
  { days: 7, label: "7d" },
  { days: 30, label: "30d" },
  { days: 90, label: "90d" },
  { days: 365, label: "1y" },
] as const;

const W = 720;
const H = 280;
const PAD_L = 52;
const PAD_R = 16;
const PAD_T = 12;
const PAD_B = 12;

const signedPct = (v: number) => pct(v / 100);
const day = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

export function CompareChart({ lines }: { lines: CompareLine[] }) {
  const [days, setDays] = useState<number>(90);
  const [hover, setHover] = useState<number | null>(null);

  const aligned = useMemo(() => {
    const series: CompareSeries[] = lines.map((l) => ({ id: l.id, points: l.points }));
    return alignRebased(series, days);
  }, [lines, days]);

  const geometry = useMemo(() => {
    if (!aligned) return null;
    const all = aligned.lines.flatMap((l) => l.values);
    const lo = Math.min(0, ...all);
    const hi = Math.max(0, ...all);
    const pad = (hi - lo) * 0.06 || 1;
    const ticks = niceTicks(lo - pad, hi + pad, 4);
    const min = Math.min(ticks[0], lo - pad);
    const max = Math.max(ticks[ticks.length - 1], hi + pad);
    const t0 = aligned.t[0];
    const tN = aligned.t[aligned.t.length - 1];
    const x = (t: number) => PAD_L + ((t - t0) / (tN - t0 || 1)) * (W - PAD_L - PAD_R);
    const y = (v: number) => PAD_T + (1 - (v - min) / (max - min || 1)) * (H - PAD_T - PAD_B);
    const xs = aligned.t.map(x);
    const paths = aligned.lines.map((l) => l.values.map((v, i) => `${i === 0 ? "M" : "L"}${xs[i].toFixed(1)} ${y(v).toFixed(1)}`).join(" "));
    return { ticks, x, y, xs, paths };
  }, [aligned]);

  const ranges = (
    <div className="flex gap-1" role="group" aria-label="Compare range">
      {RANGES.map((r) => (
        <button
          key={r.days}
          type="button"
          aria-pressed={r.days === days}
          onClick={() => {
            setDays(r.days);
            setHover(null);
          }}
          className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
            r.days === days
              ? "bg-zinc-900 text-white dark:bg-accent dark:text-zinc-950"
              : "text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          }`}
        >
          {r.label}
        </button>
      ))}
    </div>
  );

  if (!aligned || !geometry) {
    return (
      <div>
        <div className="flex justify-end">{ranges}</div>
        <p className="text-sm text-zinc-500 py-12 text-center">Not enough shared price history for this range. Try a longer one, or a coin with a longer history.</p>
      </div>
    );
  }

  const i = hover ?? aligned.t.length - 1;
  const readout = aligned.lines
    .map((l, k) => ({ line: lines[k], v: l.values[i], color: COMPARE_COLORS[k % COMPARE_COLORS.length] }))
    .sort((a, b) => b.v - a.v);

  return (
    <div>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-xs text-zinc-500">{hover == null ? `Change since ${day(aligned.t[0])}` : day(aligned.t[i])}</div>
          <ul className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1">
            {readout.map((r) => (
              <li key={r.line.id} className="flex items-center gap-2 text-sm tabular-nums">
                <span className="inline-block w-3 h-0.5 rounded" style={{ background: r.color }} aria-hidden />
                <span className="font-medium">{r.line.symbol}</span>
                <span className={tone(r.v)}>{r.v === 0 && hover == null ? "0.0%" : signedPct(r.v)}</span>
              </li>
            ))}
          </ul>
        </div>
        {ranges}
      </div>

      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="w-full mt-3 touch-none"
        role="img"
        aria-label={`Change in percent since ${day(aligned.t[0])} for ${lines.map((l) => l.symbol).join(", ")}`}
        onMouseMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setHover(nearestIndex(geometry.xs, ((e.clientX - r.left) / r.width) * W));
        }}
        onMouseLeave={() => setHover(null)}
      >
        {geometry.ticks.map((v) => (
          <g key={v}>
            <line x1={PAD_L} x2={W - PAD_R} y1={geometry.y(v)} y2={geometry.y(v)} className="stroke-zinc-200 dark:stroke-zinc-800" strokeWidth={1} />
            <text x={PAD_L - 8} y={geometry.y(v) + 3.5} textAnchor="end" className="fill-zinc-500 text-[10px] tabular-nums">
              {v > 0 ? "+" : ""}
              {Math.round(v)}%
            </text>
          </g>
        ))}
        <line x1={PAD_L} x2={W - PAD_R} y1={geometry.y(0)} y2={geometry.y(0)} className="stroke-zinc-400 dark:stroke-zinc-600" strokeWidth={1} strokeDasharray="4 3" />
        {geometry.paths.map((d, k) => (
          <path key={lines[k].id} d={d} fill="none" stroke={COMPARE_COLORS[k % COMPARE_COLORS.length]} strokeWidth={1.75} strokeLinejoin="round" />
        ))}
        {hover != null && (
          <g>
            <line x1={geometry.xs[i]} x2={geometry.xs[i]} y1={PAD_T} y2={H - PAD_B} className="stroke-zinc-400 dark:stroke-zinc-600" strokeWidth={1} />
            {aligned.lines.map((l, k) => (
              <circle key={l.id} cx={geometry.xs[i]} cy={geometry.y(l.values[i])} r={3.5} fill={COMPARE_COLORS[k % COMPARE_COLORS.length]} />
            ))}
          </g>
        )}
      </svg>
      <p className="mt-2 text-xs text-zinc-500">
        Every line starts at 0% on the first day all of these coins have a price. A coin that listed recently shortens the range for all of them.
      </p>
    </div>
  );
}
