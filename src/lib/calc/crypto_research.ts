/**
 * Market-wide and per-coin figures for the Market overview and the Research page (pure).
 *
 * These describe size, supply, liquidity, distance from extremes, trend and how a coin moves
 * with Bitcoin. They are facts to read, not a verdict: nothing here says a coin is cheap or
 * dear, or what to do about it.
 */

import type { CoinDetail, MarketCoin } from "./coingecko";
import { changeOver, isStablecoin, risk, versusBitcoin, type DailyPoint, type Risk, type VsBitcoin } from "./crypto_analysis";

const DAY = 86_400_000;

// ── The whole market (from the top-coins list) ─────────────────────────────

export type Breadth = { up24h: number; down24h: number; of24h: number; up7d: number; down7d: number; of7d: number };

/** How many of the listed coins rose and fell over 24 hours and 7 days. */
export function breadth(coins: ReadonlyArray<MarketCoin>): Breadth {
  const count = (pick: (c: MarketCoin) => number | null) => {
    const v = coins.map(pick).filter((x): x is number => x != null);
    return { up: v.filter((x) => x > 0).length, down: v.filter((x) => x < 0).length, of: v.length };
  };
  const a = count((c) => c.change24hPct);
  const b = count((c) => c.change7dPct);
  return { up24h: a.up, down24h: a.down, of24h: a.of, up7d: b.up, down7d: b.down, of7d: b.of };
}

/** Biggest risers and fallers over 24 hours, leaving out stablecoins (they barely move by design). */
export function movers(coins: ReadonlyArray<MarketCoin>, n = 5): { gainers: MarketCoin[]; losers: MarketCoin[] } {
  const moving = coins.filter((c) => c.change24hPct != null && !isStablecoin(c.id));
  const byChange = [...moving].sort((a, b) => (b.change24hPct as number) - (a.change24hPct as number));
  return {
    gainers: byChange.filter((c) => (c.change24hPct as number) > 0).slice(0, n),
    losers: byChange.filter((c) => (c.change24hPct as number) < 0).slice(-n).reverse(),
  };
}

/** Stablecoins' share (0 to 1) of the listed coins' combined market cap; null without cap data. */
export function stableShareOfList(coins: ReadonlyArray<MarketCoin>): number | null {
  const withCap = coins.filter((c) => c.marketCapUsd != null && c.marketCapUsd > 0);
  const total = withCap.reduce((s, c) => s + (c.marketCapUsd as number), 0);
  if (total <= 0) return null;
  return withCap.filter((c) => isStablecoin(c.id)).reduce((s, c) => s + (c.marketCapUsd as number), 0) / total;
}

/** A plain label for CoinGecko's 0 to 100 fear-and-greed value. */
export function fearGreedBand(value: number): string {
  return value < 25 ? "extreme fear" : value < 45 ? "fear" : value <= 55 ? "neutral" : value <= 75 ? "greed" : "extreme greed";
}

// ── One coin ───────────────────────────────────────────────────────────────

/** The average of the last `n` daily prices, or null with fewer than `n`. */
export function movingAverage(series: ReadonlyArray<DailyPoint>, n: number): number | null {
  if (series.length < n) return null;
  return series.slice(-n).reduce((s, p) => s + p.price, 0) / n;
}

export type Trend = "above both" | "below both" | "between" | null;

/** Where the price is against its 50-day and 200-day averages. */
export function trendState(price: number, ma50: number | null, ma200: number | null): Trend {
  if (ma50 == null || ma200 == null) return null;
  if (price > ma50 && price > ma200) return "above both";
  if (price < ma50 && price < ma200) return "below both";
  return "between";
}

/** Where the latest price sits in the last `days` days' range: 0 = the low, 1 = the high. */
export function rangePosition(series: ReadonlyArray<DailyPoint>, days = 365): { low: number; high: number; position: number } | null {
  if (series.length < 2) return null;
  const last = series[series.length - 1];
  const window = series.filter((p) => p.t >= last.t - days * DAY);
  if (window.length < 2) return null;
  const prices = window.map((p) => p.price);
  const low = Math.min(...prices);
  const high = Math.max(...prices);
  return { low, high, position: high === low ? 0.5 : (last.price - low) / (high - low) };
}

