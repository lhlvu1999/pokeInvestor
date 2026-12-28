/**
 * Numbers for a coin price chart (pure: no drawing). Prices are US dollars as floats, so a
 * coin worth $0.00001 draws as well as one worth $64,000. Points are spread by time.
 *
 * "Levels" are horizontal reference lines (your average cost, a price target). A level is
 * drawn only when it is near the prices: one far outside them would squash the line flat to
 * make room, so it is left off and the caller says where it stands in words.
 */

export type ChartPoint = { t: number; price: number };

export type ChartLevel = { price: number; label: string; kind: "cost" | "above" | "below" };

export type Chart = {
  /** SVG path for the line, and for the filled area under it. */
  path: string;
  area: string;
  /** Pixel x of each point (same order as `points`), for hover lookups. */
  xs: number[];
  points: ChartPoint[];
  levels: (ChartLevel & { y: number })[];
  /** Levels left off because they are far from the prices. */
  offChart: ChartLevel[];
  low: ChartPoint;
  high: ChartPoint;
  first: ChartPoint;
  last: ChartPoint;
  /** last / first - 1 */
  changePct: number;
  height: number;
  padY: number;
  yOf: (price: number) => number;
};

/** A level must be within this factor of the prices to be drawn. */
const LEVEL_NEAR = 2;

export function buildChart(
  input: ReadonlyArray<ChartPoint>,
  opts: { width: number; height: number; padX?: number; padY?: number; levels?: ChartLevel[] },
): Chart | null {
  const points = input
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.price) && p.price > 0)
    .sort((a, b) => a.t - b.t);
  if (points.length < 2) return null;

  const padX = opts.padX ?? 4;
  const padY = opts.padY ?? 10;
  let low = points[0];
  let high = points[0];
  for (const p of points) {
    if (p.price < low.price) low = p;
    if (p.price > high.price) high = p;
  }

  const drawn: ChartLevel[] = [];
  const offChart: ChartLevel[] = [];
  for (const l of opts.levels ?? []) {
    const near = l.price > 0 && l.price >= low.price / LEVEL_NEAR && l.price <= high.price * LEVEL_NEAR;
    (near ? drawn : offChart).push(l);
  }
  const lo = Math.min(low.price, ...drawn.map((l) => l.price));
  const hi = Math.max(high.price, ...drawn.map((l) => l.price));
  const span = hi - lo;

  const t0 = points[0].t;
  const tSpan = points[points.length - 1].t - t0 || 1;
  const innerW = opts.width - padX * 2;
  const innerH = opts.height - padY * 2;
  const f = (n: number) => Math.round(n * 10) / 10;
  const xOf = (t: number) => padX + ((t - t0) / tSpan) * innerW;
  const yOf = (price: number) => (span === 0 ? opts.height / 2 : padY + (1 - (price - lo) / span) * innerH);

  const xs = points.map((p) => f(xOf(p.t)));
  const ys = points.map((p) => f(yOf(p.price)));
  const path = points.map((_, i) => `${i === 0 ? "M" : "L"}${xs[i]} ${ys[i]}`).join(" ");
  const bottom = opts.height - padY;
  const area = `${path} L${xs[xs.length - 1]} ${bottom} L${xs[0]} ${bottom} Z`;

  const first = points[0];
  const last = points[points.length - 1];
  return {
    path,
    area,
    xs,
    points,
    levels: drawn.map((l) => ({ ...l, y: f(yOf(l.price)) })),
    offChart,
    low,
    high,
    first,
    last,
    changePct: last.price / first.price - 1,
    height: opts.height,
    padY,
    yOf: (price) => f(yOf(price)),
  };
}

/** Index of the point whose x is closest to `x` (for a hover readout). */
export function nearestIndex(xs: ReadonlyArray<number>, x: number): number {
  let best = 0;
  for (let i = 1; i < xs.length; i++) {
    if (Math.abs(xs[i] - x) < Math.abs(xs[best] - x)) best = i;
  }
  return best;
}

