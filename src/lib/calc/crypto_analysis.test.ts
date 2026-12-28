import { describe, expect, it } from "vitest";
import {
  allocation,
  averageTiming,
  changeOver,
  isStablecoin,
  performance,
  priceOnOrBefore,
  risk,
  tradeTiming,
  valueOverTime,
  versusBitcoin,
  type DailyPoint,
} from "./crypto_analysis";
import { computePosition, valuePosition, type CryptoTx } from "./crypto";

const DAY = 86_400_000;
const T0 = Date.parse("2026-01-01T00:00:00Z");
const series = (prices: number[], start = T0): DailyPoint[] => prices.map((price, i) => ({ t: start + i * DAY, price }));
const buy = (quantity: number, dollars: number, occurredOn: string): CryptoTx => ({ type: "buy", quantity, totalCents: dollars * 100, occurredOn });
const sell = (quantity: number, dollars: number, occurredOn: string): CryptoTx => ({ type: "sell", quantity, totalCents: dollars * 100, occurredOn });
const coin = (id: string, txs: CryptoTx[], price: number | null) => {
  const position = computePosition(txs);
  return { id, symbol: id.toUpperCase(), name: id, position, valued: valuePosition(position, price) };
};

describe("allocation", () => {
  it("shares value, biggest first, ignoring unpriced and empty coins", () => {
    const a = allocation([
      { id: "a", symbol: "A", name: "A", valueCents: 30_000 },
      { id: "b", symbol: "B", name: "B", valueCents: 10_000 },
      { id: "c", symbol: "C", name: "C", valueCents: null },
      { id: "d", symbol: "D", name: "D", valueCents: 0 },
    ]);
    expect(a.rows.map((r) => r.id)).toEqual(["a", "b"]);
    expect(a.rows[0].share).toBeCloseTo(0.75);
    expect(a.totalCents).toBe(40_000);
  });

  it("calls it concentrated only when one coin is over half", () => {
    const mk = (x: number, y: number) =>
      allocation([{ id: "a", symbol: "A", name: "A", valueCents: x }, { id: "b", symbol: "B", name: "B", valueCents: y }]);
    expect(mk(60, 40).concentrated).toBe(true);
    expect(mk(50, 50).concentrated).toBe(false);
  });

  it("sums the stablecoin share by id", () => {
    const a = allocation([
      { id: "tether", symbol: "USDT", name: "Tether", valueCents: 25_000 },
      { id: "bitcoin", symbol: "BTC", name: "Bitcoin", valueCents: 75_000 },
    ]);
    expect(a.stableShare).toBeCloseTo(0.25);
    expect(isStablecoin("tether")).toBe(true);
    expect(isStablecoin("fake-usdt")).toBe(false);
  });

  it("is empty with nothing priced", () => {
    const a = allocation([]);
    expect(a.top).toBeNull();
    expect(a.concentrated).toBe(false);
    expect(a.stableShare).toBe(0);
  });
});

describe("performance", () => {
  it("adds realized and unrealized profit and ranks coins", () => {
    const p = performance([
      coin("up", [buy(1, 100, "2026-01-01")], 150), // +50
      coin("down", [buy(1, 100, "2026-01-01")], 70), // -30
      coin("sold", [buy(1, 100, "2026-01-01"), sell(1, 130, "2026-02-01")], 5), // +30 realized
    ]);
    expect(p.best?.id).toBe("up");
    expect(p.worst?.id).toBe("down");
    expect(p.pnlCents).toBeCloseTo(5_000 - 3_000 + 3_000);
    expect(p.moneyInCents).toBe(30_000);
    expect(p.returnPct).toBeCloseTo(5_000 / 30_000);
  });

  it("works out a break-even that counts what you already took out", () => {
    const p = performance([coin("x", [buy(2, 200, "2026-01-01"), sell(1, 150, "2026-02-01")], 100)]);
    // Put in 200, took out 150, still hold 1: the coin must reach $50 to be even.
    expect(p.rows[0].breakEvenUsd).toBeCloseTo(50);
  });

  it("shows 0 when sales already covered the cost, and null for a closed coin", () => {
    const covered = performance([coin("x", [buy(2, 100, "2026-01-01"), sell(1, 150, "2026-02-01")], 10)]);
    expect(covered.rows[0].breakEvenUsd).toBe(0);
    const closed = performance([coin("y", [buy(1, 100, "2026-01-01"), sell(1, 90, "2026-02-01")], null)]);
    expect(closed.rows[0].breakEvenUsd).toBeNull();
    expect(closed.rows[0].pnlCents).toBeCloseTo(-1_000);
  });

  it("keeps an unpriced holding out of the ranking", () => {
    const p = performance([coin("a", [buy(1, 100, "2026-01-01")], null), coin("b", [buy(1, 100, "2026-01-01")], 120)]);
    expect(p.rows.map((r) => r.id)).toEqual(["b", "a"]);
    expect(p.rows[1].priced).toBe(false);
    expect(p.best?.id).toBe("b");
    expect(p.worst).toBeNull();
  });
});

describe("priceOnOrBefore", () => {
  const s = series([1, 2, 3]);
  it("finds the latest point at or before a time", () => {
    expect(priceOnOrBefore(s, T0 + 1.5 * DAY)).toBe(2);
    expect(priceOnOrBefore(s, T0 + 10 * DAY)).toBe(3);
  });
  it("is null before the series starts", () => {
    expect(priceOnOrBefore(s, T0 - 1)).toBeNull();
  });
});

