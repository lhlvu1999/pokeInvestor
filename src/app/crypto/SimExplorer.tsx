"use client";

/**
 * The simulator's workbench. Pick a day (drag the slider, or move over any chart) and the table shows, for every way of
 * buying side by side: how much was put in, what the coins and the cash were worth, profit on the money put in, and how the
 * average cost compared with the price. Below, three charts for the selected way of buying share that same day: money put
 * in against what it was worth, the price against your average cost with each buy and sell marked, and the fall from the peak.
 */

import { useMemo, useState } from "react";
import { Button, Card } from "@/components/ui";
import { formatQuantity, formatUsdPrice } from "@/lib/calc/crypto";
import { nearestIndex } from "@/lib/calc/crypto_chart";
import { niceTicks } from "@/lib/calc/portfolio_chart";
import { formatCompactAmount } from "@/lib/currency";
import { STRATEGY_INFO, type StrategyKey } from "@/lib/calc/crypto_strategies";
import type { ExplorerRun } from "@/lib/server/crypto_sim";
import { pct, signed, tone, usd } from "./format";

const W = 720;
const PAD_L = 56;
const PAD_R = 14;
const PAD_T = 10;
const PAD_B = 10;

const money = (v: number) => usd(Math.round(v * 100));
const day = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const TRADE_ROWS = 12;

type Line = { id: string; label: string; color: string; values: number[]; dashed?: boolean; step?: boolean; skipWhere?: (i: number) => boolean };

/** One linked chart: lines on a shared time axis, a crosshair at the chosen day, optional buy/sell markers. */
function Plot({
  title,
  hint,
  ts,
  idx,
  onPick,
  lines,
  height = 170,
  includeZero = false,
  fmtTick,
  markers,
}: {
  title: string;
  hint: string;
  ts: number[];
  idx: number;
  onPick: (i: number) => void;
  lines: Line[];
  height?: number;
  includeZero?: boolean;
  fmtTick: (v: number) => string;
  markers?: { t: number; y: number; kind: "buy" | "sell" }[];
}) {
  const g = useMemo(() => {
    const vals = lines.flatMap((l) => l.values.filter((v, i) => Number.isFinite(v) && !l.skipWhere?.(i)));
    if (vals.length === 0) return null;
    let lo = Math.min(...vals, ...(includeZero ? [0] : []));
    let hi = Math.max(...vals, ...(includeZero ? [0] : []));
    const pad = (hi - lo) * 0.06 || Math.abs(hi) * 0.05 || 1;
    lo -= includeZero && lo >= 0 ? 0 : pad;
    hi += includeZero && hi <= 0 ? 0 : pad;
    const ticks = niceTicks(lo, hi, 3);
    const min = Math.min(ticks[0], lo);
    const max = Math.max(ticks[ticks.length - 1], hi);
    const t0 = ts[0];
    const tN = ts[ts.length - 1];
    const x = (t: number) => PAD_L + ((t - t0) / (tN - t0 || 1)) * (W - PAD_L - PAD_R);
    const y = (v: number) => PAD_T + (1 - (v - min) / (max - min || 1)) * (height - PAD_T - PAD_B);
    const xs = ts.map(x);
    const paths = lines.map((l) => {
      let d = "";
      let pen = false;
      let prevY = "";
      l.values.forEach((v, i) => {
        if (!Number.isFinite(v) || l.skipWhere?.(i)) {
          pen = false;
          return;
        }
        const px = xs[i].toFixed(1);
        const py = y(v).toFixed(1);
        d += pen ? (l.step ? `L${px} ${prevY} L${px} ${py}` : `L${px} ${py}`) : `M${px} ${py}`;
        pen = true;
        prevY = py;
      });
      return d;
    });
    return { ticks, x, y, xs, paths };
  }, [lines, ts, height, includeZero]);

  if (!g) return null;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h3 className="text-sm font-medium">{title}</h3>
        <ul className="flex flex-wrap gap-x-4 gap-y-0.5 text-xs">
          {lines.map((l) => (
            <li key={l.id} className="flex items-center gap-1.5 tabular-nums">
              <span className="inline-block w-3 h-0.5" style={{ background: l.dashed ? "transparent" : l.color, borderTop: l.dashed ? `2px dashed ${l.color}` : undefined }} aria-hidden />
              <span className="text-zinc-500">{l.label}</span>
              <span className="font-medium">{Number.isFinite(l.values[idx]) && !l.skipWhere?.(idx) ? fmtTick(l.values[idx]) : "—"}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="text-xs text-zinc-500 mt-0.5">{hint}</p>
      <svg
        viewBox={`0 0 ${W} ${height}`}
        className="w-full mt-2 touch-none"
        role="img"
        aria-label={`${title}, on ${day(ts[idx])}`}
        onPointerMove={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onPick(nearestIndex(g.xs, ((e.clientX - r.left) / r.width) * W));
        }}
        onPointerDown={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          onPick(nearestIndex(g.xs, ((e.clientX - r.left) / r.width) * W));
        }}
      >
        {g.ticks.map((v) => (
          <g key={v}>
            <line x1={PAD_L} x2={W - PAD_R} y1={g.y(v)} y2={g.y(v)} className="stroke-zinc-200 dark:stroke-zinc-800" strokeWidth={1} />
            <text x={PAD_L - 8} y={g.y(v) + 3.5} textAnchor="end" className="fill-zinc-500 text-[10px] tabular-nums">
              {fmtTick(v)}
            </text>
          </g>
        ))}
        {includeZero && <line x1={PAD_L} x2={W - PAD_R} y1={g.y(0)} y2={g.y(0)} className="stroke-zinc-400 dark:stroke-zinc-600" strokeWidth={1} />}
        {lines.map((l, n) => (
          <path key={l.id} d={g.paths[n]} fill="none" stroke={l.color} strokeWidth={l.dashed ? 1.25 : 1.75} strokeDasharray={l.dashed ? "5 4" : undefined} strokeLinejoin="round" />
        ))}
        {markers?.map((m, k) => (
          <path
            key={k}
            d={m.kind === "buy" ? `M${g.x(m.t) - 3.5} ${g.y(m.y) + 6} L${g.x(m.t) + 3.5} ${g.y(m.y) + 6} L${g.x(m.t)} ${g.y(m.y) - 0.5} Z` : `M${g.x(m.t) - 3.5} ${g.y(m.y) - 6} L${g.x(m.t) + 3.5} ${g.y(m.y) - 6} L${g.x(m.t)} ${g.y(m.y) + 0.5} Z`}
            fill={m.kind === "buy" ? "#22c58b" : "#f0566a"}
            opacity={0.9}
          />
        ))}
        <line x1={g.xs[idx]} x2={g.xs[idx]} y1={PAD_T} y2={height - PAD_B} className="stroke-zinc-500" strokeWidth={1} />
        {lines.map((l) => (Number.isFinite(l.values[idx]) && !l.skipWhere?.(idx) ? <circle key={l.id} cx={g.xs[idx]} cy={g.y(l.values[idx])} r={3.5} fill={l.color} /> : null))}
      </svg>
    </div>
  );
}

