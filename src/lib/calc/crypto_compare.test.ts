import { describe, expect, it } from "vitest";
import { alignRebased, correlationMatrix, correlationWords, leaders, parseCompareIds, type CompareSeries } from "./crypto_compare";

const DAY = 86_400_000;
const T0 = Date.parse("2026-01-01T00:00:00Z");
const s = (id: string, prices: number[], startDay = 0): CompareSeries => ({
  id,
  points: prices.map((price, i) => ({ t: T0 + (startDay + i) * DAY, price })),
});

describe("alignRebased", () => {
  it("rebases every coin to 0% on the first common day", () => {
    const r = alignRebased([s("a", [100, 110, 121]), s("b", [50, 50, 75])], 365)!;
    expect(r.t).toHaveLength(3);
    expect(r.lines[0].values[0]).toBe(0);
    expect(r.lines[0].values[2]).toBeCloseTo(21);
    expect(r.lines[1].values[2]).toBeCloseTo(50);
  });

  it("starts at the later coin's first day so nobody is compared from a different start", () => {
    const r = alignRebased([s("old", [10, 11, 12, 13]), s("new", [5, 6, 7], 1)], 365)!;
    expect(r.t[0]).toBe(T0 + DAY);
    expect(r.t).toHaveLength(3);
    expect(r.lines[0].values[0]).toBe(0);
    expect(r.lines[0].values[2]).toBeCloseTo((13 / 11 - 1) * 100);
  });

  it("keeps only the last `days` days", () => {
    const r = alignRebased([s("a", [1, 2, 3, 4, 5, 6]), s("b", [6, 5, 4, 3, 2, 1])], 2)!;
    expect(r.t).toHaveLength(3);
    expect(r.lines[0].values[0]).toBe(0);
  });

  it("skips days a coin has no price for", () => {
    const a = { id: "a", points: [{ t: T0, price: 1 }, { t: T0 + DAY, price: 2 }, { t: T0 + 2 * DAY, price: 3 }] };
    const b = { id: "b", points: [{ t: T0, price: 1 }, { t: T0 + 2 * DAY, price: 4 }] };
    const r = alignRebased([a, b], 365)!;
    expect(r.t).toEqual([T0, T0 + 2 * DAY]);
  });

  it("merges two readings on one day and is null with too little overlap", () => {
    const a = { id: "a", points: [{ t: T0, price: 1 }, { t: T0 + 3600_000, price: 2 }, { t: T0 + DAY, price: 4 }] };
    const r = alignRebased([a, s("b", [1, 1])], 365)!;
    // Day 0 has two readings (1, then 2): the later one is kept, so 2 to 4 is +100%.
    expect(r.lines[0].values).toEqual([0, 100]);
    expect(alignRebased([s("a", [1]), s("b", [1])], 365)).toBeNull();
    expect(alignRebased([], 30)).toBeNull();
    expect(alignRebased([s("a", [1, 2]), s("b", [1, 2], 10)], 365)).toBeNull();
  });
});

describe("leaders", () => {
  it("marks the highest or the lowest", () => {
    expect([...leaders([1, 5, 3], "high")]).toEqual([1]);
    expect([...leaders([4, 2, 9], "low")]).toEqual([1]);
  });
  it("marks ties, ignores missing values, and marks nothing when all are equal or only one exists", () => {
    expect([...leaders([5, 5, 1], "high")]).toEqual([0, 1]);
    expect([...leaders([null, 2, 7], "high")]).toEqual([2]);
    expect(leaders([3, 3, 3], "high").size).toBe(0);
    expect(leaders([null, 2, null], "high").size).toBe(0);
  });
});

describe("correlationMatrix", () => {
  const wave = (k: number): CompareSeries => ({ id: `w${k}`, points: Array.from({ length: 60 }, (_, i) => ({ t: T0 + i * DAY, price: 100 * (1 + 0.05 * Math.sin(i * k) + i * 0.001) })) });
  it("has 1 on the diagonal and is symmetric", () => {
    const m = correlationMatrix([wave(0.7), wave(0.7), wave(1.9)]);
    expect(m[0][0]).toBe(1);
    expect(m[0][1]).toBeCloseTo(1);
    expect(m[0][2]).toBeCloseTo(m[2][0] as number);
    expect(Math.abs(m[0][2] as number)).toBeLessThan(0.9);
  });
  it("is null where there is too little overlap", () => {
    expect(correlationMatrix([s("a", [1, 2, 3]), s("b", [3, 2, 1])])[0][1]).toBeNull();
  });
});

describe("correlationWords", () => {
  it("describes strength and direction", () => {
    expect(correlationWords(0.85)).toBe("move closely together");
    expect(correlationWords(0.5)).toBe("partly together");
    expect(correlationWords(0.3)).toBe("loosely together");
    expect(correlationWords(0.05)).toBe("mostly independent");
    expect(correlationWords(-0.6)).toBe("mostly opposite");
    expect(correlationWords(null)).toBe("not enough data");
  });
});

describe("parseCompareIds", () => {
  const ok = (id: string) => /^[a-z0-9-]+$/.test(id);
  it("keeps valid unique ids in order, capped at five", () => {
    expect(parseCompareIds("bitcoin, ethereum,bitcoin,BAD ID,solana", ok)).toEqual(["bitcoin", "ethereum", "solana"]);
    expect(parseCompareIds("a,b,c,d,e,f,g", ok)).toEqual(["a", "b", "c", "d", "e"]);
    expect(parseCompareIds(undefined, ok)).toEqual([]);
  });
});
