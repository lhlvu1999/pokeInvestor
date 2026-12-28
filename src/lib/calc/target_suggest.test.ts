import { describe, expect, it } from "vitest";
import { dollarString, roundTarget, suggestTargets } from "./target_suggest";
import type { SparkPoint } from "./sparkline";

/** `n` consecutive days ending 2026-11-29, prices from `cents(i)`, oldest first. */
function history(n: number, cents: (i: number) => number): SparkPoint[] {
  const end = Date.UTC(2026, 10, 29);
  return Array.from({ length: n }, (_, i) => ({
    day: new Date(end - (n - 1 - i) * 86_400_000).toISOString().slice(0, 10),
    cents: cents(i),
  }));
}

describe("roundTarget", () => {
  it("rounds to a tidy figure for the size of the price", () => {
    expect(roundTarget(15_287, 16_986)).toBe(15_300); // whole dollars at $100+
    expect(roundTarget(5_130, 5_700)).toBe(5_150); // 50 cents at $20+
    expect(roundTarget(913, 1_014)).toBe(915); // 5 cents below $20
  });
  it("never rounds a target down to nothing", () => {
    expect(roundTarget(1, 10)).toBe(5);
  });
});

describe("suggestTargets without history", () => {
  it("offers a step under today's price", () => {
    const s = suggestTargets({ marketCents: 20_000 });
    expect(s.map((x) => [x.key, x.cents])).toEqual([
      ["under10", 18_000],
      ["under20", 16_000],
    ]);
    expect(s[0].label).toBe("10% under now");
  });

  it("offers nothing without a price to go under", () => {
    expect(suggestTargets({ marketCents: null })).toEqual([]);
    expect(suggestTargets({ marketCents: 0 })).toEqual([]);
    expect(suggestTargets({ marketCents: Number.NaN })).toEqual([]);
  });

  it("does not trust a handful of readings", () => {
    const s = suggestTargets({
      marketCents: 20_000,
      history: history(5, () => 15_000),
    });
    expect(s.map((x) => x.key)).toEqual(["under10", "under20"]);
  });
});

describe("suggestTargets with history", () => {
  // 30 days drifting from $240 down to $200 (the price now): the low is today's price.
  it("adds the lowest and typical price of the range", () => {
    const h = history(40, (i) => 20_000 + (39 - i) * 100); // 239.00 down to 200.00
    // Today the price is 20,500: above the 20,000 low, below the median ~21,950.
    const s = suggestTargets({ marketCents: 20_500, history: h });
    const keys = s.map((x) => x.key);
    expect(keys).toContain("low");
    const low = s.find((x) => x.key === "low")!;
    expect(low.cents).toBe(20_000);
    expect(low.label).toBe("39-day low");
  });

  it("offers the typical price only when today's price is above it", () => {
    // A dip to $120, mostly $160, then a spike that leaves today's price at $200.
    const h = history(30, (i) => (i < 10 ? 12_000 : i < 28 ? 16_000 : 19_000));
    const s = suggestTargets({ marketCents: 20_000, history: h });
    expect(s.find((x) => x.key === "typical")?.cents).toBe(16_000);
    // The 20%-under figure is also $160: the observed typical price is the one kept.
    expect(s.map((x) => [x.key, x.cents])).toEqual([
      ["under10", 18_000],
      ["typical", 16_000],
      ["low", 12_000],
    ]);

    // Today's price below the typical one: nothing to offer at that level.
    const cheap = suggestTargets({ marketCents: 14_000, history: h });
    expect(cheap.find((x) => x.key === "typical")).toBeUndefined();
  });

  it("drops the low when the price is sitting at it", () => {
    const h = history(30, (i) => 20_000 + i * 50); // rising to 21,450 now
    const s = suggestTargets({
      marketCents: 20_000,
      history: h.slice(0, 1).concat(h),
    });
    expect(s.find((x) => x.key === "low")).toBeUndefined();
  });

  it("keeps one of two suggestions that are nearly the same figure", () => {
    // Low of $180 is the same as the 10%-under figure for a $200 price.
    const h = history(30, (i) => 18_000 + (i % 3) * 3_000);
    const s = suggestTargets({ marketCents: 20_000, history: h });
    const near180 = s.filter(
      (x) => Math.abs(x.cents - 18_000) / 18_000 <= 0.02,
    );
    expect(near180).toHaveLength(1);
    // The observed low wins over the computed step.
    expect(near180[0].key).toBe("low");
  });

  it("is ordered from closest to today's price down", () => {
    const h = history(60, (i) => 12_000 + (i % 10) * 800);
    const s = suggestTargets({ marketCents: 20_000, history: h });
    const cents = s.map((x) => x.cents);
    expect(cents).toEqual([...cents].sort((a, b) => b - a));
    expect(cents.every((c) => c < 20_000)).toBe(true);
  });

  it("ignores unusable readings", () => {
    const h: SparkPoint[] = [
      ...history(10, () => 15_000),
      { day: "bad-day", cents: 1 },
      { day: "2026-11-29", cents: 0 },
    ];
    const s = suggestTargets({ marketCents: 20_000, history: h });
    expect(s.find((x) => x.key === "low")?.cents).toBe(15_000);
  });
});

describe("dollarString", () => {
  it("writes a price the way the target box wants it", () => {
    expect(dollarString(18_000)).toBe("180");
    expect(dollarString(6_379)).toBe("63.79");
    expect(dollarString(5_050)).toBe("50.50");
  });
});
