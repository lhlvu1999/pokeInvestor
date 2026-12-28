import { describe, expect, it } from "vitest";
import { addMonthsUtc, describeStrategy, schedule, simulate, type StrategySpec } from "./crypto_strategies";
import type { DailyPoint } from "./crypto_analysis";

const DAY = 86_400_000;
const T0 = Date.parse("2026-01-01T00:00:00Z");
const daily = (prices: number[], t0 = T0): DailyPoint[] => prices.map((price, i) => ({ t: t0 + i * DAY, price }));
const run = (prices: number[], spec: StrategySpec, over: Partial<{ budget: number; fee: number; startT: number }> = {}) =>
  simulate(daily(prices), spec, { budget: over.budget ?? 1000, startT: over.startT ?? T0, feePct: over.fee ?? 0 })!;

describe("schedule", () => {
  it("adds calendar months, clamping a short month", () => {
    expect(new Date(addMonthsUtc(Date.parse("2026-01-31T00:00:00Z"), 1)).toISOString().slice(0, 10)).toBe("2026-02-28");
    expect(new Date(addMonthsUtc(Date.parse("2026-11-15T00:00:00Z"), 3)).toISOString().slice(0, 10)).toBe("2027-02-15");
  });

  it("runs to the end inclusive with no spread, and stops before the spread window ends otherwise", () => {
    expect(schedule(T0, T0 + 20 * DAY, "week", null)).toEqual([T0, T0 + 7 * DAY, T0 + 14 * DAY]);
    expect(schedule(T0, T0 + 20 * DAY, "2weeks", null)).toEqual([T0, T0 + 14 * DAY]);
    expect(schedule(T0, T0 + 400 * DAY, "month", 3)).toHaveLength(3); // Jan, Feb, Mar (not Apr 1)
    expect(schedule(T0, T0 + 400 * DAY, "quarter", 12)).toHaveLength(4);
    expect(schedule(T0, T0 + 400 * DAY, "month", null)).toHaveLength(14);
  });

  it("always has at least the start", () => {
    expect(schedule(T0, T0 + 2 * DAY, "month", null)).toEqual([T0]);
  });
});

describe("lump sum", () => {
  it("turns the budget into coins at the first price", () => {
    const b = run([100, 50, 200], { kind: "lump" });
    expect(b.points.map((p) => p.value)).toEqual([1000, 500, 2000]);
    expect(b.finalValue).toBe(2000);
    expect(b.returnPct).toBe(1);
    expect(b.buys).toBe(1);
    expect(b.sells).toBe(0);
    expect(b.cashLeft).toBe(0);
  });

  it("takes the fee from the purchase", () => {
    expect(run([100, 100], { kind: "lump" }, { fee: 1 }).finalValue).toBeCloseTo(990);
  });

  it("measures the lowest point, the biggest fall and days below the budget", () => {
    const b = run([100, 120, 60, 90, 130], { kind: "lump" });
    expect(b.lowest.pct).toBeCloseTo(-0.4);
    expect(b.lowest.t).toBe(T0 + 2 * DAY);
    expect(b.lowest.dollars).toBeCloseTo(-400);
    // peak 1200 on day 1, trough 600 on day 2
    expect(b.maxDrawdown.pct).toBeCloseTo(-0.5);
    expect(b.maxDrawdown.peakT).toBe(T0 + DAY);
    expect(b.maxDrawdown.troughT).toBe(T0 + 2 * DAY);
    expect(b.belowBudgetShare).toBeCloseTo(2 / 5);
    expect(b.averageInvested).toBe(1);
  });

  it("starts at the first price on or after the start day and annualizes over the days held", () => {
    const b = simulate(daily(Array.from({ length: 366 }, (_, i) => 100 * 2 ** (i / 365))), { kind: "lump" }, { budget: 100, startT: T0 - 5 * DAY, feePct: 0 })!;
    expect(b.startT).toBe(T0);
    expect(b.days).toBe(365);
    expect(b.annualized).toBeCloseTo(1, 2);
  });

  it("is null with too little history or no budget", () => {
    expect(simulate(daily([1]), { kind: "lump" }, { budget: 100, startT: T0, feePct: 0 })).toBeNull();
    expect(simulate(daily([1, 2]), { kind: "lump" }, { budget: 0, startT: T0, feePct: 0 })).toBeNull();
    expect(simulate(daily([1, 2]), { kind: "lump" }, { budget: 100, startT: T0 + 9 * DAY, feePct: 0 })).toBeNull();
  });
});

