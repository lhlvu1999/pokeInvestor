/**
 * Suggested buy targets for a sealed product followed in the catalogue (pure: no
 * network, no database).
 *
 * Picking a target by typing a number means guessing where the price goes. The price
 * line on the watchlist already shows where it has been, so these turn that into a few
 * ready-made answers: the lowest it reached in the range shown, its typical (median)
 * price, and a fixed step under today's price. A target at or above today's price would
 * fire straight away, so only prices clearly below it are offered.
 */

import type { SparkPoint } from "./sparkline";

export type TargetSuggestion = {
  key: "low" | "typical" | "under10" | "under20";
  /** What the number is, for a button: "90-day low", "10% under now". */
  label: string;
  cents: number;
};

/** A suggestion must be at least this far under today's price to be worth setting. */
const MIN_DROP = 0.02;
/** Two suggestions this close together are one suggestion. */
const SAME_WITHIN = 0.02;
/** Fewer readings than this say nothing about a range or a typical price. */
const MIN_READINGS = 7;
const DAY_MS = 86_400_000;

const dayNumber = (d: string) =>
  Math.round(Date.parse(`${d}T00:00:00Z`) / DAY_MS);

/** Round a computed target to a tidy figure: cents are noise on a $200 box. */
export function roundTarget(cents: number, marketCents: number): number {
  const step = marketCents >= 10_000 ? 100 : marketCents >= 2_000 ? 50 : 5;
  return Math.max(step, Math.round(cents / step) * step);
}

const median = (values: number[]): number => {
  const v = [...values].sort((a, b) => a - b);
  const mid = Math.floor(v.length / 2);
  return v.length % 2 ? v[mid] : Math.round((v[mid - 1] + v[mid]) / 2);
};

/**
 * Targets to offer for a product now at `marketCents`, with its recent history when
 * there is some. Highest first (closest to today's price), none at or near today's price.
 */
export function suggestTargets(input: {
  marketCents: number | null;
  history?: ReadonlyArray<SparkPoint>;
}): TargetSuggestion[] {
  const market = input.marketCents;
  if (market == null || !Number.isFinite(market) || market <= 0) return [];

  const pts = (input.history ?? []).filter(
    (p) =>
      Number.isFinite(p.cents) &&
      p.cents > 0 &&
      !Number.isNaN(dayNumber(p.day)),
  );

  // In order of preference: when two are close, the earlier one is kept.
  const candidates: TargetSuggestion[] = [];
  if (pts.length >= MIN_READINGS) {
    const days = pts.map((p) => dayNumber(p.day));
    const span = Math.max(1, Math.max(...days) - Math.min(...days));
    candidates.push({
      key: "low",
      label: `${span}-day low`,
      cents: Math.min(...pts.map((p) => p.cents)),
    });
    candidates.push({
      key: "typical",
      label: `${span}-day typical`,
      cents: median(pts.map((p) => p.cents)),
    });
  }
  candidates.push({
    key: "under10",
    label: "10% under now",
    cents: roundTarget(market * 0.9, market),
  });
  candidates.push({
    key: "under20",
    label: "20% under now",
    cents: roundTarget(market * 0.8, market),
  });

  const kept: TargetSuggestion[] = [];
  for (const c of candidates) {
    if (!(c.cents > 0) || c.cents > market * (1 - MIN_DROP)) continue;
    if (kept.some((k) => Math.abs(c.cents - k.cents) / k.cents <= SAME_WITHIN))
      continue;
    kept.push(c);
  }
  return kept.sort((a, b) => b.cents - a.cents);
}

/** A price in US dollars as a target box wants it: "120", "63.79". */
export function dollarString(cents: number): string {
  return (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);
}
