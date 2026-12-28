/**
 * Descriptive analysis of your crypto: how it is spread, how it has done, what it was
 * worth over time, how much it swings, how it did against Bitcoin and where in its range
 * you bought and sold. Pure functions, no database and no fetching.
 *
 * Nothing here says what to buy or sell; it only describes what you hold and have done.
 * Prices are US dollars; money is whole US cents; a "daily series" is one price per day,
 * oldest first (CoinGecko's `market_chart` for a year).
 */

import { computePosition, DUST, type CryptoTx, type Position, type Valued } from "./crypto";

export type DailyPoint = { t: number; price: number };

const DAY = 86_400_000;
const dayStart = (day: string) => Date.parse(`${day}T00:00:00Z`);

/** CoinGecko ids of well-known dollar stablecoins (matched by id, never by ticker). */
export const STABLECOIN_IDS: ReadonlySet<string> = new Set([
  "tether",
  "usd-coin",
  "dai",
  "ethena-usde",
  "first-digital-usd",
  "true-usd",
  "usdd",
  "paypal-usd",
  "usds",
  "usd1-wlfi",
  "ripple-usd",
  "gemini-dollar",
  "frax",
  "liquity-usd",
  "binance-usd",
  "pax-dollar",
]);

export const isStablecoin = (id: string): boolean => STABLECOIN_IDS.has(id);

/** Biggest share above which allocation is called concentrated. */
export const CONCENTRATED_SHARE = 0.5;

// ── Allocation ─────────────────────────────────────────────────────────────

export type AllocationRow = { id: string; symbol: string; name: string; valueCents: number; share: number };

export type Allocation = {
  rows: AllocationRow[];
  totalCents: number;
  top: AllocationRow | null;
  concentrated: boolean;
  /** Share of the value in known stablecoins (0 to 1). */
  stableShare: number;
};

export function allocation(
  coins: ReadonlyArray<{ id: string; symbol: string; name: string; valueCents: number | null }>,
): Allocation {
  const priced = coins.filter((c): c is typeof c & { valueCents: number } => (c.valueCents ?? 0) > 0);
  const totalCents = priced.reduce((s, c) => s + c.valueCents, 0);
  const rows = priced
    .map((c) => ({ id: c.id, symbol: c.symbol, name: c.name, valueCents: c.valueCents, share: c.valueCents / totalCents }))
    .sort((a, b) => b.valueCents - a.valueCents);
  const top = rows[0] ?? null;
  return {
    rows,
    totalCents,
    top,
    concentrated: top != null && top.share > CONCENTRATED_SHARE,
    stableShare: rows.filter((r) => isStablecoin(r.id)).reduce((s, r) => s + r.share, 0),
  };
}

// ── Performance ────────────────────────────────────────────────────────────

export type CoinInput = { id: string; symbol: string; name: string; position: Position; valued: Valued };

export type PerformanceRow = {
  id: string;
  symbol: string;
  name: string;
  /** Realized plus unrealized profit, in US cents. Unrealized counts only when the coin has a price. */
  pnlCents: number;
  /** Profit as a fraction of money put in (null when nothing was bought or the coin has no price). */
  returnPct: number | null;
  /** Price at which what you still hold, plus what you already took out, equals what you put in.
   * 0 means sales already covered your cost. Null when nothing is held. */
  breakEvenUsd: number | null;
  priced: boolean;
};

export type Performance = {
  rows: PerformanceRow[];
  moneyInCents: number;
  moneyOutCents: number;
  valueCents: number;
  realizedCents: number;
  unrealizedCents: number;
  pnlCents: number;
  /** Total profit as a fraction of money put in; null if nothing was bought. */
  returnPct: number | null;
  best: PerformanceRow | null;
  worst: PerformanceRow | null;
};

