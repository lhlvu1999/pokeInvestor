/**
 * The maths behind the dashboard's portfolio chart (pure: no React, no database).
 *
 * The chart plots market value over time, with a Y axis that runs from a little
 * below the lowest value to a little above the highest (not from zero), so that
 * moves of a few percent are visible instead of looking flat.
 */

import { getCurrencyMeta } from "@/lib/currency";

const DAY_MS = 86_400_000;

export type ChartRange = "1D" | "7D" | "1M" | "3M" | "6M" | "MAX";

export const CHART_RANGES: {
  key: ChartRange;
  days: number | null;
  phrase: string;
}[] = [
  { key: "1D", days: 1, phrase: "in the last 24 hours" },
  { key: "7D", days: 7, phrase: "in the last 7 days" },
  { key: "1M", days: 30, phrase: "in the last month" },
  { key: "3M", days: 91, phrase: "in the last 3 months" },
  { key: "6M", days: 182, phrase: "in the last 6 months" },
  { key: "MAX", days: null, phrase: "since the first price" },
];

/** One snapshot: both lines at the same moment. */
export type TimelinePoint = {
  /** Epoch milliseconds. */
  t: number;
  /** Market value; null before any held item had a price. */
  market: number | null;
  cost: number;
  priced: number;
  held: number;
  /** Money put in less money taken out so far, where the source tracks it. */
  netIn?: number;
};

type SeriesPoint = {
  date: Date;
  costBasis: number;
  marketValue: number | null;
  itemsHeld: number;
  itemsWithPrice: number;
  netIn?: number;
};

/** Every snapshot, with market value and cost basis side by side. */
export function toTimeline(data: ReadonlyArray<SeriesPoint>): TimelinePoint[] {
  return data.map((d) => ({
    t: d.date.getTime(),
    market: d.marketValue,
    cost: d.costBasis,
    priced: d.itemsWithPrice,
    held: d.itemsHeld,
    ...(d.netIn != null ? { netIn: d.netIn } : {}),
  }));
}

/** The points inside a range ending at `now` (MAX: all of them). */
export function pointsInRange<T extends { t: number }>(
  points: ReadonlyArray<T>,
  range: ChartRange,
  now: number,
): T[] {
  const days = CHART_RANGES.find((r) => r.key === range)?.days ?? null;
  if (days == null) return [...points];
  const from = now - days * DAY_MS;
  return points.filter((p) => p.t >= from);
}

/** At most `max` points, always keeping the first and the last, in time order. */
export function thinPoints<T>(points: ReadonlyArray<T>, max: number): T[] {
  if (points.length <= max || max < 2) return [...points];
  const out: T[] = [];
  const step = (points.length - 1) / (max - 1);
  let last = -1;
  for (let i = 0; i < max; i++) {
    const idx = i === max - 1 ? points.length - 1 : Math.round(i * step);
    if (idx !== last) out.push(points[idx]);
    last = idx;
  }
  return out;
}

/**
 * The Y range: from a little below the lowest value to a little above the highest.
 * `padFraction` is the share of the spread added on each side so the line doesn't
 * touch the edges. A flat line gets a small band around it instead of a zero range.
 */
export function valueDomain(
  values: ReadonlyArray<number>,
  padFraction = 0.08,
): { lo: number; hi: number } {
  if (values.length === 0) return { lo: 0, hi: 1 };
  const min = Math.min(...values);
  const max = Math.max(...values);
  const spread = max - min;
  const pad =
    spread > 0 ? spread * padFraction : Math.max(Math.abs(max) * 0.01, 1);
  return { lo: min - pad, hi: max + pad };
}

/**
 * Axis values inside [lo, hi]: the multiples of a tidy step (1, 2 or 5 times a power
 * of ten) that give about `target` of them. Falls back to the two ends when the
 * range is too narrow for any tidy value.
 */
export function niceTicks(lo: number, hi: number, target = 4): number[] {
  if (!(hi > lo) || target < 2) return [lo];
  const rough = (hi - lo) / (target - 1);
  const mag = 10 ** Math.floor(Math.log10(rough));
  const norm = rough / mag;
  const step = (norm < 1.5 ? 1 : norm < 3 ? 2 : norm < 7 ? 5 : 10) * mag;
  const ticks: number[] = [];
  for (let t = Math.ceil(lo / step) * step; t <= hi + step * 1e-9; t += step) {
    // "+ 0" turns a negative zero into 0, which would otherwise print as "-₫0".
    ticks.push(Math.round(t / step) * step + 0);
  }
  return ticks.length >= 2 ? ticks : [lo, hi];
}

