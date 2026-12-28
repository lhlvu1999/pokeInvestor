"use client";

import Link from "next/link";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import {
  CHART_RANGES,
  changeOver,
  compactAxisLabels,
  niceTicks,
  pointsInRange,
  smoothPath,
  splitChange,
  thinPoints,
  toTimeline,
  valueDomain,
  type ChartRange,
  type TimelinePoint,
} from "@/lib/calc/portfolio_chart";
import { formatAmount, formatCompactAmount } from "@/lib/currency";
import { bridgeTotal, switchWorthSaying } from "@/lib/calc/value_bridge";
import type {
  PortfolioValuePoint,
  ValueBridge,
} from "@/lib/server/portfolio";

type Props = {
  data: PortfolioValuePoint[];
  currency: string;
  /**
   * What made the value change over a range, by the start of the range. When the range
   * shown has one, a short list under the change figure splits the change into its causes.
   */
  bridges?: ValueBridge[];
};

/** "+₫54.5M" / "−₫28.6M": the amount with its sign. */
function signed(amount: number, currency: string): string {
  return `${amount > 0 ? "+" : amount < 0 ? "−" : ""}${formatAmount(Math.abs(amount), currency)}`;
}

// The value line takes the theme accent; cost is a quieter grey-blue (both set in globals.css).
const ORANGE = "var(--chart-line)";
const BLUE = "var(--chart-cost)";
const HEIGHT = 240;
const PAD_TOP = 14;
const PAD_BOTTOM = 14;
const PAD_RIGHT = 18;
const GRID_COLUMNS = 12;

/**
 * Portfolio value over time: market value as a smooth orange line over a dotted fill,
 * and what you paid (cost basis) as a dashed blue line, with range buttons (1D to MAX)
 * and the change over the chosen range above it.
 *
 * Both lines share one vertical scale that runs from just below the lowest value in
 * the range to just above the highest, not from zero, so a few percent of movement is
 * visible. The gap between the lines is your unrealised gain. Cost exists for your
 * whole history, so on long ranges it starts before the value line does (prices were
 * only recorded later). Hover (or touch) for the exact figures. Before any price
 * exists, cost basis is the only line.
 */