export function performance(coins: ReadonlyArray<CoinInput>): Performance {
  const rows: PerformanceRow[] = coins.map((c) => {
    const held = c.position.quantity > DUST;
    const priced = !held || c.valued.valueCents != null;
    const unrealized = held ? (c.valued.unrealizedCents ?? 0) : 0;
    const pnlCents = c.position.realizedCents + unrealized;
    const bought = c.position.boughtCents;
    const outstanding = c.position.boughtCents - c.position.soldCents;
    return {
      id: c.id,
      symbol: c.symbol,
      name: c.name,
      pnlCents,
      returnPct: priced && bought > 0 ? pnlCents / bought : null,
      breakEvenUsd: held ? Math.max(0, outstanding) / 100 / c.position.quantity : null,
      priced,
    };
  });
  const sum = (f: (c: CoinInput) => number) => coins.reduce((s, c) => s + f(c), 0);
  const moneyInCents = sum((c) => c.position.boughtCents);
  const realizedCents = sum((c) => c.position.realizedCents);
  const unrealizedCents = sum((c) => (c.position.quantity > DUST ? (c.valued.unrealizedCents ?? 0) : 0));
  const valueCents = sum((c) => c.valued.valueCents ?? 0);
  const pnlCents = realizedCents + unrealizedCents;
  const ranked = [...rows].filter((r) => r.priced).sort((a, b) => b.pnlCents - a.pnlCents);
  return {
    rows: ranked.concat(rows.filter((r) => !r.priced)),
    moneyInCents,
    moneyOutCents: sum((c) => c.position.soldCents),
    valueCents,
    realizedCents,
    unrealizedCents,
    pnlCents,
    returnPct: moneyInCents > 0 ? pnlCents / moneyInCents : null,
    best: ranked[0] ?? null,
    worst: ranked.length > 1 ? ranked[ranked.length - 1] : null,
  };
}

// ── Prices on a day ────────────────────────────────────────────────────────

/** The latest price at or before `t`, or null if the series starts after `t`. */
export function priceOnOrBefore(series: ReadonlyArray<DailyPoint>, t: number): number | null {
  let lo = 0;
  let hi = series.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (series[mid].t <= t) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found < 0 ? null : series[found].price;
}

// ── Value over time ────────────────────────────────────────────────────────

export type ValuePoint = {
  t: number;
  value: number;
  cost: number;
  /** Coins held that day. */
  held: number;
  /** Your own money in, less money taken out by sales, up to that day (US dollars). */
  netIn: number;
};

export type ValueOverTime = {
  /** One point per day: what you held was worth `value` and had cost `cost` (US dollars). */
  points: ValuePoint[];
  /** Coins with transactions but no price history: left out of `value`. */
  missing: string[];
  /** True when your first transaction is older than the price history, so the line starts later. */
  clipped: boolean;
};

export function valueOverTime(
  txsByCoin: ReadonlyMap<string, CryptoTx[]>,
  seriesByCoin: ReadonlyMap<string, ReadonlyArray<DailyPoint>>,
  endMs: number,
): ValueOverTime {
  const coins = [...txsByCoin.keys()].filter((id) => (txsByCoin.get(id) ?? []).length > 0);
  const missing = coins.filter((id) => (seriesByCoin.get(id)?.length ?? 0) < 2);
  const used = coins.filter((id) => !missing.includes(id));
  if (used.length === 0) return { points: [], missing, clipped: false };

  const firstTx = Math.min(...used.flatMap((id) => txsByCoin.get(id)!.map((t) => dayStart(t.occurredOn))));
  const historyStart = Math.min(...used.map((id) => seriesByCoin.get(id)![0].t));
  const start = Math.max(firstTx, Math.floor(historyStart / DAY) * DAY);
  const sorted = new Map(used.map((id) => [id, txsByCoin.get(id)!]));

  const points: ValuePoint[] = [];
  for (let day = start; day <= endMs; day += DAY) {
    const dayEnd = day + DAY - 1;
    const iso = new Date(day).toISOString().slice(0, 10);
    let value = 0;
    let cost = 0;
    let held = 0;
    let netIn = 0;
    for (const id of used) {
      const soFar = sorted.get(id)!.filter((t) => t.occurredOn <= iso);
      for (const t of soFar) netIn += (t.type === "buy" ? t.totalCents : -t.totalCents) / 100;
      const p = computePosition(soFar);
      if (p.quantity <= DUST) continue;
      const series = seriesByCoin.get(id)!;
      const price = priceOnOrBefore(series, Math.min(dayEnd, endMs)) ?? series[0].price;
      value += p.quantity * price;
      cost += p.costCents / 100;
      held += 1;
    }
    points.push({ t: day, value, cost, held, netIn });
  }
  return { points, missing, clipped: firstTx < Math.floor(historyStart / DAY) * DAY };
}

// ── Risk ───────────────────────────────────────────────────────────────────

