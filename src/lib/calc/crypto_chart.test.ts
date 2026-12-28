import { describe, expect, it } from "vitest";
import { buildChart, buildPairChart, changeSince, downsample, isRangeDays, nearestIndex, sparklinePath } from "./crypto_chart";

const pts = (...prices: number[]) => prices.map((price, i) => ({ t: i * 1000, price }));

describe("buildChart", () => {
  it("needs at least two usable points", () => {
    expect(buildChart(pts(1), { width: 100, height: 50 })).toBeNull();
    expect(buildChart([{ t: 0, price: 0 }, { t: 1, price: NaN }], { width: 100, height: 50 })).toBeNull();
  });

  it("finds low, high and the change over the range", () => {
    const c = buildChart(pts(100, 80, 120, 110), { width: 100, height: 50 })!;
    expect(c.low.price).toBe(80);
    expect(c.high.price).toBe(120);
    expect(c.changePct).toBeCloseTo(0.1);
  });

  it("puts a higher price higher on the chart (smaller y)", () => {
    const c = buildChart(pts(100, 200), { width: 100, height: 50, padY: 5 })!;
    expect(c.yOf(200)).toBe(5);
    expect(c.yOf(100)).toBe(45);
  });

  it("works for sub-cent prices", () => {
    const c = buildChart(pts(0.00001, 0.00002), { width: 100, height: 50 })!;
    expect(c.changePct).toBeCloseTo(1);
    expect(c.path.startsWith("M")).toBe(true);
  });

  it("sorts points by time", () => {
    const c = buildChart([{ t: 2000, price: 3 }, { t: 0, price: 1 }, { t: 1000, price: 2 }], { width: 100, height: 50 })!;
    expect(c.first.price).toBe(1);
    expect(c.last.price).toBe(3);
  });

  it("draws a level near the prices and widens the scale to fit it", () => {
    const c = buildChart(pts(100, 110), {
      width: 100,
      height: 50,
      padY: 5,
      levels: [{ price: 90, label: "Avg cost", kind: "cost" }],
    })!;
    expect(c.levels).toHaveLength(1);
    expect(c.levels[0].y).toBe(45);
    expect(c.yOf(110)).toBe(5);
  });

  it("leaves off a level far from the prices", () => {
    const c = buildChart(pts(100, 110), {
      width: 100,
      height: 50,
      levels: [{ price: 1000, label: "Target", kind: "above" }],
    })!;
    expect(c.levels).toEqual([]);
    expect(c.offChart).toHaveLength(1);
  });

  it("centres a flat line", () => {
    const c = buildChart(pts(5, 5, 5), { width: 100, height: 50 })!;
    expect(c.yOf(5)).toBe(25);
  });
});

describe("helpers", () => {
  it("finds the nearest point to a hover position", () => {
    expect(nearestIndex([0, 50, 100], 60)).toBe(1);
    expect(nearestIndex([0, 50, 100], 90)).toBe(2);
  });

  it("measures the latest price against an earlier point", () => {
    const now = { t: 9, price: 100 };
    expect(changeSince({ t: 1, price: 80 }, now)).toBeCloseTo(0.25);
    expect(changeSince({ t: 2, price: 200 }, now)).toBeCloseTo(-0.5);
    expect(changeSince(now, now)).toBe(0);
  });

  it("builds a sparkline path, or none for too little data", () => {
    expect(sparklinePath([1, 2, 3], 30, 10)).toMatch(/^M2 8 L/);
    expect(sparklinePath([1], 30, 10)).toBeNull();
  });

  it("downsamples but keeps the ends", () => {
    const a = Array.from({ length: 1000 }, (_, i) => i);
    const d = downsample(a, 10);
    expect(d).toHaveLength(10);
    expect(d[0]).toBe(0);
    expect(d[9]).toBe(999);
    expect(downsample([1, 2, 3], 10)).toEqual([1, 2, 3]);
  });

  it("knows the allowed ranges", () => {
    expect(isRangeDays(30)).toBe(true);
    expect(isRangeDays(31)).toBe(false);
  });
});

describe("buildPairChart", () => {
  const rows = [
    { t: 0, value: 100, cost: 100 },
    { t: 1000, value: 150, cost: 100 },
    { t: 2000, value: 120, cost: 200 },
  ];

  it("needs two points", () => {
    expect(buildPairChart(rows.slice(0, 1), { width: 100, height: 50 })).toBeNull();
  });

  it("draws both lines on one scale that includes zero", () => {
    const c = buildPairChart(rows, { width: 100, height: 50, padY: 5 })!;
    expect(c.top).toBe(200);
    expect(c.bottom).toBe(0);
    expect(c.yOf(200)).toBe(5);
    expect(c.yOf(0)).toBe(45);
  });

  it("steps the cost line: it only changes at a trade", () => {
    const c = buildPairChart(rows, { width: 100, height: 50, padY: 5 })!;
    // Between the 2nd and 3rd point the cost stays at 100 until the third x, then jumps to 200.
    expect(c.costPath).toBe(`M4 ${c.yOf(100)} L50 ${c.yOf(100)} L50 ${c.yOf(100)} L96 ${c.yOf(100)} L96 ${c.yOf(200)}`);
  });

  it("makes room below zero when a value can be negative", () => {
    const c = buildPairChart([{ t: 0, value: 10, cost: -50 }, { t: 1, value: 20, cost: -50 }], { width: 100, height: 50 })!;
    expect(c.bottom).toBe(-50);
  });
});