export function PortfolioValueChart({ data, currency, bridges = [] }: Props) {
  const ids = useId().replace(/:/g, "");
  const boxRef = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [range, setRange] = useState<ChartRange>("1M");
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const measure = () => setWidth(Math.max(280, Math.round(el.clientWidth)));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const hasMarket = data.some((d) => d.marketValue != null);
  const timeline = useMemo(() => toTimeline(data), [data]);
  // The newest snapshot is "now" (the server ends the series there), so the ranges
  // are the same on the server and in the browser.
  const now = timeline.length > 0 ? timeline[timeline.length - 1].t : 0;

  // The main (orange) line is market value, or cost basis until any price exists.
  const mainOf = (p: TimelinePoint): number | null =>
    hasMarket ? p.market : p.cost;

  const shown = useMemo(
    () =>
      thinPoints(
        pointsInRange(timeline, range, now),
        Math.max(40, Math.floor(width / 4)),
      ),
    [timeline, range, now, width],
  );
  const main = shown.filter((p) => mainOf(p) != null);

  if (data.length === 0) {
    return (
      <div className="text-sm text-zinc-500">
        No transactions yet — add some to see the portfolio value chart.
      </div>
    );
  }

  const enough = (r: ChartRange) =>
    pointsInRange(timeline, r, now).filter((p) => mainOf(p) != null).length >=
    2;
  const phrase = CHART_RANGES.find((r) => r.key === range)?.phrase ?? "";
  // The change is read from every point in the range, not from the thinned ones that are
  // drawn: thinning is for the picture, and it can start a day or two after the range does.
  const rangeMain = pointsInRange(timeline, range, now).filter(
    (p) => mainOf(p) != null,
  );
  const change = changeOver(rangeMain.map((p) => ({ v: mainOf(p) as number })));
  // Where the money put in is tracked, the headline is what prices did; what you added is said separately.
  const a0 = rangeMain[0];
  const a1 = rangeMain[rangeMain.length - 1];
  const split =
    hasMarket && rangeMain.length >= 2 && a0.netIn != null && a1.netIn != null
      ? splitChange(
          { value: a0.market as number, netIn: a0.netIn },
          { value: a1.market as number, netIn: a1.netIn },
        )
      : null;
  const headline = split ? { abs: split.market, pct: split.pct } : change;
  // The change is not all performance: stock bought or sold, a change of price source,
  // and items that had no price at the start all move it too. Split it up.
  const bridge =
    hasMarket && change && rangeMain.length >= 2
      ? (bridges.find((n) => n.fromT === rangeMain[0].t) ?? null)
      : null;
  const startValue = bridge ? (mainOf(rangeMain[0]) as number) : 0;
  const switchHeadline =
    bridge != null && switchWorthSaying(bridge, startValue);

  const pills = (
    <div
      role="group"
      aria-label="Chart range"
      className="mx-auto mt-3 flex w-fit gap-0.5 rounded-xl bg-zinc-100 p-1 dark:bg-zinc-900"
    >
      {CHART_RANGES.map((r) => {
        const active = r.key === range;
        const ok = enough(r.key);
        return (
          <button
            key={r.key}
            type="button"
            aria-pressed={active}
            disabled={!ok}
            onClick={() => {
              setRange(r.key);
              setHover(null);
            }}
            className={`rounded-lg px-3 py-1.5 text-xs font-semibold tracking-wider transition-colors disabled:cursor-not-allowed disabled:opacity-40 sm:px-4 ${
              active
                ? "bg-white text-zinc-900 shadow-sm dark:bg-zinc-800 dark:text-white"
                : "text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100"
            }`}
          >
            {r.key}
          </button>
        );
      })}
    </div>
  );

  // Not enough history for this range: say so, keep the buttons so another can be picked.
  if (main.length < 2) {
    return (
      <div className="w-full">
        <div className="text-sm text-zinc-500">
          Not enough price history for this range yet.
        </div>
        {pills}
      </div>
    );
  }

  // One scale for both lines.
  const scaleValues = shown.flatMap((p) => {
    const v = mainOf(p);
    return [...(v != null ? [v] : []), ...(hasMarket ? [p.cost] : [])];
  });
  const { lo, hi } = valueDomain(scaleValues);
  const ticks = niceTicks(lo, hi, 4);
  // Phones get short labels (₫1.85B); wider screens get the full number, unless short
  // ones are already distinct.
  const short = compactAxisLabels(ticks, currency);
  const medium = ticks.map((t) => formatCompactAmount(t, currency));
  const labels =
    width < 520
      ? short
      : new Set(medium).size === medium.length
        ? medium
        : ticks.map((t) => formatAmount(t, currency));
  const padLeft = Math.min(
    110,
    Math.max(48, Math.max(...labels.map((l) => l.length)) * 6.4 + 14),
  );

  const innerW = width - padLeft - PAD_RIGHT;
  const innerH = HEIGHT - PAD_TOP - PAD_BOTTOM;
  const t0 = shown[0].t;
  const t1 = shown[shown.length - 1].t;
  const xFor = (t: number) =>
    padLeft + (t1 === t0 ? innerW / 2 : ((t - t0) / (t1 - t0)) * innerW);
  const yFor = (v: number) => PAD_TOP + ((hi - v) / (hi - lo)) * innerH;

  const mainPts = main.map((p) => ({
    x: xFor(p.t),
    y: yFor(mainOf(p) as number),
  }));
  const line = smoothPath(mainPts);
  const bottom = PAD_TOP + innerH;
  const area = `${line} L ${mainPts[mainPts.length - 1].x.toFixed(2)} ${bottom} L ${mainPts[0].x.toFixed(2)} ${bottom} Z`;
  const last = mainPts[mainPts.length - 1];
  const costLine = hasMarket
    ? smoothPath(shown.map((p) => ({ x: xFor(p.t), y: yFor(p.cost) })))
    : "";

  function onMove(e: React.PointerEvent<SVGRectElement>) {
    const box = e.currentTarget.getBoundingClientRect();
    const x = ((e.clientX - box.left) / box.width) * width;
    let best = 0;
    for (let i = 1; i < shown.length; i++) {
      if (Math.abs(xFor(shown[i].t) - x) < Math.abs(xFor(shown[best].t) - x))
        best = i;
    }
    setHover(best);
  }

  const hp: TimelinePoint | null =
    hover != null ? (shown[hover] ?? null) : null;
  const hx = hp ? xFor(hp.t) : 0;
  const hMain = hp ? mainOf(hp) : null;
  const withTime = range === "1D" || range === "7D";
  const tipW = 224;
  const tipLeft = Math.min(Math.max(hx - tipW / 2, 0), width - tipW);

  const up = (headline?.abs ?? 0) > 0;
  const down = (headline?.abs ?? 0) < 0;
  const changeColor = up
    ? "text-emerald-600 dark:text-emerald-400"
    : down
      ? "text-rose-500 dark:text-rose-400"
      : "text-zinc-500";
  const sign = up ? "+" : down ? "−" : "";

  return (
    <div className="w-full">
      <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1 px-1 text-sm">
        {headline && (
          <>
            {split && <span className="text-zinc-500">Prices moved it</span>}
            <span className={`font-medium tabular-nums ${changeColor}`}>
              {sign}
              {formatAmount(Math.abs(headline.abs), currency)}
              {headline.pct != null && (
                <>
                  {" "}
                  ({sign}
                  {Math.abs(headline.pct * 100).toFixed(2)}%)
                </>
              )}
            </span>
            <span className="text-zinc-500">
              {phrase}
              {split && Math.abs(split.added) >= 1 && (
                <>
                  ; you {split.added > 0 ? "added" : "took out"}{" "}
                  <span className="tabular-nums">
                    {formatAmount(Math.abs(split.added), currency)}
                  </span>
                </>
              )}
              {bridge && bridge.market !== 0 && (
                <>
                  , of which prices moved{" "}
                  <span className="tabular-nums">{signed(bridge.market, currency)}</span>
                </>
              )}
            </span>
          </>
        )}
        <Link
          href="/analytics"
          aria-label="See analytics"
          className="text-zinc-400 hover:text-zinc-700 dark:hover:text-zinc-200"
        >
          →
        </Link>
        {hasMarket && (
          <span className="ml-auto flex items-center gap-3 text-[11px] text-zinc-500">
            <span className="inline-flex items-center gap-1.5">
              <span
                className="inline-block h-[2.5px] w-4 rounded"
                style={{ background: ORANGE }}
              />
              Value
            </span>
            <span className="inline-flex items-center gap-1.5">
              <svg width="16" height="3" aria-hidden>
                <line
                  x1="0"
                  x2="16"
                  y1="1.5"
                  y2="1.5"
                  stroke={BLUE}
                  strokeWidth="2"
                  strokeDasharray="4 3"
                />
              </svg>
              Cost
            </span>
          </span>
        )}
      </div>

      {bridge && (
        <details className="mb-2 px-1 text-xs text-zinc-500">
          <summary className="cursor-pointer select-none hover:text-zinc-700 dark:hover:text-zinc-300">
            What made this change
            {switchHeadline
              ? `: includes ${signed(bridge.switched, currency)} from a change of price source`
              : ""}
          </summary>
          <table className="mt-1.5 tabular-nums">
            <tbody>
              {(
                [
                  ["Stock you bought", bridge.bought, ""],
                  ["Stock that left (sold or given away)", bridge.sold, ""],
                  [
                    "Price moves, same source",
                    bridge.market,
                    "what the market did to what you held at the start",
                  ],
                  [
                    "Change of price source",
                    bridge.switched,
                    bridge.switchedCount > 0
                      ? `${bridge.switchedCount} item${bridge.switchedCount === 1 ? "" : "s"}${bridge.mostly ? `, mostly ${bridge.mostly}` : ""}: the two sources measure differently`
                      : "",
                  ],
                  [
                    "Items that had no price yet",
                    bridge.coverage,
                    "their value was missing from the start of the range",
                  ],
                ] as Array<[string, number, string]>
              )
                .filter(([, amount]) => amount !== 0)
                .map(([label, amount, hint]) => (
                  <tr key={label} className="align-baseline">
                    <td className="pr-4 py-0.5 text-zinc-600 dark:text-zinc-400">
                      {label}
                    </td>
                    <td
                      className={`pr-3 py-0.5 text-right whitespace-nowrap ${
                        amount > 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-rose-500 dark:text-rose-400"
                      }`}
                    >
                      {signed(amount, currency)}
                    </td>
                    <td className="py-0.5 text-[11px] text-zinc-400">{hint}</td>
                  </tr>
                ))}
              <tr className="border-t border-zinc-200 font-medium text-zinc-700 dark:border-zinc-800 dark:text-zinc-300">
                <td className="pr-4 pt-1">The change above</td>
                <td className="pr-3 pt-1 text-right whitespace-nowrap">
                  {signed(bridgeTotal(bridge), currency)}
                </td>
                <td />
              </tr>
            </tbody>
          </table>
        </details>
      )}

      <div ref={boxRef} className="relative">
        <svg
          width={width}
          height={HEIGHT}
          viewBox={`0 0 ${width} ${HEIGHT}`}
          className="block max-w-full touch-pan-y select-none"
          role="img"
          aria-label={`Portfolio value and cost ${phrase}`}
        >
          <defs>
            <pattern
              id={`${ids}-dots`}
              width="5"
              height="5"
              patternUnits="userSpaceOnUse"
            >
              <circle cx="1.5" cy="1.5" r="0.9" fill={ORANGE} />
            </pattern>
            <linearGradient id={`${ids}-fade`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0" stopColor="#fff" stopOpacity="0.9" />
              <stop offset="1" stopColor="#fff" stopOpacity="0" />
            </linearGradient>
            <mask id={`${ids}-mask`}>
              <rect
                x="0"
                y={PAD_TOP}
                width={width}
                height={innerH}
                fill={`url(#${ids}-fade)`}
              />
            </mask>
          </defs>

          {/* Grid: a faint column every twelfth, a row at each axis label. */}
          {Array.from({ length: GRID_COLUMNS + 1 }, (_, i) => {
            const x = padLeft + (innerW * i) / GRID_COLUMNS;
            return (
              <line
                key={`v${i}`}
                x1={x}
                x2={x}
                y1={PAD_TOP}
                y2={bottom}
                className="stroke-zinc-200/70 dark:stroke-zinc-800/80"
              />
            );
          })}
          {ticks.map((t, i) => (
            <g key={`h${t}`}>
              <line
                x1={padLeft}
                x2={width - PAD_RIGHT}
                y1={yFor(t)}
                y2={yFor(t)}
                className="stroke-zinc-200 dark:stroke-zinc-800"
              />
              <text
                x={padLeft - 8}
                y={yFor(t) + 3.5}
                textAnchor="end"
                className="fill-zinc-500 text-[10px] tabular-nums"
              >
                {labels[i]}
              </text>
            </g>
          ))}
          <line
            x1={padLeft}
            x2={width - PAD_RIGHT}
            y1={bottom}
            y2={bottom}
            className="stroke-zinc-200 dark:stroke-zinc-800"
          />

          <path
            d={area}
            fill={`url(#${ids}-dots)`}
            mask={`url(#${ids}-mask)`}
          />
          {/* Cost basis: dashed, behind the value line. */}
          {costLine && (
            <path
              d={costLine}
              fill="none"
              stroke={BLUE}
              strokeWidth={2}
              strokeDasharray="5 4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          )}
          <path
            d={line}
            fill="none"
            stroke={ORANGE}
            strokeWidth={2.5}
            strokeLinecap="round"
            strokeLinejoin="round"
          />

          {hp ? (
            <g pointerEvents="none">
              <line
                x1={hx}
                x2={hx}
                y1={PAD_TOP}
                y2={bottom}
                stroke={ORANGE}
                strokeOpacity={0.5}
                strokeDasharray="3 3"
              />
              {hasMarket && (
                <circle cx={hx} cy={yFor(hp.cost)} r={4} fill={BLUE} />
              )}
              {hMain != null && (
                <>
                  <circle cx={hx} cy={yFor(hMain)} r={4.5} fill={ORANGE} />
                  <circle
                    cx={hx}
                    cy={yFor(hMain)}
                    r={9}
                    fill={ORANGE}
                    fillOpacity={0.2}
                  />
                </>
              )}
            </g>
          ) : (
            <g pointerEvents="none">
              <circle
                cx={last.x}
                cy={last.y}
                r={9}
                fill={ORANGE}
                fillOpacity={0.2}
              />
              <circle cx={last.x} cy={last.y} r={4.5} fill={ORANGE} />
            </g>
          )}

          <rect
            x={padLeft}
            y={PAD_TOP}
            width={innerW}
            height={innerH}
            fill="transparent"
            onPointerMove={onMove}
            onPointerDown={onMove}
            onPointerLeave={() => setHover(null)}
          />
        </svg>

        {hp && (
          <div
            className="pointer-events-none absolute top-1 z-10 rounded-lg border border-zinc-200 bg-white/95 px-2.5 py-1.5 text-[11px] shadow-md dark:border-zinc-700 dark:bg-zinc-900/95"
            style={{ left: tipLeft, width: tipW }}
          >
            <div className="text-zinc-500">
              {new Date(hp.t).toLocaleString(
                "en-US",
                withTime
                  ? {
                      month: "short",
                      day: "numeric",
                      hour: "numeric",
                      minute: "2-digit",
                    }
                  : { month: "short", day: "numeric", year: "numeric" },
              )}
            </div>
            {hasMarket ? (
              <>
                <div className="flex items-center justify-between gap-2 tabular-nums">
                  <span className="inline-flex items-center gap-1.5 text-zinc-500">
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ background: ORANGE }}
                    />
                    Value
                  </span>
                  <span className="text-sm font-semibold">
                    {hp.market != null
                      ? formatAmount(hp.market, currency)
                      : "No price yet"}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-2 tabular-nums">
                  <span className="inline-flex items-center gap-1.5 text-zinc-500">
                    <span
                      className="inline-block h-2 w-2 rounded-full"
                      style={{ background: BLUE }}
                    />
                    Cost
                  </span>
                  <span className="font-medium">
                    {formatAmount(hp.cost, currency)}
                  </span>
                </div>
                {hp.market != null && (
                  <div className="mt-0.5 text-zinc-500 tabular-nums">
                    {hp.priced}/{hp.held} priced
                  </div>
                )}
              </>
            ) : (
              <div className="text-sm font-semibold tabular-nums">
                {formatAmount(hp.cost, currency)}
              </div>
            )}
          </div>
        )}
      </div>

      {pills}

      <p className="mt-2 text-center text-[11px] text-zinc-500">
        {hasMarket
          ? "The scale runs from the lowest to the highest value shown, not from zero. A point counts the items that had a price then."
          : "No prices yet, so this shows cost basis. Update prices to see market value."}
      </p>
    </div>
  );
}