/** How closely two coins' daily changes move together over the last `days` days (-1 to 1); null with too little overlap. */
export function correlation(a: ReadonlyArray<DailyPoint>, b: ReadonlyArray<DailyPoint>, days = 90): number | null {
  const key = (t: number) => Math.floor(t / DAY);
  const returns = (s: ReadonlyArray<DailyPoint>) => {
    const out = new Map<number, number>();
    for (let i = 1; i < s.length; i++) out.set(key(s[i].t), s[i].price / s[i - 1].price - 1);
    return out;
  };
  const ra = returns(a);
  const rb = returns(b);
  const lastDay = Math.max(...ra.keys());
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [d, x] of ra) {
    const y = rb.get(d);
    if (y != null && d > lastDay - days) {
      xs.push(x);
      ys.push(y);
    }
  }
  if (xs.length < 20) return null;
  const mean = (v: number[]) => v.reduce((s, x) => s + x, 0) / v.length;
  const mx = mean(xs);
  const my = mean(ys);
  let sxy = 0;
  let sxx = 0;
  let syy = 0;
  for (let i = 0; i < xs.length; i++) {
    sxy += (xs[i] - mx) * (ys[i] - my);
    sxx += (xs[i] - mx) ** 2;
    syy += (ys[i] - my) ** 2;
  }
  return sxx === 0 || syy === 0 ? null : sxy / Math.sqrt(sxx * syy);
}

export type SupplyFacts = {
  /** Circulating supply as a share of the most that will exist (max supply, else total). Null if unknown. */
  circulatingShare: number | null;
  /** Which supply that share is measured against. */
  basis: "max" | "total" | null;
  /** Market cap over fully diluted value: 1 means every coin is already out. Null if unknown. */
  capToFdv: number | null;
  /** 24h trading volume as a share of market cap. */
  volumeToCap: number | null;
};

export function supplyFacts(d: CoinDetail): SupplyFacts {
  const ceiling = d.max ?? d.total;
  const share = d.circulating != null && ceiling != null && ceiling > 0 ? Math.min(1, d.circulating / ceiling) : null;
  return {
    circulatingShare: share,
    basis: share == null ? null : d.max != null ? "max" : "total",
    capToFdv: d.marketCapUsd != null && d.fdvUsd != null && d.fdvUsd > 0 ? Math.min(1, d.marketCapUsd / d.fdvUsd) : null,
    volumeToCap: d.volume24hUsd != null && d.marketCapUsd != null && d.marketCapUsd > 0 ? d.volume24hUsd / d.marketCapUsd : null,
  };
}

export type ResearchMetrics = {
  supply: SupplyFacts;
  ma50: number | null;
  ma200: number | null;
  trend: Trend;
  priceVs50: number | null;
  priceVs200: number | null;
  range1y: { low: number; high: number; position: number } | null;
  risk: Risk | null;
  vsBtc: VsBitcoin[] | null;
  /** Change over a year from the price history (null when it does not go back that far). */
  year: number | null;
  /** Correlation with Bitcoin's daily moves over 90 days. Null for Bitcoin itself. */
  btcCorrelation: number | null;
};

export function researchMetrics(
  detail: CoinDetail,
  series: ReadonlyArray<DailyPoint> | null,
  btc: ReadonlyArray<DailyPoint> | null,
): ResearchMetrics {
  const supply = supplyFacts(detail);
  if (!series || series.length < 2) {
    return { supply, ma50: null, ma200: null, trend: null, priceVs50: null, priceVs200: null, range1y: null, risk: null, vsBtc: null, year: null, btcCorrelation: null };
  }
  const price = series[series.length - 1].price;
  const ma50 = movingAverage(series, 50);
  const ma200 = movingAverage(series, 200);
  const isBtc = detail.id === "bitcoin";
  return {
    supply,
    ma50,
    ma200,
    trend: trendState(price, ma50, ma200),
    priceVs50: ma50 ? price / ma50 - 1 : null,
    priceVs200: ma200 ? price / ma200 - 1 : null,
    range1y: rangePosition(series, 365),
    risk: risk(series),
    vsBtc: btc && !isBtc ? versusBitcoin(series, btc) : null,
    year: changeOver(series, 364),
    btcCorrelation: btc && !isBtc ? correlation(series, btc, 90) : null,
  };
}
