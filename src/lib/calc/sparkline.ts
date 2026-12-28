/**
 * A small price line for a table cell (pure: no drawing, only the numbers a drawing needs).
 *
 * Days are spread by the calendar, not by how many readings there are, so a gap in the
 * data shows as a gap. A buy target is drawn as a level line only when it is near the
 * prices: a target far outside them would squash the line flat to make room, so it is
 * left off the chart instead (the caller says where it stands in words).
 */

export type SparkPoint = {
  /** A calendar day, "YYYY-MM-DD". */
  day: string;
  cents: number;
};

export type Spark = {
  /** SVG path data for the line. */
  path: string;
  /** Where the last point sits, for a dot. */
  last: { x: number; y: number };
  /** Y of the target line, or null when there is no target or it is off the chart. */
  targetY: number | null;
  low: { cents: number; day: string };
  high: { cents: number; day: string };
  /** First and last day shown. */
  from: string;
  to: string;
};

const DAY_MS = 86_400_000;
/** A target must be within this factor of the prices to be drawn. */
const TARGET_NEAR = 2;

const dayNumber = (d: string) => Math.round(Date.parse(`${d}T00:00:00Z`) / DAY_MS);

export function buildSpark(
  points: ReadonlyArray<SparkPoint>,
  opts: { width: number; height: number; pad?: number; target?: number | null },
): Spark | null {
  const pts = points
    .filter((p) => Number.isFinite(p.cents) && p.cents > 0 && !Number.isNaN(dayNumber(p.day)))
    .sort((a, b) => dayNumber(a.day) - dayNumber(b.day));
  if (pts.length < 2) return null;

  const pad = opts.pad ?? 3;
  let low = pts[0];
  let high = pts[0];
  for (const p of pts) {
    if (p.cents < low.cents) low = p;
    if (p.cents > high.cents) high = p;
  }

  const target = opts.target ?? null;
  const drawTarget =
    target != null && target > 0 && target >= low.cents / TARGET_NEAR && target <= high.cents * TARGET_NEAR;
  const lo = drawTarget ? Math.min(low.cents, target) : low.cents;
  const hi = drawTarget ? Math.max(high.cents, target) : high.cents;
  const span = hi - lo || 1; // a flat line sits in the middle

  const x0 = dayNumber(pts[0].day);
  const xSpan = dayNumber(pts[pts.length - 1].day) - x0 || 1;
  const innerW = opts.width - pad * 2;
  const innerH = opts.height - pad * 2;
  const xOf = (day: string) => pad + ((dayNumber(day) - x0) / xSpan) * innerW;
  const yOf = (cents: number) =>
    hi === lo ? opts.height / 2 : pad + (1 - (cents - lo) / span) * innerH;
  const f = (n: number) => Math.round(n * 10) / 10;

  const path = pts
    .map((p, i) => `${i === 0 ? "M" : "L"}${f(xOf(p.day))} ${f(yOf(p.cents))}`)
    .join(" ");
  const lastPoint = pts[pts.length - 1];
  return {
    path,
    last: { x: f(xOf(lastPoint.day)), y: f(yOf(lastPoint.cents)) },
    targetY: drawTarget ? f(yOf(target)) : null,
    low: { cents: low.cents, day: low.day },
    high: { cents: high.cents, day: high.day },
    from: pts[0].day,
    to: lastPoint.day,
  };
}
