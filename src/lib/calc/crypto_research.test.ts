import { describe, expect, it } from "vitest";
import type { CoinDetail, MarketCoin } from "./coingecko";
import {
  breadth,
  correlation,
  fearGreedBand,
  movers,
  movingAverage,
  rangePosition,
  researchMetrics,
  stableShareOfList,
  supplyFacts,
  trendState,
} from "./crypto_research";
import type { DailyPoint } from "./crypto_analysis";

const DAY = 86_400_000;
const T0 = Date.parse("2026-01-01T00:00:00Z");
const series = (prices: number[]): DailyPoint[] => prices.map((price, i) => ({ t: T0 + i * DAY, price }));

const coin = (id: string, c24: number | null, c7: number | null = null, cap: number | null = 1000): MarketCoin => ({
  id,
  symbol: id.toUpperCase(),
  name: id,
  rank: null,
  priceUsd: 1,
  change24hPct: c24,
  change7dPct: c7,
  marketCapUsd: cap,
  volume24hUsd: null,
  spark: [],
});

describe("breadth and movers", () => {
  const list = [coin("a", 5, 1), coin("b", -3, -2), coin("c", 0, null), coin("d", null, 4), coin("tether", 0.01, 0)];

  it("counts risers and fallers, ignoring missing changes", () => {
    expect(breadth(list)).toEqual({ up24h: 2, down24h: 1, of24h: 4, up7d: 2, down7d: 1, of7d: 4 });
  });

  it("lists the biggest gainers and losers without stablecoins", () => {
    const m = movers([coin("a", 5), coin("b", -3), coin("e", 9), coin("f", -8), coin("tether", 0.2), coin("z", 0)], 2);
    expect(m.gainers.map((c) => c.id)).toEqual(["e", "a"]);
    expect(m.losers.map((c) => c.id)).toEqual(["f", "b"]);
  });

  it("does not call a flat coin a gainer or loser", () => {
    const m = movers([coin("z", 0)], 5);
    expect(m.gainers).toEqual([]);
    expect(m.losers).toEqual([]);
  });
});

describe("stableShareOfList", () => {
  it("is the stablecoin share of combined market cap", () => {
    expect(stableShareOfList([coin("tether", 0, 0, 300), coin("usd-coin", 0, 0, 100), coin("bitcoin", 0, 0, 600)])).toBeCloseTo(0.4);
  });
  it("is null without cap data", () => {
    expect(stableShareOfList([coin("a", 0, 0, null)])).toBeNull();
  });
});

describe("fearGreedBand", () => {
  it("names the bands", () => {
    expect([10, 30, 50, 65, 90].map(fearGreedBand)).toEqual(["extreme fear", "fear", "neutral", "greed", "extreme greed"]);
  });
});

describe("moving average and trend", () => {
  it("averages the last n prices, or null with too few", () => {
    expect(movingAverage(series([1, 2, 3, 4]), 2)).toBe(3.5);
    expect(movingAverage(series([1, 2]), 3)).toBeNull();
  });
  it("places the price against both averages", () => {
    expect(trendState(10, 8, 9)).toBe("above both");
    expect(trendState(5, 8, 9)).toBe("below both");
    expect(trendState(8.5, 8, 9)).toBe("between");
    expect(trendState(8.5, null, 9)).toBeNull();
  });
});

describe("rangePosition", () => {
  it("is 0 at the low and 1 at the high", () => {
    expect(rangePosition(series([5, 10, 5]))?.position).toBe(0);
    expect(rangePosition(series([5, 3, 10]))?.position).toBe(1);
    expect(rangePosition(series([10, 20, 15]))?.position).toBeCloseTo(0.5);
  });
  it("centres a flat price and needs two points", () => {
    expect(rangePosition(series([4, 4, 4]))?.position).toBe(0.5);
    expect(rangePosition(series([4]))).toBeNull();
  });
});

describe("correlation", () => {
  const wave = (n: number, k: number) => series(Array.from({ length: n }, (_, i) => 100 * (1 + 0.05 * Math.sin(i * k) + i * 0.001)));
  it("is near 1 for the same moves and near -1 for opposite moves", () => {
    const a = wave(60, 0.7);
    expect(correlation(a, a)).toBeCloseTo(1);
    const inverse = series(a.map((p, i) => 10000 / p.price + i * 0));
    expect(correlation(a, inverse)!).toBeLessThan(-0.95);
  });
  it("is null with too little overlap or no variation", () => {
    expect(correlation(wave(10, 0.7), wave(10, 0.7))).toBeNull();
    expect(correlation(series(Array(40).fill(5)), wave(40, 0.7))).toBeNull();
  });
});

const detail = (over: Partial<CoinDetail> = {}): CoinDetail => ({
  id: "solana",
  symbol: "SOL",
  name: "Solana",
  rank: 7,
  categories: [],
  description: "",
  homepage: null,
  priceUsd: 58,
  marketCapUsd: 35e9,
  fdvUsd: 37.5e9,
  volume24hUsd: 1.6e9,
  circulating: 600e6,
  total: 640e6,
  max: null,
  athUsd: 293,
  athChangePct: -80,
  athDate: null,
  atlUsd: 0.5,
  atlChangePct: 11000,
  atlDate: null,
  changes: { d1: null, d7: null, d30: null, d200: null, y1: null },
  ...over,
});

describe("supplyFacts", () => {
  it("measures supply against the max when there is one, else the total", () => {
    const noMax = supplyFacts(detail());
    expect(noMax.basis).toBe("total");
    expect(noMax.circulatingShare).toBeCloseTo(600 / 640);
    const capped = supplyFacts(detail({ circulating: 19e6, max: 21e6, total: 20e6 }));
    expect(capped.basis).toBe("max");
    expect(capped.circulatingShare).toBeCloseTo(19 / 21);
  });
  it("works out cap over FDV and volume over cap", () => {
    const f = supplyFacts(detail());
    expect(f.capToFdv).toBeCloseTo(35 / 37.5);
    expect(f.volumeToCap).toBeCloseTo(1.6 / 35);
  });
  it("is null where the data is missing", () => {
    const f = supplyFacts(detail({ circulating: null, fdvUsd: null, marketCapUsd: null }));
    expect(f).toEqual({ circulatingShare: null, basis: null, capToFdv: null, volumeToCap: null });
  });
});

describe("researchMetrics", () => {
  const long = series(Array.from({ length: 366 }, (_, i) => 100 + i * 0.1));
  const btc = series(Array.from({ length: 366 }, (_, i) => 1000 + Math.sin(i / 3) * 50));

  it("builds averages, trend, range and risk from a year of prices", () => {
    const m = researchMetrics(detail(), long, btc);
    expect(m.ma50).not.toBeNull();
    expect(m.ma200).not.toBeNull();
    expect(m.trend).toBe("above both");
    expect(m.range1y?.position).toBe(1);
    expect(m.risk).not.toBeNull();
    expect(m.vsBtc).toHaveLength(3);
    expect(m.year).toBeCloseTo(136.5 / 100.1 - 1, 1);
  });

  it("skips the Bitcoin comparison for Bitcoin itself", () => {
    const m = researchMetrics(detail({ id: "bitcoin" }), long, long);
    expect(m.vsBtc).toBeNull();
    expect(m.btcCorrelation).toBeNull();
  });

  it("still gives supply facts without any price history", () => {
    const m = researchMetrics(detail(), null, null);
    expect(m.supply.capToFdv).not.toBeNull();
    expect(m.ma50).toBeNull();
    expect(m.trend).toBeNull();
    expect(m.risk).toBeNull();
  });
});
