import { describe, expect, it } from "vitest";
import {
  changeOver,
  compactAxisLabels,
  niceTicks,
  pointsInRange,
  smoothPath,
  thinPoints,
  toTimeline,
  valueDomain,
  type TimelinePoint,
} from "./portfolio_chart";

const DAY = 86_400_000;
const NOW = Date.UTC(2026, 10, 29, 12, 0, 0);

const pt = (daysAgo: number, v: number): TimelinePoint => ({
  t: NOW - daysAgo * DAY,
  market: v,
  cost: 100,
  priced: 1,
  held: 1,
});

describe("toTimeline", () => {
  const d = (daysAgo: number, marketValue: number | null) => ({
    date: new Date(NOW - daysAgo * DAY),
    costBasis: 50,
    marketValue,
    itemsHeld: 3,
    itemsWithPrice: marketValue == null ? 0 : 3,
  });
  it("keeps every snapshot with both lines side by side", () => {
    const out = toTimeline([d(3, null), d(2, 70), d(1, 80)]);
    expect(out.map((p) => p.market)).toEqual([null, 70, 80]);
    expect(out.map((p) => p.cost)).toEqual([50, 50, 50]);
    expect(out[1]).toMatchObject({ priced: 3, held: 3 });
    expect(out[0].t).toBe(NOW - 3 * DAY);
  });
  it("is empty for no data", () => {
    expect(toTimeline([])).toEqual([]);
  });
});

describe("pointsInRange", () => {
  const all = [pt(400, 1), pt(100, 2), pt(20, 3), pt(5, 4), pt(0.5, 5)];
  it("keeps the last day, week, month", () => {
    expect(pointsInRange(all, "1D", NOW).map((p) => p.market)).toEqual([5]);
    expect(pointsInRange(all, "7D", NOW).map((p) => p.market)).toEqual([4, 5]);
    expect(pointsInRange(all, "1M", NOW).map((p) => p.market)).toEqual([3, 4, 5]);
  });
  it("keeps up to six months, and everything for MAX", () => {
    expect(pointsInRange(all, "6M", NOW).map((p) => p.market)).toEqual([2, 3, 4, 5]);
    expect(pointsInRange(all, "MAX", NOW)).toHaveLength(5);
  });
});

describe("thinPoints", () => {
  const many = Array.from({ length: 500 }, (_, i) => i);
  it("keeps the first and last and stays in order", () => {
    const out = thinPoints(many, 100);
    expect(out.length).toBeLessThanOrEqual(100);
    expect(out[0]).toBe(0);
    expect(out[out.length - 1]).toBe(499);
    expect([...out].sort((a, b) => a - b)).toEqual(out);
  });
  it("returns short lists untouched", () => {
    expect(thinPoints([1, 2, 3], 10)).toEqual([1, 2, 3]);
  });
});

describe("valueDomain", () => {
  it("runs from just below the lowest to just above the highest, not from zero", () => {
    const { lo, hi } = valueDomain([
      1_700_000_000, 1_790_000_000, 1_750_000_000,
    ]);
    expect(lo).toBeLessThan(1_700_000_000);
    expect(lo).toBeGreaterThan(1_600_000_000); // nowhere near zero
    expect(hi).toBeGreaterThan(1_790_000_000);
    expect(hi).toBeLessThan(1_850_000_000);
  });
  it("pads each side by a share of the spread", () => {
    const { lo, hi } = valueDomain([100, 200], 0.1);
    expect(lo).toBeCloseTo(90);
    expect(hi).toBeCloseTo(210);
  });
  it("gives a flat line a band instead of a zero range", () => {
    const { lo, hi } = valueDomain([500, 500, 500]);
    expect(hi).toBeGreaterThan(lo);
    expect(lo).toBeLessThan(500);
    expect(hi).toBeGreaterThan(500);
  });
  it("copes with no values and a single value", () => {
    expect(valueDomain([])).toEqual({ lo: 0, hi: 1 });
    const one = valueDomain([42]);
    expect(one.hi).toBeGreaterThan(one.lo);
  });
});