/** A tiny line for a table cell from a list of prices spread evenly (CoinGecko's 7-day sparkline). */
export function sparklinePath(prices: ReadonlyArray<number>, width: number, height: number, pad = 2): string | null {
  const v = prices.filter((p) => Number.isFinite(p) && p > 0);
  if (v.length < 2) return null;
  const lo = Math.min(...v);
  const hi = Math.max(...v);
  const span = hi - lo || 1;
  const f = (n: number) => Math.round(n * 10) / 10;
  return v
    .map((p, i) => {
      const x = pad + (i / (v.length - 1)) * (width - pad * 2);
      const y = hi === lo ? height / 2 : pad + (1 - (p - lo) / span) * (height - pad * 2);
      return `${i === 0 ? "M" : "L"}${f(x)} ${f(y)}`;
    })
    .join(" ");
}

export const RANGES = [
  { days: 1, label: "24h" },
  { days: 7, label: "7d" },
  { days: 30, label: "30d" },
  { days: 90, label: "90d" },
  { days: 365, label: "1y" },
] as const;

export const isRangeDays = (n: number): boolean => RANGES.some((r) => r.days === n);

/** Keep at most `max` points, always including the first and last, so a chart stays light. */
export function downsample<T>(items: ReadonlyArray<T>, max: number): T[] {
  if (items.length <= max || max < 2) return [...items];
  const out: T[] = [];
  for (let i = 0; i < max; i++) out.push(items[Math.round((i * (items.length - 1)) / (max - 1))]);
  return out;
}

/** How far the latest price is from a point's: 0.25 means a coin bought at that point is up 25% now. */
export const changeSince = (point: ChartPoint, last: ChartPoint): number => last.price / point.price - 1;

export type PairPoint = { t: number; value: number; cost: number };

export type PairChart = {
  valuePath: string;
  valueArea: string;
  /** Cost as a stepped line (it changes only when you trade). */
  costPath: string;
  xs: number[];
  points: PairPoint[];
  height: number;
  padY: number;
  /** Highest and lowest value shown, for the axis labels. */
  top: number;
  bottom: number;
  yOf: (v: number) => number;
};

/** Two lines on one scale: what your coins were worth, and what the coins you held had cost. */
export function buildPairChart(
  input: ReadonlyArray<PairPoint>,
  opts: { width: number; height: number; padX?: number; padY?: number },
): PairChart | null {
  const points = input
    .filter((p) => Number.isFinite(p.t) && Number.isFinite(p.value) && Number.isFinite(p.cost))
    .sort((a, b) => a.t - b.t);
  if (points.length < 2) return null;
  const padX = opts.padX ?? 4;
  const padY = opts.padY ?? 10;
  const all = points.flatMap((p) => [p.value, p.cost]);
  const bottom = Math.min(0, ...all);
  const top = Math.max(...all);
  const span = top - bottom || 1;
  const t0 = points[0].t;
  const tSpan = points[points.length - 1].t - t0 || 1;
  const f = (n: number) => Math.round(n * 10) / 10;
  const xOf = (t: number) => padX + ((t - t0) / tSpan) * (opts.width - padX * 2);
  const yOf = (v: number) => f(padY + (1 - (v - bottom) / span) * (opts.height - padY * 2));
  const xs = points.map((p) => f(xOf(p.t)));
  const valuePath = points.map((p, i) => `${i === 0 ? "M" : "L"}${xs[i]} ${yOf(p.value)}`).join(" ");
  const base = opts.height - padY;
  let costPath = `M${xs[0]} ${yOf(points[0].cost)}`;
  for (let i = 1; i < points.length; i++) {
    costPath += ` L${xs[i]} ${yOf(points[i - 1].cost)} L${xs[i]} ${yOf(points[i].cost)}`;
  }
  return {
    valuePath,
    valueArea: `${valuePath} L${xs[xs.length - 1]} ${base} L${xs[0]} ${base} Z`,
    costPath,
    xs,
    points,
    height: opts.height,
    padY,
    top,
    bottom,
    yOf,
  };
}