describe("dollar-cost averaging", () => {
  // Weekly buys on days 0, 7 and 14 at 100, 50, 100.
  const prices = Array.from({ length: 15 }, (_, i) => (i === 7 ? 50 : 100));

  it("spends equal parts on the schedule and keeps the rest as cash", () => {
    const b = run(prices, { kind: "dca", every: "week", spreadMonths: null, upfrontPct: 0 }, { budget: 300 });
    expect(b.buys).toBe(3);
    expect(b.points[0].value).toBe(300); // 1 coin + $200 cash
    expect(b.points[0].invested).toBeCloseTo(1 / 3);
    expect(b.finalValue).toBeCloseTo(400); // 1 + 2 + 1 coins at 100
    expect(b.cashLeft).toBe(0);
  });

  it("matches buying all at once when only one buy date fits", () => {
    const a = run([100, 120, 150], { kind: "dca", every: "month", spreadMonths: null, upfrontPct: 0 }, { budget: 600 });
    expect(a.buys).toBe(1);
    expect(a.finalValue).toBe(run([100, 120, 150], { kind: "lump" }, { budget: 600 }).finalValue);
  });

  it("can put part of the budget in on the first day", () => {
    const b = run(prices, { kind: "dca", every: "week", spreadMonths: null, upfrontPct: 50 }, { budget: 300 });
    // $150 at the start (1.5 coins) + 3 parts of $50: 0.5 + 1 + 0.5 coins = 3.5 coins * 100
    expect(b.finalValue).toBeCloseTo(350);
    expect(b.points[0].invested).toBeCloseTo((150 + 50) / 300);
  });

  it("can spread over a shorter window and then hold", () => {
    const flat = Array.from({ length: 120 }, () => 100);
    const b = run(flat, { kind: "dca", every: "month", spreadMonths: 3, upfrontPct: 0 }, { budget: 300 });
    expect(b.buys).toBe(3);
    expect(b.cashLeft).toBe(0);
    expect(b.points[119].invested).toBe(1);
  });
});

describe("value averaging", () => {
  it("buys more after a fall and less after a rise, up to the target", () => {
    // Targets rise $100 a week (budget 300, 3 dates). Prices: 100, then 50 at day 7, then 200 at day 14.
    const prices = Array.from({ length: 15 }, (_, i) => (i < 7 ? 100 : i < 14 ? 50 : 200));
    const b = run(prices, { kind: "value", every: "week", spreadMonths: null }, { budget: 300 });
    // day 0: target 100, holds 0 -> buy $100 (1 coin). day 7: target 200, holds 1*50=50 -> buy $150 (3 coins, 4 total).
    // day 14: target 300, holds 4*200=800 -> nothing to buy.
    expect(b.buys).toBe(2);
    expect(b.sells).toBe(0);
    expect(b.cashLeft).toBeCloseTo(50);
    expect(b.finalValue).toBeCloseTo(4 * 200 + 50);
  });

  it("never spends more than the cash it has", () => {
    // Price collapses to near zero: the "needed" top-up would exceed the budget.
    const prices = [100, 100, 100, 100, 100, 100, 100, 1, 1, 1, 1, 1, 1, 1, 1];
    const b = run(prices, { kind: "value", every: "week", spreadMonths: null }, { budget: 300 });
    expect(b.cashLeft).toBeGreaterThanOrEqual(-1e-9);
    expect(b.buys).toBeGreaterThan(0);
  });
});

describe("buy the dip", () => {
  it("waits in cash and buys an equal part when the price is far enough below its recent high", () => {
    // 100 for a while, then drops 25% to 75, then 50.
    const prices = [100, 100, 100, 75, 75, 75, 75, 75, 75, 75, 75, 50, 50];
    const b = run(prices, { kind: "dip", dipPct: 20, tranches: 4 }, { budget: 400 });
    expect(b.points[0].value).toBe(400);
    expect(b.points[0].invested).toBe(0);
    // The dip shows at day 3's close, so it buys at day 4 (75); next allowed 7 days later, on day 11, at that day's price (50).
    expect(b.trades.map((t) => [(t.t - T0) / DAY, t.price])).toEqual([[4, 75], [11, 50]]);
    expect(b.buys).toBe(2);
    expect(b.cashLeft).toBeCloseTo(200);
  });

  it("buys nothing and keeps all the cash when there is no dip", () => {
    const b = run([100, 101, 102, 103, 104], { kind: "dip", dipPct: 20, tranches: 5 }, { budget: 500 });
    expect(b.buys).toBe(0);
    expect(b.finalValue).toBe(500);
    expect(b.cashLeft).toBe(500);
    expect(b.returnPct).toBe(0);
  });

  it("stops after the chosen number of parts", () => {
    const prices = [100, ...Array.from({ length: 60 }, (_, i) => 70 - i * 0.1)];
    const b = run(prices, { kind: "dip", dipPct: 10, tranches: 2 }, { budget: 200 });
    expect(b.buys).toBe(2);
    expect(b.cashLeft).toBeCloseTo(0);
  });
});