describe("niceTicks", () => {
  it("gives a handful of tidy values inside the range", () => {
    const ticks = niceTicks(1_690_000_000, 1_880_000_000, 4);
    expect(ticks.length).toBeGreaterThanOrEqual(3);
    expect(ticks.length).toBeLessThanOrEqual(6);
    for (const t of ticks) {
      expect(t).toBeGreaterThanOrEqual(1_690_000_000);
      expect(t).toBeLessThanOrEqual(1_880_000_000);
    }
    expect(ticks).toEqual([1_700_000_000, 1_750_000_000, 1_800_000_000, 1_850_000_000]);
  });
  it("is evenly spaced", () => {
    const ticks = niceTicks(12_345, 98_765, 4);
    const gaps = ticks.slice(1).map((t, i) => t - ticks[i]);
    expect(new Set(gaps).size).toBe(1);
  });
  it("uses a 1, 2 or 5 step", () => {
    for (const [lo, hi] of [[0, 10], [3, 47], [1_000, 1_900], [0.2, 0.9]] as const) {
      const ticks = niceTicks(lo, hi, 4);
      const step = ticks[1] - ticks[0];
      const lead = step / 10 ** Math.floor(Math.log10(step));
      expect([1, 2, 5]).toContain(Math.round(lead));
    }
  });
  it("falls back to the ends for a degenerate or too narrow range", () => {
    expect(niceTicks(5, 5)).toEqual([5]);
    expect(niceTicks(7, 3)).toEqual([7]);
  });
  it("never returns a negative zero (it would print as -0)", () => {
    for (const [lo, hi] of [[-1_000_000, 1_900_000_000], [-0.4, 9], [-3, 40]] as const) {
      expect(niceTicks(lo, hi, 4).some((x) => Object.is(x, -0))).toBe(false);
    }
  });
  it("handles negative values", () => {
    const ticks = niceTicks(-80, 40, 4);
    expect(ticks[0]).toBeGreaterThanOrEqual(-80);
    expect(ticks).toContain(0);
  });
});

describe("changeOver", () => {
  it("is the change from first to last, in amount and percent", () => {
    expect(changeOver([{ v: 200 }, { v: 150 }, { v: 190 }])).toEqual({
      abs: -10,
      pct: -0.05,
    });
    expect(changeOver([{ v: 100 }, { v: 125 }])).toEqual({
      abs: 25,
      pct: 0.25,
    });
  });
  it("is null with fewer than two points and has no percent from zero", () => {
    expect(changeOver([{ v: 1 }])).toBeNull();
    expect(changeOver([])).toBeNull();
    expect(changeOver([{ v: 0 }, { v: 5 }])).toEqual({ abs: 5, pct: null });
  });
});

describe("smoothPath", () => {
  it("is empty, a point, or a straight line for 0, 1 and 2 points", () => {
    expect(smoothPath([])).toBe("");
    expect(smoothPath([{ x: 1, y: 2 }])).toBe("M 1.00 2.00");
    expect(
      smoothPath([
        { x: 0, y: 0 },
        { x: 10, y: 5 },
      ]),
    ).toBe("M 0.00 0.00 L 10.00 5.00");
  });
  it("is one curve segment per gap and passes through every point", () => {
    const pts = [
      { x: 0, y: 10 },
      { x: 10, y: 4 },
      { x: 20, y: 8 },
      { x: 30, y: 2 },
    ];
    const d = smoothPath(pts);
    expect(d.startsWith("M 0.00 10.00")).toBe(true);
    expect(d.match(/C/g)).toHaveLength(3);
    for (const p of pts)
      expect(d).toContain(`${p.x.toFixed(2)} ${p.y.toFixed(2)}`);
  });
  it("never overshoots: a step stays between its two levels", () => {
    // y is screen-down, but the property is the same: no control point beyond the data.
    const pts = [
      { x: 0, y: 100 },
      { x: 10, y: 100 },
      { x: 20, y: 20 },
      { x: 30, y: 20 },
    ];
    const d = smoothPath(pts);
    const ys = [...d.matchAll(/(-?\d+\.\d+) (-?\d+\.\d+)/g)].map((m) =>
      Number(m[2]),
    );
    expect(Math.min(...ys)).toBeGreaterThanOrEqual(20);
    expect(Math.max(...ys)).toBeLessThanOrEqual(100);
  });
});

describe("compactAxisLabels", () => {
  it("adds decimals until the labels are all different", () => {
    expect(compactAxisLabels([1_700_000_000, 1_750_000_000, 1_800_000_000, 1_850_000_000], "VND")).toEqual([
      "₫1.70B",
      "₫1.75B",
      "₫1.80B",
      "₫1.85B",
    ]);
  });
  it("uses no decimals when the values are already distinct", () => {
    expect(compactAxisLabels([1_000_000_000, 2_000_000_000, 3_000_000_000], "VND")).toEqual(["₫1B", "₫2B", "₫3B"]);
  });
  it("picks millions and thousands for smaller values", () => {
    expect(compactAxisLabels([100_000_000, 150_000_000], "VND")).toEqual(["₫100M", "₫150M"]);
    expect(compactAxisLabels([5_000, 7_500], "VND")).toEqual(["₫5.0K", "₫7.5K"]);
  });
  it("converts minor units (cents) for two-decimal currencies", () => {
    expect(compactAxisLabels([100_000_00, 200_000_00], "USD")).toEqual(["$100K", "$200K"]);
  });
  it("writes zero plainly", () => {
    expect(compactAxisLabels([0, 1_000_000_000, 2_000_000_000], "VND")).toEqual(["₫0", "₫1B", "₫2B"]);
  });
  it("handles negatives and an empty list", () => {
    expect(compactAxisLabels([-2_000_000, 1_000_000], "VND")).toEqual(["−₫2M", "₫1M"]);
    expect(compactAxisLabels([], "VND")).toEqual([]);
  });
});
