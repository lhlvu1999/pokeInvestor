import { formatAmount, formatCompactAmount } from "@/lib/currency";
import {
  seriesBounds,
  sortAscending,
  type PricePoint,
} from "@/lib/calc/price_history";
import {
  chartFrame,
  markPosition,
  type Mark,
} from "@/lib/calc/price_chart_marks";

/**
 * Market-price history for a single item. Renders as a line with a
 * shaded band; the y-axis is padded around the observed range rather
 * than anchored at zero, because for a $150 product a 0-based axis
 * flattens every real move into a straight line.
 *
 * With `marks` (the days you bought and sold) and `avgCostCents` (what the units you hold cost
 * on average), it also shows where you got in and out against the price, and a dashed level to
 * read the price against. Both are in the chart's currency; the caller leaves them out when the
 * trades are in another one.
 */
export function PriceHistoryChart({
  points,
  currency,
  marks = [],
  avgCostCents = null,
}: {
  points: PricePoint[];
  currency: string;
  marks?: Mark[];
  avgCostCents?: number | null;
}) {
  const bounds = seriesBounds(points);
  if (!bounds || bounds.count === 0) {
    return (
      <div className="text-xs text-zinc-500">
        No price history yet. Refresh from eBay or set a manual price to start
        building one.
      </div>
    );
  }

  if (bounds.count === 1) {
    return (
      <div className="text-xs text-zinc-500">
        One snapshot so far ({formatAmount(bounds.lastCents, currency)}). The
        chart appears once there are at least two.
      </div>
    );
  }

  const sorted = sortAscending(points);
  // Roomier than it was (480 × 120): the chart sits in a narrow column on a computer, where a
  // 4:1 box came out about 50px tall with type too small to read.
  const w = 320;
  const h = 150;
  const padL = 42;
  const padR = 8;
  const padT = 10;
  const padB = 20;

  // The value axis is padded by 10% so the line doesn't graze the frame, and holds the marks
  // and the cost level too. The time axis is the price line's span.
  const frame = chartFrame(sorted, marks, avgCostCents) as NonNullable<
    ReturnType<typeof chartFrame>
  >;
  const { lo, hi, t0, t1 } = frame;
  const tSpan = t1 - t0 || 1;

  const xAt = (ms: number) => padL + ((ms - t0) / tSpan) * (w - padL - padR);
  const x = (p: PricePoint) => xAt(p.fetchedAt.getTime());
  const y = (cents: number) =>
    padT + (1 - (cents - lo) / (hi - lo)) * (h - padT - padB);

  const line = sorted
    .map(
      (p, i) =>
        `${i === 0 ? "M" : "L"} ${x(p).toFixed(1)} ${y(p.priceCents).toFixed(1)}`,
    )
    .join(" ");
  const area =
    `${line} L ${x(sorted[sorted.length - 1]).toFixed(1)} ${h - padB} ` +
    `L ${x(sorted[0]).toFixed(1)} ${h - padB} Z`;

  const rising = bounds.lastCents >= bounds.firstCents;
  const stroke = rising
    ? "stroke-emerald-600 dark:stroke-emerald-400"
    : "stroke-rose-600 dark:stroke-rose-400";
  const fill = rising
    ? "fill-emerald-500/10 dark:fill-emerald-400/10"
    : "fill-rose-500/10 dark:fill-rose-400/10";

  const fmtDate = (dt: Date) => `${dt.getUTCDate()}/${dt.getUTCMonth() + 1}`;
  const t0Year = new Date(t0).getUTCFullYear();
  // Trades outside the span of the prices sit at the chart's edge, drawn as outlines.
  const anyOutside = marks.some(
    (m) => markPosition(m.at.getTime(), t0, t1).outside !== null,
  );

  return (
    <div className="w-full">
      <svg
        viewBox={`0 0 ${w} ${h}`}
        width="100%"
        preserveAspectRatio="xMidYMid meet"
        className="block"
        style={{ maxHeight: "190px" }}
        role="img"
        aria-label={
          marks.length > 0 || avgCostCents
            ? "Market price history with your purchases, sales and average cost"
            : "Market price history"
        }
      >
        {[0, 0.5, 1].map((f) => {
          const cents = lo + (hi - lo) * (1 - f);
          const yy = padT + f * (h - padT - padB);
          return (
            <g key={f}>
              <line
                x1={padL}
                x2={w - padR}
                y1={yy}
                y2={yy}
                className="stroke-zinc-200 dark:stroke-zinc-800"
                strokeWidth={1}
              />
              <text
                x={padL - 6}
                y={yy + 3}
                textAnchor="end"
                className="fill-zinc-500 text-[10px]"
              >
                {formatCompactAmount(Math.round(cents), currency)}
              </text>
            </g>
          );
        })}

        {avgCostCents != null && avgCostCents > 0 && (
          <g>
            <line
              x1={padL}
              x2={w - padR}
              y1={y(avgCostCents)}
              y2={y(avgCostCents)}
              className="stroke-sky-500 dark:stroke-sky-400"
              strokeWidth={1}
              strokeDasharray="4 3"
            >
              <title>{`Your average cost: ${formatAmount(avgCostCents, currency)}`}</title>
            </line>
          </g>
        )}

        <path d={area} className={fill} stroke="none" />
        <path d={line} fill="none" className={stroke} strokeWidth={2} />

        {sorted.map((p, i) => (
          <circle
            key={i}
            cx={x(p)}
            cy={y(p.priceCents)}
            r={2.5}
            className={
              rising
                ? "fill-emerald-600 dark:fill-emerald-400"
                : "fill-rose-600 dark:fill-rose-400"
            }
          >
            <title>{`${fmtDate(p.fetchedAt)} — ${formatAmount(p.priceCents, currency)}`}</title>
          </circle>
        ))}

        {marks.map((m, i) => {
          const pos = markPosition(m.at.getTime(), t0, t1);
          const cx = padL + pos.frac * (w - padL - padR);
          const cy = y(m.unitCents);
          const r = m.qty >= 5 ? 6 : 4.5;
          const buy = m.type === "buy";
          // ▲ for a purchase, ▼ for a sale; an outline when the trade is outside the span of
          // the prices and so sits at the edge of the chart instead of on its date.
          const d = buy
            ? `M ${cx} ${cy - r} L ${cx - r} ${cy + r * 0.8} L ${cx + r} ${cy + r * 0.8} Z`
            : `M ${cx} ${cy + r} L ${cx - r} ${cy - r * 0.8} L ${cx + r} ${cy - r * 0.8} Z`;
          const colour = buy
            ? "stroke-sky-500 dark:stroke-sky-400"
            : "stroke-amber-500 dark:stroke-amber-400";
          const solid = buy
            ? "fill-sky-500 dark:fill-sky-400"
            : "fill-amber-500 dark:fill-amber-400";
          const when = pos.outside
            ? `${fmtDate(m.at)}${m.at.getUTCFullYear() !== t0Year ? `/${m.at.getUTCFullYear()}` : ""}, ${pos.outside === "before" ? "before" : "after"} the prices shown`
            : fmtDate(m.at);
          return (
            <path
              key={`m${i}`}
              d={d}
              className={`${colour} ${pos.outside ? "fill-white/70 dark:fill-zinc-950/70" : solid}`}
              strokeWidth={pos.outside ? 1.5 : 1}
            >
              <title>{`${buy ? "Bought" : "Sold"} ${m.qty} × ${formatAmount(m.unitCents, currency)} · ${when}`}</title>
            </path>
          );
        })}

        <text x={padL} y={h - 6} className="fill-zinc-500 text-[10px]">
          {fmtDate(new Date(t0))}
        </text>
        <text
          x={w - padR}
          y={h - 6}
          textAnchor="end"
          className="fill-zinc-500 text-[10px]"
        >
          {fmtDate(new Date(t1))}
        </text>
      </svg>
      {(marks.length > 0 || (avgCostCents != null && avgCostCents > 0)) && (
        <div className="text-[10px] text-zinc-500 mt-1 flex flex-wrap gap-x-3 gap-y-0.5">
          {marks.some((m) => m.type === "buy") && (
            <span>
              <span className="text-sky-500 dark:text-sky-400">▲</span> bought
            </span>
          )}
          {marks.some((m) => m.type === "sell") && (
            <span>
              <span className="text-amber-500 dark:text-amber-400">▼</span> sold
            </span>
          )}
          {anyOutside && (
            <span>
              <span className="text-zinc-500">△</span> outside the dates shown
            </span>
          )}
          {avgCostCents != null && avgCostCents > 0 && (
            <span className="tabular-nums">
              <span className="text-sky-500 dark:text-sky-400">╌╌</span> your
              average cost {formatAmount(avgCostCents, currency)}
            </span>
          )}
        </div>
      )}
      <div className="text-[10px] text-zinc-500 mt-1 tabular-nums">
        {bounds.count} snapshots · low {formatAmount(bounds.minCents, currency)}{" "}
        · high {formatAmount(bounds.maxCents, currency)}
      </div>
    </div>
  );
}