describe("trend rule", () => {
  // 10-day average for a quick test.
  const spec: StrategySpec = { kind: "trend", maDays: 10 };

  it("stays in cash until the average exists, then holds while the price is above it and sells below", () => {
    const up = Array.from({ length: 12 }, (_, i) => 100 + i); // rising: above its average from day 9
    const down = [90, 85, 80, 75]; // then falls below the average
    const b = run([...up, ...down], spec, { budget: 1000 });
    expect(b.points[0].invested).toBe(0);
    expect(b.buys).toBe(1);
    expect(b.sells).toBe(1);
    expect(b.cashLeft).toBeGreaterThan(0); // ended in cash after selling
  });

  it("takes the fee on both the buy and the sell", () => {
    const prices = [...Array.from({ length: 12 }, (_, i) => 100 + i), 90, 85, 80, 75];
    const free = run(prices, spec, { budget: 1000, fee: 0 }).finalValue;
    const costly = run(prices, spec, { budget: 1000, fee: 1 }).finalValue;
    expect(costly).toBeLessThan(free * 0.985);
  });

  it("uses history from before the start for its average", () => {
    // Start on day 12 of a long rise: the average is already known, so it buys on the first day.
    const series = daily(Array.from({ length: 30 }, (_, i) => 100 + i));
    const b = simulate(series, spec, { budget: 1000, startT: T0 + 12 * DAY, feePct: 0 })!;
    expect(b.buys).toBe(1);
    expect(b.points[0].invested).toBe(1);
  });
});

describe("bookkeeping", () => {
  it("tracks what was put in, the cost basis of what is held, cash and coins, day by day", () => {
    const b = run([100, 120, 60, 90, 130], { kind: "lump" });
    const day2 = b.points[2];
    expect(day2).toMatchObject({ price: 60, coins: 10, cash: 0, coinValue: 600, value: 600, putIn: 1000, saleCash: 0, worth: 600, costBasis: 1000 });
    expect(b.breakEvenPrice).toBe(100);
  });

  it("finds how long a fall took to recover, and the longest time below the starting amount", () => {
    const b = run([100, 120, 60, 90, 130], { kind: "lump" });
    // Peak $1,200 on day 1, trough $600 on day 2, back above $1,200 on day 4. Below $1,000 on days 2 and 3.
    expect(b.maxDrawdown.peakT).toBe(T0 + DAY);
    expect(b.maxDrawdown.troughT).toBe(T0 + 2 * DAY);
    expect(b.maxDrawdown.recoveredT).toBe(T0 + 4 * DAY);
    expect(b.longestBelowDays).toBe(2);
    const stuck = run([100, 50, 60], { kind: "lump" });
    expect(stuck.maxDrawdown.recoveredT).toBeNull();
    expect(run([100, 110, 120], { kind: "lump" }).maxDrawdown.recoveredT).toBeNull(); // no fall to recover from
  });

  it("records every trade with its fee and totals the fees", () => {
    const b = run([100, 100, 100], { kind: "lump" }, { fee: 1 });
    expect(b.trades).toHaveLength(1);
    expect(b.trades[0]).toMatchObject({ kind: "buy", price: 100, dollars: 1000 });
    expect(b.trades[0].fee).toBeCloseTo(10);
    expect(b.trades[0].coins).toBeCloseTo(9.9);
    expect(b.feesPaid).toBeCloseTo(10);
    expect(b.points[0].costBasis).toBe(1000); // fees are part of what the coins cost
  });

  it("lists each scheduled buy", () => {
    const prices = Array.from({ length: 15 }, (_, i) => (i === 7 ? 50 : 100));
    const b = run(prices, { kind: "dca", every: "week", spreadMonths: null, upfrontPct: 0 }, { budget: 300 });
    expect(b.trades.map((x) => [x.kind, x.dollars, x.price])).toEqual([["buy", 100, 100], ["buy", 100, 50], ["buy", 100, 100]]);
    expect(b.points[14]).toMatchObject({ putIn: 300, costBasis: 300 });
  });

  it("books sales: cash comes back after the fee, cost basis resets, profit is realized", () => {
    const prices = [...Array.from({ length: 12 }, (_, i) => 100 + i), 90, 85, 80, 75];
    const b = run(prices, { kind: "trend", maDays: 10 }, { budget: 1000, fee: 1 });
    expect(b.sells).toBe(1);
    const sell = b.trades.find((x) => x.kind === "sell")!;
    expect(sell.dollars).toBeCloseTo(sell.coins * sell.price * 0.99);
    const last = b.points[b.points.length - 1];
    expect(last).toMatchObject({ coins: 0, costBasis: 0 });
    expect(last.saleCash).toBeCloseTo(sell.dollars);
    // Everything is cash again, so the final value is the budget plus what the round trip made.
    expect(b.finalValue).toBeCloseTo(1000 + b.realized);
    expect(b.feesPaid).toBeCloseTo(b.trades.reduce((sum, x) => sum + x.fee, 0));
    expect(b.breakEvenPrice).toBeNull();
  });
});

