"use client";

/**
 * A coin's price over 24h to 1y, with your average cost and price targets as reference
 * lines. Loads on demand (one CoinGecko request per coin and range, kept for 5 minutes).
 * Point at the line, or press and slide a finger along it, to read the price at that moment
 * and how far the latest price is from it.
 */

import { useEffect, useMemo, useState, type PointerEvent } from "react";
import { getCoinHistory } from "@/lib/server/crypto_actions";
import { formatUsdPrice } from "@/lib/calc/crypto";
import { buildChart, changeSince, nearestIndex, RANGES, type ChartLevel, type ChartPoint } from "@/lib/calc/crypto_chart";
import { pct, tone } from "./format";

const W = 640;
const H = 220;

const LEVEL_STYLE: Record<ChartLevel["kind"], string> = {
  cost: "#a1a1aa",
  below: "#10b981",
  above: "#f59e0b",
};

function when(t: number, days: number): string {
  const d = new Date(t);
  return days <= 1
    ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString([], { month: "short", day: "numeric", year: days > 90 ? "numeric" : undefined });
}

export function PriceChart({
  coinId,
  symbol,
  levels,
  initialDays = 30,
}: {
  coinId: string;
  symbol: string;
  levels?: ChartLevel[];
  initialDays?: number;
}) {
  const [days, setDays] = useState<number>(initialDays);
  const [loaded, setLoaded] = useState<{ key: string; points: ChartPoint[]; error: string | null } | null>(null);
  const [hover, setHover] = useState<number | null>(null);
  const key = `${coinId}:${days}`;

  useEffect(() => {
    let live = true;
    getCoinHistory(coinId, days).then((res) => {
      if (!live) return;
      setLoaded(res.ok ? { key, points: res.data, error: null } : { key, points: [], error: res.error });
    });
    return () => {
      live = false;
    };
  }, [coinId, days, key]);

  const ready = loaded?.key === key ? loaded : null;
  const chart = useMemo(
    () => (ready ? buildChart(ready.points, { width: W, height: H, levels }) : null),
    [ready, levels],
  );
  const idx = chart && hover != null ? Math.min(hover, chart.points.length - 1) : null;
  const shown = chart ? chart.points[idx ?? chart.points.length - 1] : null;
  const up = chart ? chart.changePct >= 0 : true;
  const color = up ? "#10b981" : "#f43f5e";
  const since = chart && shown && idx != null ? changeSince(shown, chart.last) : null;

  function onPoint(e: PointerEvent<SVGSVGElement>) {
    if (!chart) return;
    const r = e.currentTarget.getBoundingClientRect();
    setHover(nearestIndex(chart.xs, ((e.clientX - r.left) / r.width) * W));
  }

  return (
    <div>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <div className="text-2xl font-semibold tabular-nums">{shown ? formatUsdPrice(shown.price) : "—"}</div>
          {/* Two lines are always kept free, so the chart does not jump when the second one appears. */}
          <div className="text-xs leading-4 text-zinc-500 tabular-nums h-8">
            {shown && chart && since == null && (
              <span className={tone(chart.changePct * 100)}>{pct(chart.changePct)} over this range</span>
            )}
            {shown && chart && since != null && (
              <>
                <div>{when(shown.t, days)}</div>
                <div>
                  <span className={`font-medium ${tone(since * 100)}`}>{pct(since)} since then</span> · now {formatUsdPrice(chart.last.price)}
                </div>
              </>
            )}
          </div>
        </div>
        <div className="flex gap-1" role="group" aria-label={`${symbol} chart range`}>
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
      </div>

      <div className="mt-3 relative" style={{ aspectRatio: `${W} / ${H}` }}>
        {!ready && <div className="absolute inset-0 grid place-items-center text-sm text-zinc-400">Loading chart…</div>}
        {ready?.error && (
          <div className="absolute inset-0 grid place-items-center text-sm text-rose-600 dark:text-rose-400 text-center px-4">
            {ready.error}
          </div>
        )}
        {ready && !ready.error && !chart && (
          <div className="absolute inset-0 grid place-items-center text-sm text-zinc-400">No price history for this range.</div>
        )}
        {chart && (
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="w-full h-full touch-pan-y select-none"
            role="img"
            aria-label={`${symbol} price chart`}
            onPointerDown={onPoint}
            onPointerMove={onPoint}
            onPointerLeave={() => setHover(null)}
            onPointerCancel={() => setHover(null)}
          >
            <path d={chart.area} fill={color} opacity={0.08} />
            {chart.levels.map((l) => (
              <g key={`${l.kind}-${l.price}`}>
                <line x1={0} x2={W} y1={l.y} y2={l.y} stroke={LEVEL_STYLE[l.kind]} strokeDasharray="5 4" strokeWidth={1} />
                <text x={W - 4} y={l.y < 16 ? l.y + 13 : l.y - 4} textAnchor="end" fontSize={11} fill={LEVEL_STYLE[l.kind]}>
                  {l.label} {formatUsdPrice(l.price)}
                </text>
              </g>
            ))}
            <path d={chart.path} fill="none" stroke={color} strokeWidth={1.75} strokeLinejoin="round" />
            {idx != null && (
              <g>
                <line x1={chart.xs[idx]} x2={chart.xs[idx]} y1={chart.padY} y2={H - chart.padY} stroke="#71717a" strokeWidth={1} />
                <circle cx={chart.xs[idx]} cy={chart.yOf(chart.points[idx].price)} r={3.5} fill={color} />
              </g>
            )}
          </svg>
        )}
      </div>

      {chart && (
        <div className="mt-2 flex justify-between text-xs text-zinc-500 tabular-nums flex-wrap gap-x-4">
          <span>Low {formatUsdPrice(chart.low.price)}</span>
          <span>High {formatUsdPrice(chart.high.price)}</span>
          {chart.offChart.map((l) => (
            <span key={`${l.kind}-${l.price}`}>
              {l.label} {formatUsdPrice(l.price)} (off chart)
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
