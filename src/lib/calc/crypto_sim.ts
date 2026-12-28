/**
 * Looking back at what investing in a coin would have done (pure): the look-back period, how every length of time has
 * turned out across all start days, a scenario helper, and the settings read from the page address. The ways of buying
 * themselves are in `crypto_strategies.ts`. All of this replays history: it says what happened, never what will.
 * Prices are daily closes, oldest first, one per UTC day.
 */

import type { DailyPoint } from "./crypto_analysis";
import { STRATEGY_KEYS, type Frequency, type StrategyKey, type StrategySpec } from "./crypto_strategies";

const DAY = 86_400_000;

/** The start to use for a look-back of `days` days (or all history when null), never before the first price. */
export function startFor(series: ReadonlyArray<DailyPoint>, days: number | null): { startT: number; clamped: boolean } | null {
  if (series.length < 2) return null;
  const first = series[0].t;
  const last = series[series.length - 1].t;
  if (days == null) return { startT: first, clamped: false };
  const want = last - days * DAY;
  return want < first ? { startT: first, clamped: true } : { startT: want, clamped: false };
}

// ── Outcomes by horizon ────────────────────────────────────────────────────

export type Outcomes = {
  horizonDays: number;
  /** Start days that have a full period after them (they overlap heavily). */
  windows: number;
  /** How many separate, non-overlapping periods of this length the history holds. */
  independent: number;
  /** Return over the period: the 10th, 50th and 90th percentile, and the extremes with their start days. */
  p10: number;
  median: number;
  p90: number;
  best: { pct: number; startT: number };
  worst: { pct: number; startT: number };
  /** Share of periods that ended below where they began. */
  lossShare: number;
  /** Share that ended more than half down. */
  halvedShare: number;
  /** The lowest the price got inside a period, relative to its start: typical, and the level 1 in 10 periods fell below. */
  typicalDip: number;
  deepDip: number;
  histogram: { from: number; to: number; count: number }[];
  /** The histogram groups results beyond its ends into the end bins (so a few extremes do not flatten it). */
  histogramClipped: { low: boolean; high: boolean };
  /** Where 0% falls across the histogram, 0 (left end) to 1 (right end); null when all results are on one side of it. */
  histogramZero: number | null;
};