describe("valueOverTime", () => {
  it("values what you held each day and tracks its cost", () => {
    const txs = new Map([["a", [buy(2, 20, "2026-01-02")]]]);
    const s = new Map([["a", series([10, 10, 12, 15])]]); // Jan 1..4
    const v = valueOverTime(txs, s, T0 + 3 * DAY + 1000);
    // From the first trade day (Jan 2): 2 coins at $10, $12, $15.
    expect(v.points.map((p) => p.value)).toEqual([20, 24, 30]);
    expect(v.points.map((p) => p.cost)).toEqual([20, 20, 20]);
    expect(v.points.map((p) => p.held)).toEqual([1, 1, 1]);
    expect(v.clipped).toBe(false);
  });

  it("drops value to zero after everything is sold", () => {
    const txs = new Map([["a", [buy(1, 10, "2026-01-01"), sell(1, 12, "2026-01-03")]]]);
    const s = new Map([["a", series([10, 11, 12, 13])]]);
    const v = valueOverTime(txs, s, T0 + 3 * DAY);
    expect(v.points.map((p) => p.value)).toEqual([10, 11, 0, 0]);
    expect(v.points.map((p) => p.cost)).toEqual([10, 10, 0, 0]);
    expect(v.points.map((p) => p.held)).toEqual([1, 1, 0, 0]);
  });

  it("keeps a running total of money in, less money taken out", () => {
    const txs = new Map([["a", [buy(1, 10, "2026-01-01"), buy(1, 11, "2026-01-02"), sell(1, 12, "2026-01-03")]]]);
    const v = valueOverTime(txs, new Map([["a", series([10, 11, 12, 13])]]), T0 + 3 * DAY);
    expect(v.points.map((p) => p.netIn)).toEqual([10, 21, 9, 9]);
  });

  it("starts where the price history starts and says so when your first trade is older", () => {
    const txs = new Map([["a", [buy(1, 10, "2025-12-01")]]]);
    const s = new Map([["a", series([10, 11, 12])]]);
    const v = valueOverTime(txs, s, T0 + 2 * DAY);
    expect(v.points[0].t).toBe(T0);
    expect(v.clipped).toBe(true);
  });

  it("lists coins with no price history instead of valuing them at zero silently", () => {
    const txs = new Map([["a", [buy(1, 10, "2026-01-01")]], ["b", [buy(1, 5, "2026-01-01")]]]);
    const s = new Map([["a", series([10, 11])]]);
    const v = valueOverTime(txs, s, T0 + DAY);
    expect(v.missing).toEqual(["b"]);
    expect(v.points[1].value).toBe(11);
  });

  it("is empty with no usable coins", () => {
    expect(valueOverTime(new Map(), new Map(), T0).points).toEqual([]);
  });
});

describe("risk", () => {
  it("needs enough history", () => {
    expect(risk(series([1, 2, 3]))).toBeNull();
  });

  it("is zero swing for a flat price", () => {
    const r = risk(series(Array(60).fill(5)))!;
    expect(r.dailyMovePct).toBeCloseTo(0);
    expect(r.maxDrawdown).toBe(0);
    expect(r.fromPeak).toBe(0);
  });

  it("measures the worst fall from a peak and how far below it the price is now", () => {
    const prices = [...Array(40).fill(100), 200, 100, 150, ...Array(20).fill(150)];
    const r = risk(series(prices))!;
    expect(r.maxDrawdown).toBeCloseTo(-0.5);
    expect(r.fromPeak).toBeCloseTo(-0.25);
    expect(r.dailyMovePct).toBeGreaterThan(0);
  });
});

describe("versusBitcoin", () => {
  const coinS = series(Array.from({ length: 100 }, (_, i) => 100 + i)); // steady climb
  const btcS = series(Array(100).fill(100));
  it("compares changes over 7, 30 and 90 days", () => {
    const r = versusBitcoin(coinS, btcS);
    expect(r.map((x) => x.days)).toEqual([7, 30, 90]);
    expect(r[0].coin).toBeCloseTo(199 / 192 - 1);
    expect(r[0].btc).toBeCloseTo(0);
    expect(r[0].diff).toBeCloseTo(199 / 192 - 1);
  });

  it("gives null when the series is too short for a range", () => {
    expect(changeOver(series([1, 2, 3]), 30)).toBeNull();
    expect(versusBitcoin(series([1, 2, 3]), btcS)[1].diff).toBeNull();
  });
});

describe("tradeTiming", () => {
  // Jan 1 .. Feb 28: $100 up to $159. A trade on Mar 1 looks at the 59 days before it ($100 to $158).
  const s = series(Array.from({ length: 60 }, (_, i) => 100 + i));

  it("places a buy within the previous range: 0 is the low, 1 the high", () => {
    const [low, mid] = tradeTiming([buy(1, 100, "2026-03-01"), buy(1, 130, "2026-03-01")], s);
    expect(low.position).toBe(0);
    expect(mid.position).toBeCloseTo((130 - 100) / (158 - 100));
  });

  it("clamps prices outside the range", () => {
    const [p] = tradeTiming([sell(1, 500, "2026-03-01")], s);
    expect(p.position).toBe(1);
  });

  it("skips trades without enough earlier history", () => {
    expect(tradeTiming([buy(1, 100, "2026-01-10")], s)).toEqual([]);
  });

  it("averages buys and sells separately", () => {
    const pts = tradeTiming([buy(1, 100, "2026-03-01"), buy(1, 159, "2026-03-01"), sell(1, 159, "2026-03-01")], s);
    const a = averageTiming(pts);
    expect(a.buy).toBeCloseTo(0.5);
    expect(a.sell).toBe(1);
    expect([a.buys, a.sells]).toEqual([2, 1]);
    expect(averageTiming([])).toEqual({ buy: null, sell: null, buys: 0, sells: 0 });
  });
});