export type Risk = {
  /** Typical size of a day's move, in percent: the spread of daily changes over the last 30 days. */
  dailyMovePct: number;
  /** Worst fall from a peak to a later low over the last 90 days, as a negative fraction. */
  maxDrawdown: number;
  /** Where the price is now relative to its 90-day peak (0 at the peak, negative below). */
  fromPeak: number;
};

const lastDays = (series: ReadonlyArray<DailyPoint>, days: number) => {
  const cut = series[series.length - 1].t - days * DAY;
  return series.filter((p) => p.t >= cut);
};

export function risk(series: ReadonlyArray<DailyPoint>): Risk | null {
  if (series.length < 16) return null;
  const month = lastDays(series, 30);
  const returns: number[] = [];
  for (let i = 1; i < month.length; i++) returns.push(month[i].price / month[i - 1].price - 1);
  if (returns.length < 14) return null;
  const mean = returns.reduce((s, r) => s + r, 0) / returns.length;
  const variance = returns.reduce((s, r) => s + (r - mean) ** 2, 0) / (returns.length - 1);

  let peak = 0;
  let maxDrawdown = 0;
  for (const p of lastDays(series, 90)) {
    peak = Math.max(peak, p.price);
    maxDrawdown = Math.min(maxDrawdown, p.price / peak - 1);
  }
  return {
    dailyMovePct: Math.sqrt(variance) * 100,
    maxDrawdown,
    fromPeak: series[series.length - 1].price / peak - 1,
  };
}

// ── Against Bitcoin ────────────────────────────────────────────────────────

export const BTC_RANGES = [7, 30, 90] as const;

/** Change over the last `days` days, or null if the series does not go back that far. */
export function changeOver(series: ReadonlyArray<DailyPoint>, days: number): number | null {
  if (series.length < 2) return null;
  const last = series[series.length - 1];
  const from = last.t - days * DAY;
  if (series[0].t > from + 1.5 * DAY) return null;
  const start = priceOnOrBefore(series, from);
  return start == null ? null : last.price / start - 1;
}

export type VsBitcoin = { days: number; coin: number | null; btc: number | null; diff: number | null };

export function versusBitcoin(series: ReadonlyArray<DailyPoint>, btc: ReadonlyArray<DailyPoint>): VsBitcoin[] {
  return BTC_RANGES.map((days) => {
    const coin = changeOver(series, days);
    const b = changeOver(btc, days);
    return { days, coin, btc: b, diff: coin != null && b != null ? coin - b : null };
  });
}

// ── Buy and sell timing ────────────────────────────────────────────────────

export type TimingPoint = {
  day: string;
  type: "buy" | "sell";
  /** What you paid or got per coin (fees included in the total), in US dollars. */
  priceUsd: number;
  /** Where that price sat in the previous 90 days' range: 0 = the low, 1 = the high. */
  position: number;
};

export const TIMING_WINDOW_DAYS = 90;
const TIMING_MIN_DAYS = 30;

export function tradeTiming(txs: ReadonlyArray<CryptoTx>, series: ReadonlyArray<DailyPoint>): TimingPoint[] {
  const out: TimingPoint[] = [];
  for (const tx of txs) {
    if (!(tx.quantity > 0) || !(tx.totalCents > 0)) continue;
    const at = dayStart(tx.occurredOn);
    const window = series.filter((p) => p.t < at && p.t >= at - TIMING_WINDOW_DAYS * DAY);
    if (window.length < TIMING_MIN_DAYS || window[window.length - 1].t - window[0].t < (TIMING_MIN_DAYS - 1) * DAY) continue;
    const prices = window.map((p) => p.price);
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    if (high === low) continue;
    const priceUsd = tx.totalCents / 100 / tx.quantity;
    out.push({
      day: tx.occurredOn,
      type: tx.type,
      priceUsd,
      position: Math.min(1, Math.max(0, (priceUsd - low) / (high - low))),
    });
  }
  return out;
}

/** Average position of your buys and of your sells (null when there are none to judge). */
export function averageTiming(points: ReadonlyArray<TimingPoint>): { buy: number | null; sell: number | null; buys: number; sells: number } {
  const avg = (t: "buy" | "sell") => {
    const p = points.filter((x) => x.type === t);
    return { n: p.length, mean: p.length ? p.reduce((s, x) => s + x.position, 0) / p.length : null };
  };
  const b = avg("buy");
  const s = avg("sell");
  return { buy: b.mean, sell: s.mean, buys: b.n, sells: s.n };
}
