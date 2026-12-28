import { describe, expect, it } from "vitest";
import {
  MIN_SOLD,
  usualWait,
  waitDays,
  weightedQuantile,
  type HeldAge,
  type SoldWait,
} from "./sell_time";

const sold = (over: Partial<SoldWait> = {}): SoldWait => ({
  kind: "etb",
  qty: 1,
  days: 30,
  ...over,
});
const held = (over: Partial<HeldAge> = {}): HeldAge => ({
  kind: "etb",
  qty: 1,
  cost: 100,
  days: 10,
  ...over,
});
const many = (n: number, over: Partial<SoldWait> = {}) =>
  Array.from({ length: n }, () => sold(over));

describe("weightedQuantile", () => {
  const pts = (values: number[], weight = 1) =>
    values.map((value) => ({ value, weight }));

  it("takes the first value whose running weight reaches the share", () => {
    expect(weightedQuantile(pts([10, 20, 30, 40]), 0.5)).toBe(20);
    expect(weightedQuantile(pts([10, 20, 30, 40]), 0.75)).toBe(30);
    expect(weightedQuantile(pts([10, 20, 30, 40]), 1)).toBe(40);
    expect(weightedQuantile(pts([10, 20, 30, 40]), 0.01)).toBe(10);
  });

  it("does not care what order the values arrive in", () => {
    expect(weightedQuantile(pts([40, 10, 30, 20]), 0.5)).toBe(20);
  });

  it("gives a heavy value its weight", () => {
    // 9 units at 5 days and 1 at 100: three quarters were sold within 5 days.
    expect(
      weightedQuantile(
        [
          { value: 100, weight: 1 },
          { value: 5, weight: 9 },
        ],
        0.75,
      ),
    ).toBe(5);
  });

  it("is NaN with no weight, and ignores zero weights", () => {
    expect(weightedQuantile([], 0.5)).toBeNaN();
    expect(weightedQuantile([{ value: 3, weight: 0 }], 0.5)).toBeNaN();
    expect(
      weightedQuantile(
        [
          { value: 3, weight: 0 },
          { value: 9, weight: 1 },
        ],
        0.5,
      ),
    ).toBe(9);
  });
});

describe("waitDays", () => {
  it("counts whole days from purchase to sale", () => {
    expect(
      waitDays(
        new Date("2026-01-01T00:00:00Z"),
        new Date("2026-01-11T12:00:00Z"),
      ),
    ).toBe(10);
  });
  it("never goes negative", () => {
    expect(
      waitDays(
        new Date("2026-02-01T00:00:00Z"),
        new Date("2026-01-01T00:00:00Z"),
      ),
    ).toBe(0);
  });
});

