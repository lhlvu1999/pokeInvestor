import { describe, expect, it } from "vitest";
import { buildSpark, type SparkPoint } from "./sparkline";

const pts = (...v: [string, number][]): SparkPoint[] =>
  v.map(([day, cents]) => ({ day, cents }));
const opts = { width: 100, height: 40, pad: 0 };

describe("buildSpark", () => {
  it("draws the line low to high, corner to corner", () => {
    const s = buildSpark(pts(["2026-01-01", 100], ["2026-01-02", 200]), opts)!;
    // The first day is the left edge and the lowest price the bottom; the last day the right edge and the top.
    expect(s.path).toBe("M0 40 L100 0");
    expect(s.last).toEqual({ x: 100, y: 0 });
    expect(s.low).toEqual({ cents: 100, day: "2026-01-01" });
    expect(s.high).toEqual({ cents: 200, day: "2026-01-02" });
    expect([s.from, s.to]).toEqual(["2026-01-01", "2026-01-02"]);
  });

  it("spreads days by the calendar, so a gap shows as a gap", () => {
    const s = buildSpark(
      pts(["2026-01-01", 100], ["2026-01-02", 100], ["2026-01-11", 100]),
      opts,
    )!;
    // Day 0, day 1 (10% along) and day 10 (the end), not thirds.
    expect(s.path).toBe("M0 20 L10 20 L100 20");
  });

  it("puts a flat line in the middle", () => {
    const s = buildSpark(pts(["2026-01-01", 500], ["2026-01-05", 500]), opts)!;
    expect(s.path).toBe("M0 20 L100 20");
    expect(s.low.cents).toBe(500);
    expect(s.high.cents).toBe(500);
  });

  it("sorts what it is given and ignores readings that are not prices", () => {
    const s = buildSpark(
      pts(["2026-01-03", 300], ["2026-01-01", 100], ["2026-01-02", 0], ["2026-01-04", Number.NaN]),
      opts,
    )!;
    expect(s.path).toBe("M0 40 L100 0");
    expect([s.from, s.to]).toEqual(["2026-01-01", "2026-01-03"]);
  });

  it("needs at least two readings to draw", () => {
    expect(buildSpark([], opts)).toBeNull();
    expect(buildSpark(pts(["2026-01-01", 100]), opts)).toBeNull();
    expect(buildSpark(pts(["2026-01-01", 0], ["2026-01-02", 0]), opts)).toBeNull();
  });

  it("draws a target that is among the prices, inside the scale", () => {
    const s = buildSpark(pts(["2026-01-01", 100], ["2026-01-02", 200]), { ...opts, target: 150 })!;
    expect(s.targetY).toBe(20);
  });

  it("makes room for a target just outside the prices", () => {
    const s = buildSpark(pts(["2026-01-01", 100], ["2026-01-02", 200]), { ...opts, target: 80 })!;
    // The scale now runs 80..200, so the target is the bottom and the old low is above it.
    expect(s.targetY).toBe(40);
    expect(s.path.startsWith("M0 ")).toBe(true);
    expect(Number(s.path.split(" ")[1])).toBeLessThan(40);
  });

  it("leaves a target far from the prices off, rather than flattening the line", () => {
    const base = pts(["2026-01-01", 100], ["2026-01-02", 200]);
    expect(buildSpark(base, { ...opts, target: 10 })!.targetY).toBeNull();
    expect(buildSpark(base, { ...opts, target: 1000 })!.targetY).toBeNull();
    expect(buildSpark(base, { ...opts, target: null })!.targetY).toBeNull();
    expect(buildSpark(base, { ...opts, target: 0 })!.targetY).toBeNull();
    // ... and the line is the same as with no target.
    expect(buildSpark(base, { ...opts, target: 10 })!.path).toBe(buildSpark(base, opts)!.path);
  });

  it("keeps a margin when asked", () => {
    const s = buildSpark(pts(["2026-01-01", 100], ["2026-01-02", 200]), { width: 100, height: 40, pad: 4 })!;
    expect(s.path).toBe("M4 36 L96 4");
  });
});