/** The q-th quantile (0 to 1) of an ascending list, interpolating between neighbours. */
export function quantile(sorted: ReadonlyArray<number>, q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * Math.min(Math.max(q, 0), 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

/**
 * Counts in `bins` equal-width bins. With `range`, bins span only that range and values beyond it are counted in the
 * first or last bin, so a few extreme values cannot flatten the rest.
 */
export function histogram(
  values: ReadonlyArray<number>,
  bins: number,
  range?: { lo: number; hi: number },
): { from: number; to: number; count: number }[] {
  if (values.length === 0 || bins < 1) return [];
  const lo = range ? range.lo : Math.min(...values);
  const hi = range ? range.hi : Math.max(...values);
  if (lo === hi) return [{ from: lo, to: hi, count: values.length }];
  const width = (hi - lo) / bins;
  const out = Array.from({ length: bins }, (_, i) => ({ from: lo + i * width, to: lo + (i + 1) * width, count: 0 }));
  for (const v of values) out[Math.min(bins - 1, Math.max(0, Math.floor((v - lo) / width)))].count += 1;
  return out;
}

/**
 * A 12-bin histogram of returns. Bins are equal in log terms (a doubling and a halving are the same width), because losses
 * stop at -100% while gains do not, and equal percentage bins would put nearly everything in one bar. It spans the 2nd to
 * 98th percentile; results beyond are counted in the end bins. Bin edges are returned as returns, not logs.
 */
export function returnHistogram(returns: ReadonlyArray<number>, bins = 12): Pick<Outcomes, "histogram" | "histogramClipped" | "histogramZero"> {
  const logs = returns.map((r) => Math.log1p(r)).sort((a, b) => a - b);
  const lo = quantile(logs, 0.02);
  const hi = quantile(logs, 0.98);
  const h = histogram(logs, bins, { lo, hi }).map((b) => ({ from: Math.expm1(b.from), to: Math.expm1(b.to), count: b.count }));
  return {
    histogram: h,
    histogramClipped: { low: logs[0] < lo - 1e-12, high: logs[logs.length - 1] > hi + 1e-12 },
    histogramZero: lo < 0 && hi > 0 ? (0 - lo) / (hi - lo) : null,
  };
}

/**
 * Every start day in the history, the return after `horizonDays` days, and the dip along the way. Null when the history is
 * shorter than the horizon. Days with a gap before the end of their period are skipped.
 */
export function horizonOutcomes(series: ReadonlyArray<DailyPoint>, horizonDays: number): Outcomes | null {
  const n = series.length;
  const returns: number[] = [];
  const dips: number[] = [];
  let best: Outcomes["best"] | null = null;
  let worst: Outcomes["worst"] | null = null;
  for (let i = 0; i + horizonDays < n; i++) {
    if (series[i + horizonDays].t - series[i].t !== horizonDays * DAY) continue;
    const p0 = series[i].price;
    let low = p0;
    for (let j = i + 1; j <= i + horizonDays; j++) if (series[j].price < low) low = series[j].price;
    const r = series[i + horizonDays].price / p0 - 1;
    returns.push(r);
    dips.push(low / p0 - 1);
    if (best == null || r > best.pct) best = { pct: r, startT: series[i].t };
    if (worst == null || r < worst.pct) worst = { pct: r, startT: series[i].t };
  }
  if (returns.length === 0 || best == null || worst == null) return null;
  const sortedR = [...returns].sort((a, b) => a - b);
  const sortedD = [...dips].sort((a, b) => a - b);
  const spanDays = Math.round((series[n - 1].t - series[0].t) / DAY);
  return {
    horizonDays,
    windows: returns.length,
    independent: Math.max(1, Math.floor(spanDays / horizonDays)),
    p10: quantile(sortedR, 0.1),
    median: quantile(sortedR, 0.5),
    p90: quantile(sortedR, 0.9),
    best,
    worst,
    lossShare: returns.filter((r) => r < 0).length / returns.length,
    halvedShare: returns.filter((r) => r < -0.5).length / returns.length,
    typicalDip: quantile(sortedD, 0.5),
    deepDip: quantile(sortedD, 0.1),
    ...returnHistogram(returns),
  };
}

/** How much to trust the count of separate periods, in words; null when there is enough. */
export function sampleNote(independent: number): string | null {
  if (independent < 3) return `Only ${independent} separate period${independent === 1 ? "" : "s"} of this length fit in the history, so this is a single story, not a pattern.`;
  if (independent < 10) return `Only ${independent} separate periods of this length fit in the history. Treat the spread as rough.`;
  return null;
}

// ── Scenario sandbox ───────────────────────────────────────────────────────

/** The gain needed to get back to even after losing `dropPct` percent (50 → +100%). Null for a total loss or nonsense. */
export function recoveryNeeded(dropPct: number): number | null {
  if (!(dropPct > 0) || dropPct >= 100) return null;
  return (1 / (1 - dropPct / 100) - 1) * 100;
}

/** An amount after a percentage change, never below zero. */
export function applyChange(amount: number, changePct: number): number {
  return Math.max(0, amount * (1 + changePct / 100));
}

// ── Settings from the address ──────────────────────────────────────────────

export const HORIZONS = [
  { key: "30d", label: "30 days", days: 30 },
  { key: "6m", label: "6 months", days: 182 },
  { key: "1y", label: "1 year", days: 365 },
  { key: "2y", label: "2 years", days: 730 },
  { key: "4y", label: "4 years", days: 1461 },
  { key: "max", label: "Since the first day", days: null },
] as const;

export type HorizonKey = (typeof HORIZONS)[number]["key"];

export const FREQUENCIES: { key: Frequency; label: string }[] = [
  { key: "week", label: "Every week" },
  { key: "2weeks", label: "Every 2 weeks" },
  { key: "month", label: "Every month" },
  { key: "quarter", label: "Every 3 months" },
];

export const SPREADS: { key: string; months: number | null; label: string }[] = [
  { key: "all", months: null, label: "Until the end" },
  { key: "3", months: 3, label: "Over 3 months" },
  { key: "6", months: 6, label: "Over 6 months" },
  { key: "12", months: 12, label: "Over 12 months" },
  { key: "24", months: 24, label: "Over 24 months" },
];

/** What the person picked for each way of buying, as shown back in the form. */
export type StrategyChoices = {
  keys: StrategyKey[];
  freq: Frequency;
  /** Months to spread over, or null for until the end. */
  spread: number | null;
  upfront: number;
  dipPct: number;
  tranches: number;
};

export type SimParams = {
  coin: string;
  budget: number;
  horizon: HorizonKey;
  feePct: number;
  choices: StrategyChoices;
  /** The same ways of buying are also run on Bitcoin, for comparison. */
  compareBtc: boolean;
  /** The ways of buying to run, in the order shown. */
  strategies: StrategySpec[];
};

export const TREND_MA_DAYS = 200;

/** The runnable plans for what was picked, in a fixed order. */
export function specsFor(c: StrategyChoices): StrategySpec[] {
  const out: StrategySpec[] = [];
  for (const k of STRATEGY_KEYS) {
    if (!c.keys.includes(k)) continue;
    if (k === "lump") out.push({ kind: "lump" });
    else if (k === "dca") out.push({ kind: "dca", every: c.freq, spreadMonths: c.spread, upfrontPct: c.upfront });
    else if (k === "value") out.push({ kind: "value", every: c.freq, spreadMonths: c.spread });
    else if (k === "dip") out.push({ kind: "dip", dipPct: c.dipPct, tranches: c.tranches });
    else out.push({ kind: "trend", maDays: TREND_MA_DAYS });
  }
  return out;
}

export type SimQuery = {
  coin?: string;
  amount?: string;
  horizon?: string;
  fee?: string;
  /** Ways to buy: one comma list, or several `s` values when sent by ticked boxes. */
  s?: string | string[];
  freq?: string;
  spread?: string;
  upfront?: string;
  dip?: string;
  tranches?: string;
  btc?: string;
  /** Present once the form has been sent, so an unticked box can be told from a first visit. */
  f?: string;
};

const num = (v: string | undefined) => (v == null || v.trim() === "" ? NaN : Number(v.replace(/,/g, "")));
const oneOf = <T extends number>(v: string | undefined, allowed: readonly T[], fallback: T): T => {
  const n = num(v);
  return (allowed as readonly number[]).includes(n) ? (n as T) : fallback;
};

export function parseSimParams(sp: SimQuery, isCoin: (id: string) => boolean): SimParams {
  const amount = num(sp.amount);
  const fee = num(sp.fee);
  const raw = Array.isArray(sp.s) ? sp.s.join(",") : sp.s;
  const asked = (raw ?? "").split(",").map((x) => x.trim()).filter((x): x is StrategyKey => (STRATEGY_KEYS as string[]).includes(x));
  // First visit: lump sum against monthly DCA. After the form is sent, exactly what was ticked.
  const keys: StrategyKey[] = raw == null && sp.f == null ? ["lump", "dca"] : STRATEGY_KEYS.filter((k) => asked.includes(k));
  const choices: StrategyChoices = {
    keys: keys.length > 0 ? keys : ["lump"],
    freq: FREQUENCIES.some((f) => f.key === sp.freq) ? (sp.freq as Frequency) : "month",
    spread: SPREADS.find((x) => x.key === sp.spread)?.months ?? null,
    upfront: oneOf(sp.upfront, [0, 25, 50] as const, 0),
    dipPct: oneOf(sp.dip, [10, 20, 30, 40] as const, 20),
    tranches: oneOf(sp.tranches, [3, 5, 10] as const, 5),
  };
  return {
    coin: sp.coin && isCoin(sp.coin) ? sp.coin : "bitcoin",
    budget: Number.isFinite(amount) ? Math.min(Math.max(amount, 1), 1_000_000_000) : 1000,
    horizon: HORIZONS.some((h) => h.key === sp.horizon) ? (sp.horizon as HorizonKey) : "1y",
    feePct: Number.isFinite(fee) ? Math.min(Math.max(fee, 0), 5) : 0.1,
    choices,
    compareBtc: sp.f != null ? sp.btc === "1" : true,
    strategies: specsFor(choices),
  };
}