describe("usualWait", () => {
  it("is empty with nothing held or sold", () => {
    expect(usualWait([], [])).toMatchObject({
      rows: [],
      comparedUnits: 0,
      longerUnits: 0,
      uncomparedUnits: 0,
    });
  });

  it("measures a kind's wait from its units sold", () => {
    // 10 units sold: 4 after 10 days, 4 after 40, 2 after 100.
    const s = [
      ...many(4, { days: 10 }),
      ...many(4, { days: 40 }),
      ...many(2, { days: 100 }),
    ];
    const r = usualWait(s, [held()]).rows[0];
    expect(r.soldUnits).toBe(10);
    expect(r.medianDays).toBe(40);
    expect(r.threeInFourDays).toBe(40);
  });

  it("counts held units older than the three-in-four wait, and what they cost", () => {
    const s = [...many(8, { days: 20 }), ...many(2, { days: 90 })]; // 3-in-4: 20 days
    const h = [
      held({ days: 5, qty: 3, cost: 300 }),
      held({ days: 20, qty: 2, cost: 200 }), // exactly the wait: not longer
      held({ days: 21, qty: 4, cost: 500 }),
      held({ days: 200, qty: 1, cost: 150 }),
    ];
    const r = usualWait(s, h).rows[0];
    expect(r.heldUnits).toBe(10);
    expect(r.heldCost).toBe(1150);
    expect(r.longerUnits).toBe(5);
    expect(r.longerCost).toBe(650);
  });

  it("leaves out a kind with too few sales, and counts what it holds apart", () => {
    const s = [...many(MIN_SOLD - 1, { kind: "box" })];
    const out = usualWait(s, [
      held({ kind: "box", qty: 2, cost: 700 }),
      held({ kind: "case", qty: 1, cost: 900 }),
    ]);
    expect(out.rows).toEqual([]);
    expect(out.uncomparedUnits).toBe(3);
    expect(out.uncomparedCost).toBe(1600);
  });

  it("counts a bulk trade as one sale, so it does not decide the wait or reach the minimum alone", () => {
    const bulk = [sold({ qty: 100, days: 0 })];
    expect(usualWait(bulk, [held()]).rows).toEqual([]);
    // Five small sales after 100 days against one bulk trade of 100 units after 0 days:
    // the typical wait is 100 days, not 0.
    const mixed = [...bulk, ...many(5, { days: 100 })];
    const r = usualWait(mixed, [held()]).rows[0];
    expect(r.medianDays).toBe(100);
    expect(r.soldUnits).toBe(105);
    expect(r.sales).toBe(6);
  });

  it("compares a kind once it reaches the minimum", () => {
    const out = usualWait(many(MIN_SOLD, { kind: "box" }), [
      held({ kind: "box" }),
    ]);
    expect(out.rows.map((r) => r.kind)).toEqual(["box"]);
  });

  it("keeps each kind's sales to itself", () => {
    const s = [
      ...many(6, { kind: "etb", days: 10 }),
      ...many(6, { kind: "box", days: 100 }),
    ];
    const h = [
      held({ kind: "etb", days: 50, cost: 100 }),
      held({ kind: "box", days: 50, cost: 100 }),
    ];
    const out = usualWait(s, h);
    const byKind = Object.fromEntries(
      out.rows.map((r) => [r.kind, r.longerUnits]),
    );
    // 50 days is long for an ETB (sold in 10) and short for a booster box (sold in 100).
    expect(byKind).toEqual({ etb: 1, box: 0 });
  });

  it("ignores a kind sold but no longer held", () => {
    const out = usualWait(many(8, { kind: "tin" }), [held({ kind: "etb" })]);
    expect(out.rows.some((r) => r.kind === "tin")).toBe(false);
  });

  it("sorts the kinds with the most money held longer than usual first, and totals them", () => {
    const s = [
      ...many(6, { kind: "etb", days: 10 }),
      ...many(6, { kind: "box", days: 10 }),
    ];
    const h = [
      held({ kind: "etb", days: 100, cost: 300 }),
      held({ kind: "box", days: 100, cost: 900 }),
      held({ kind: "box", days: 1, cost: 50 }),
    ];
    const out = usualWait(s, h);
    expect(out.rows.map((r) => r.kind)).toEqual(["box", "etb"]);
    expect(out.longerCost).toBe(1200);
    expect(out.longerUnits).toBe(2);
    expect(out.comparedUnits).toBe(3);
    expect(out.comparedCost).toBe(1250);
  });

  it("treats a negative cost as nothing and ignores empty lots", () => {
    const out = usualWait(many(6), [
      held({ cost: -50, days: 500 }),
      held({ qty: 0, cost: 999, days: 500 }),
    ]);
    expect(out.rows[0].heldUnits).toBe(1);
    expect(out.rows[0].longerUnits).toBe(1);
    expect(out.rows[0].heldCost).toBe(0);
  });

  it("does not change what it is given", () => {
    const s = many(6);
    const h = [held()];
    const before = JSON.stringify([s, h]);
    usualWait(s, h);
    expect(JSON.stringify([s, h])).toBe(before);
  });
});