describe("no peeking", () => {
  it("never trades on a price it could not have known: changing a day's price cannot change that day's decision", () => {
    const base = Array.from({ length: 60 }, (_, i) => 100 + 20 * Math.sin(i / 5));
    for (const spec of [{ kind: "trend", maDays: 5 }, { kind: "dip", dipPct: 10, tranches: 4 }] as StrategySpec[]) {
      const days = (p: number[]) => run(p, spec).trades.map((t) => (t.t - T0) / DAY);
      const before = days(base);
      expect(before.length).toBeGreaterThan(1);
      const d = before[1];
      const changed = base.map((v, i) => (i === d ? v * 3 : v)); // a wild price on the very day it trades
      expect(days(changed).filter((x) => x <= d)).toEqual(before.filter((x) => x <= d));
    }
  });
});

describe("money put in", () => {
  // Up, down, up, down: the 5-day trend rule buys and sells more than once.
  const wave = Array.from({ length: 80 }, (_, i) => 100 + 30 * Math.sin(i / 6));
  const specs: StrategySpec[] = [
    { kind: "lump" },
    { kind: "dca", every: "week", spreadMonths: null, upfrontPct: 25 },
    { kind: "value", every: "week", spreadMonths: null },
    { kind: "dip", dipPct: 10, tranches: 3 },
    { kind: "trend", maDays: 5 },
  ];

  it("does not count money again when it is sold and bought back", () => {
    const b = run(wave, { kind: "trend", maDays: 5 }, { budget: 1000 });
    expect(b.buys).toBeGreaterThan(1);
    expect(b.points[b.points.length - 1].putIn).toBeCloseTo(1000);
    expect(b.trades.filter((t) => t.kind === "buy").slice(1).every((t) => t.own < 1e-6)).toBe(true);
  });

  it("holds for every plan on every day: never more than the budget, and worth minus put in is the profit", () => {
    for (const spec of specs) {
      const b = run(wave, spec, { budget: 1000, fee: 0.5 });
      for (const p of b.points) {
        expect(p.putIn).toBeLessThanOrEqual(1000 + 1e-6);
        expect(p.worth - p.putIn).toBeCloseTo(p.value - 1000, 6);
        expect(p.cash).toBeCloseTo(1000 - p.putIn + p.saleCash, 6);
      }
      expect(b.trades.reduce((sum, t) => sum + t.own, 0)).toBeCloseTo(b.points[b.points.length - 1].putIn, 6);
    }
  });
});

describe("describeStrategy", () => {
  it("names each plan in words", () => {
    expect(describeStrategy({ kind: "lump" })).toBe("All at the start");
    expect(describeStrategy({ kind: "dca", every: "month", spreadMonths: null, upfrontPct: 0 })).toBe("DCA every month until the end");
    expect(describeStrategy({ kind: "dca", every: "week", spreadMonths: 6, upfrontPct: 25 })).toBe("DCA every week over 6 months, 25% at the start");
    expect(describeStrategy({ kind: "value", every: "quarter", spreadMonths: null })).toBe("Value averaging every 3 months");
    expect(describeStrategy({ kind: "dip", dipPct: 20, tranches: 5 })).toBe("Buy the dip: 5 parts, each 20% below the 90-day high");
    expect(describeStrategy({ kind: "trend", maDays: 200 })).toBe("Trend rule: hold above the 200-day average");
  });
});