export function SimExplorer({ runs, colors, exportQuery }: { runs: ExplorerRun[]; colors: readonly string[]; exportQuery: string }) {
  const [sel, setSel] = useState(0);
  const n = runs[0]?.t.length ?? 0;
  const [idx, setIdx] = useState(Math.max(0, n - 1));
  const [allTrades, setAllTrades] = useState(false);
  const run = runs[Math.min(sel, runs.length - 1)];
  const ts = run.t;
  const color = colors[Math.min(sel, runs.length - 1) % colors.length];

  const avgCost = useMemo(() => run.costBasis.map((b, i) => (run.coins[i] > 0 ? b / run.coins[i] : NaN)), [run]);
  const drawdown = useMemo(() => {
    const out: number[] = [];
    let peak = -Infinity;
    for (const v of run.value) {
      peak = Math.max(peak, v);
      out.push(v / peak - 1);
    }
    return out;
  }, [run]);
  const markers = useMemo(
    () => run.trades.filter((t) => t.t >= ts[0] && t.t <= ts[ts.length - 1]).slice(0, 400).map((t) => ({ t: t.t, y: t.price, kind: t.kind })),
    [run, ts],
  );

  const showSales = runs.some((r) => r.trades.some((t) => t.kind === "sell"));
  const rows: { label: string; hint?: string; get: (r: ExplorerRun, i: number) => React.ReactNode; strong?: boolean }[] = [
    { label: "Money put in so far", hint: "Your own money moved into the coin. Money sold and bought back is not counted twice.", get: (r, i) => money(r.putIn[i]), strong: true },
    { label: "What it is worth", hint: "What the money put in has become: coins, plus any cash from sales", get: (r, i) => money(r.worth[i]), strong: true },
    {
      label: "Profit or loss on it",
      hint: "What it is worth minus what was put in",
      get: (r, i) => {
        const p = r.worth[i] - r.putIn[i];
        const f = r.putIn[i] > 0 ? p / r.putIn[i] : null;
        return (
          <span className={tone(p)}>
            {signed(Math.round(p * 100))}
            {f != null && <span className="block text-xs">{pct(f)}</span>}
          </span>
        );
      },
    },
    { label: "Coins held", get: (r, i) => formatQuantity(r.coins[i]) },
    ...(showSales ? [{ label: "Cash from sales", hint: "Money that was in the coin and is out for now", get: (r: ExplorerRun, i: number) => money(r.saleCash[i]) }] : []),
    { label: "Not put in yet", hint: "The part of your amount still waiting to be used", get: (r, i) => money(Math.max(0, r.budget - r.putIn[i])) },
    { label: "Whole amount", hint: "What it is worth plus the part not put in yet", get: (r, i) => money(r.value[i]) },
    {
      label: "Whole amount vs start",
      hint: "Total worth against the amount you began with",
      get: (r, i) => {
        const d = r.value[i] - r.budget;
        return (
          <span className={tone(d)}>
            {signed(Math.round(d * 100))}
            <span className="block text-xs">{pct(d / r.budget)}</span>
          </span>
        );
      },
    },
    {
      label: "Average cost of coins held",
      hint: "What the coins held cost per coin, fees included",
      get: (r, i) => {
        const a = r.coins[i] > 0 ? r.costBasis[i] / r.coins[i] : null;
        if (a == null) return <span className="text-zinc-400">none held</span>;
        const f = r.price[i] / a - 1;
        return (
          <span>
            {formatUsdPrice(a)}
            <span className={`block text-xs ${tone(f * 100)}`}>price {pct(f)}</span>
          </span>
        );
      },
    },
  ];

  const trades = run.trades;
  const shown = allTrades ? trades : trades.slice(0, TRADE_ROWS);
  const cum: number[] = [];
  for (const t of trades) cum.push((cum[cum.length - 1] ?? 0) + t.own);

  return (
    <div className="flex flex-col gap-5">
      <Card className="p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div>
            <div className="text-xs text-zinc-500">Day shown</div>
            <div className="text-lg font-semibold tabular-nums">{day(ts[idx])}</div>
            <div className="text-xs text-zinc-500 tabular-nums">Price {formatUsdPrice(run.price[idx])}</div>
          </div>
          <div className="flex-1 min-w-56 max-w-xl">
            <label htmlFor="sim-day" className="sr-only">
              Day shown
            </label>
            <input id="sim-day" type="range" min={0} max={n - 1} step={1} value={idx} onChange={(e) => setIdx(Number(e.target.value))} className="w-full accent-[var(--accent)]" />
            <div className="flex justify-between text-[11px] text-zinc-500 tabular-nums">
              <span>{day(ts[0])}</span>
              <span>Drag, or move over any chart below</span>
              <span>{day(ts[n - 1])}</span>
            </div>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-zinc-500 text-right">
                <th className="px-3 py-2 text-left font-medium min-w-40">On this day</th>
                {runs.map((r, k) => (
                  <th key={r.id} className={`px-3 py-2 font-medium min-w-28 ${k === sel ? "text-zinc-900 dark:text-zinc-100" : ""}`}>
                    <button type="button" onClick={() => setSel(k)} className="inline-flex items-center gap-1.5 text-right hover:underline underline-offset-2" aria-pressed={k === sel}>
                      <span className="inline-block w-2 h-2 rounded-full" style={{ background: colors[k % colors.length] }} aria-hidden />
                      <span title={r.label}>{STRATEGY_INFO[r.id as StrategyKey]?.name ?? r.label}</span>
                    </button>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.label} className="border-t border-zinc-100 dark:border-zinc-800">
                  <td className="px-3 py-2" title={row.hint}>
                    <span className={row.strong ? "font-medium" : ""}>{row.label}</span>
                  </td>
                  {runs.map((r, k) => (
                    <td key={r.id} className={`px-3 py-2 text-right tabular-nums ${row.strong ? "font-medium" : ""} ${k === sel ? "bg-accent/5" : ""}`}>
                      {row.get(r, idx)}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-zinc-500">Click a column heading to chart that way of buying below. Hover a row name for what it means.</p>
      </Card>

      <Card className="p-5 flex flex-col gap-6">
        <div className="flex items-center gap-2 text-sm">
          <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: color }} aria-hidden />
          <span className="font-medium">{run.label}</span>
        </div>
        <Plot
          title="Money put in against what it is worth"
          hint="The gap between the solid purple line and the dashed line is the profit or loss, to the dollar. The thin green line adds the part of your amount not put in yet."
          ts={ts}
          idx={idx}
          onPick={setIdx}
          fmtTick={(v) => (Math.abs(v) >= 10_000 ? formatCompactAmount(Math.round(v * 100), "USD") : money(v))}
          lines={[
            { id: "whole", label: "Whole amount", color: "#22c58b", values: run.value },
            { id: "worth", label: "What it is worth", color: "#6c7bff", values: run.worth },
            { id: "put", label: "Put in", color: "#8b92a5", dashed: true, step: true, values: run.putIn },
          ]}
        />
        <Plot
          title="Price against your average cost"
          hint="Triangles mark buys (up, green) and sales (down, red). The amber line is what the coins you held cost on average; the price above it means those coins were in profit."
          ts={ts}
          idx={idx}
          onPick={setIdx}
          height={190}
          fmtTick={(v) => formatUsdPrice(v)}
          markers={markers}
          lines={[
            { id: "price", label: "Price", color: "#8b92a5", values: run.price },
            { id: "avg", label: "Average cost", color: "#f5a524", step: true, values: avgCost, skipWhere: (i) => !(run.coins[i] > 0) },
          ]}
        />
        <Plot
          title="Fall from the highest point so far"
          hint="How far total worth stood below its best level up to each day. Zero means a new high."
          ts={ts}
          idx={idx}
          onPick={setIdx}
          height={140}
          includeZero
          fmtTick={(v) => pct(v)}
          lines={[{ id: "dd", label: "Below its high", color: "#f0566a", values: drawdown }]}
        />
      </Card>

      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-medium">Every trade: {run.label}</h3>
            <p className="text-xs text-zinc-500 mt-0.5">
              {trades.length} trade{trades.length === 1 ? "" : "s"}. Fees are included in the amounts spent.
            </p>
          </div>
          <a
            href={`/api/crypto/simulate/trades?${exportQuery}&strategy=${run.id}`}
            className="inline-flex h-9 items-center rounded-lg border border-zinc-300 dark:border-zinc-700 px-3 text-sm font-medium hover:bg-zinc-50 dark:hover:bg-zinc-800"
          >
            Download CSV
          </a>
        </div>
        {trades.length === 0 ? (
          <p className="mt-3 text-sm text-zinc-500">This way of buying made no trades in this period.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-zinc-500 text-right">
                  <th className="px-3 py-2 text-left font-medium">Date</th>
                  <th className="px-3 py-2 text-left font-medium">Action</th>
                  <th className="px-3 py-2 font-medium">Price</th>
                  <th className="px-3 py-2 font-medium">Amount</th>
                  <th className="px-3 py-2 font-medium">Coins</th>
                  <th className="px-3 py-2 font-medium">Fee</th>
                  <th className="px-3 py-2 font-medium">Own money put in so far</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((t, k) => (
                  <tr key={k} className="border-t border-zinc-100 dark:border-zinc-800">
                    <td className="px-3 py-2 tabular-nums">{day(t.t)}</td>
                    <td className={`px-3 py-2 ${t.kind === "buy" ? "text-emerald-600 dark:text-emerald-400" : "text-rose-600 dark:text-rose-400"}`}>{t.kind === "buy" ? "Buy" : "Sell"}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatUsdPrice(t.price)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(t.dollars)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{formatQuantity(t.coins)}</td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-500">{money(t.fee)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{money(cum[k])}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            {trades.length > TRADE_ROWS && (
              <div className="mt-3">
                <Button type="button" variant="ghost" onClick={() => setAllTrades((v) => !v)}>
                  {allTrades ? "Show fewer" : `Show all ${trades.length} trades`}
                </Button>
              </div>
            )}
          </div>
        )}
      </Card>
    </div>
  );
}