/** Change from the first plotted point to the last, in amount and in percent. */
export function changeOver(
  points: ReadonlyArray<{ v: number }>,
): { abs: number; pct: number | null } | null {
  if (points.length < 2) return null;
  const first = points[0].v;
  const last = points[points.length - 1].v;
  return {
    abs: last - first,
    pct: first !== 0 ? (last - first) / Math.abs(first) : null,
  };
}

/**
 * Split a change in value into what you added (deposits less withdrawals) and what prices did. The percentage is
 * the price part over the money that was at work: the starting value plus anything added. Without this, putting in
 * $50,000 would read as a $50,000 gain.
 */
export function splitChange(
  first: { value: number; netIn: number },
  last: { value: number; netIn: number },
): { market: number; added: number; pct: number | null } {
  const added = last.netIn - first.netIn;
  const market = last.value - first.value - added;
  const base = first.value + Math.max(0, added);
  return { market, added, pct: base > 0 ? market / base : null };
}

/**
 * An SVG path through the points as a smooth curve that never overshoots them: a
 * monotone cubic (Fritsch-Carlson), so it can't dip below a low point or rise above
 * a high one that the data doesn't have. Points must be in increasing x.
 */
export function smoothPath(
  pts: ReadonlyArray<{ x: number; y: number }>,
): string {
  const n = pts.length;
  if (n === 0) return "";
  const f = (v: number) => v.toFixed(2);
  if (n === 1) return `M ${f(pts[0].x)} ${f(pts[0].y)}`;
  if (n === 2)
    return `M ${f(pts[0].x)} ${f(pts[0].y)} L ${f(pts[1].x)} ${f(pts[1].y)}`;

  const dx: number[] = [];
  const slope: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    const w = pts[i + 1].x - pts[i].x;
    dx.push(w);
    slope.push(w === 0 ? 0 : (pts[i + 1].y - pts[i].y) / w);
  }
  const tan: number[] = new Array(n).fill(0);
  tan[0] = slope[0];
  tan[n - 1] = slope[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slope[i - 1] * slope[i] <= 0) {
      tan[i] = 0; // a turning point stays flat there: that is what stops overshoot
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      tan[i] = (w1 + w2) / (w1 / slope[i - 1] + w2 / slope[i]);
    }
  }

  let d = `M ${f(pts[0].x)} ${f(pts[0].y)}`;
  for (let i = 0; i < n - 1; i++) {
    const w = dx[i] / 3;
    d +=
      ` C ${f(pts[i].x + w)} ${f(pts[i].y + tan[i] * w)}` +
      ` ${f(pts[i + 1].x - w)} ${f(pts[i + 1].y - tan[i + 1] * w)}` +
      ` ${f(pts[i + 1].x)} ${f(pts[i + 1].y)}`;
  }
  return d;
}

/**
 * Short axis labels (₫1.70B, ₫1.75B, ...) with the fewest decimals that show every
 * tick exactly and keep the labels different: "₫1.8B" four times, or 7,500 shown as
 * "8K", would misstate the scale.
 */
export function compactAxisLabels(ticks: ReadonlyArray<number>, currency: string): string[] {
  if (ticks.length === 0) return [];
  const meta = getCurrencyMeta(currency);
  const major = (t: number) => (meta.exponent === 0 ? t : t / 10 ** meta.exponent);
  const biggest = Math.max(...ticks.map((t) => Math.abs(major(t))));
  const [div, suffix] =
    biggest >= 1e9 ? [1e9, "B"] : biggest >= 1e6 ? [1e6, "M"] : biggest >= 1e3 ? [1e3, "K"] : [1, ""];
  const make = (d: number) =>
    ticks.map((t) => {
      const m = major(t);
      if (m === 0) return `${meta.symbol}0`; // not "₫0B"
      return `${m < 0 ? "−" : ""}${meta.symbol}${Math.abs(m / div).toFixed(d)}${suffix}`;
    });
  for (let d = 0; d <= 3; d++) {
    const exact = ticks.every((t) => Math.abs(Number((major(t) / div).toFixed(d)) - major(t) / div) < 1e-9);
    const labels = make(d);
    if (exact && new Set(labels).size === labels.length) return labels;
  }
  return make(3);
}
