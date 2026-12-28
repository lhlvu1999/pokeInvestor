import { describe, expect, it } from "vitest";
import {
  RANGE_STALE_DAYS,
  NEAR_TOP,
  byPositionThenValue,
  heldPositions,
  nearTop,
  positionOf,
  positionsByItem,
  type HeldInput,
  type RangeNow,
} from "./range_now";

const now = new Date("2026-12-01T12:00:00Z");

const range = (over: Partial<RangeNow> = {}): RangeNow => ({
  productId: 1,
  atNow: 150,
  low: 100,
  high: 200,
  readings: 90,
  lastDay: "2026-12-01",
  ...over,
});

const held = (over: Partial<HeldInput> = {}): HeldInput => ({
  itemId: "a",
  name: "Item A",
  imageUrl: null,
  productId: 1,
  quantity: 2,
  hasPrice: true,
  marketValue: 1_000,
  unrealized: 100,
  ...over,
});

const ranges = (...rs: RangeNow[]) => new Map(rs.map((r) => [r.productId, r]));

describe("heldPositions", () => {
  it("places each item between the low (0) and the high (1) of its range", () => {
    const { rows } = heldPositions(
      [
        held({ itemId: "a", productId: 1 }),
        held({ itemId: "b", productId: 2 }),
      ],
      ranges(
        range({ productId: 1, atNow: 150 }),
        range({ productId: 2, atNow: 190 }),
      ),
      now,
    );
    expect(rows.map((r) => [r.itemId, r.position])).toEqual([
      ["b", 0.9],
      ["a", 0.5],
    ]);
  });

  it("puts the larger value first among equal positions", () => {
    const { rows } = heldPositions(
      [
        held({ itemId: "small", productId: 1, marketValue: 100 }),
        held({ itemId: "big", productId: 2, marketValue: 900 }),
      ],
      ranges(range({ productId: 1 }), range({ productId: 2 })),
      now,
    );
    expect(rows.map((r) => r.itemId)).toEqual(["big", "small"]);
  });

  it("leaves out what is not held, not linked, has no range, or whose range is thin or flat", () => {
    const { rows, held: n } = heldPositions(
      [
        held({ itemId: "ok", productId: 1 }),
        held({ itemId: "none held", productId: 1, quantity: 0 }),
        held({ itemId: "unlinked", productId: null }),
        held({ itemId: "no range", productId: 9 }),
        held({ itemId: "thin", productId: 2 }),
        held({ itemId: "flat", productId: 3 }),
      ],
      ranges(
        range({ productId: 1 }),
        range({ productId: 2, readings: 5 }),
        range({ productId: 3, low: 100, high: 100 }),
      ),
      now,
    );
    expect(rows.map((r) => r.itemId)).toEqual(["ok"]);
    // Items with nothing held are not counted as held.
    expect(n).toBe(5);
  });

  it("leaves out an item the app has no price for, rather than listing it at nothing", () => {
    const { rows, held: n } = heldPositions(
      [
        held({ itemId: "priced", productId: 1 }),
        held({
          itemId: "unpriced",
          productId: 2,
          hasPrice: false,
          marketValue: 0,
        }),
      ],
      ranges(range({ productId: 1 }), range({ productId: 2 })),
      now,
    );
    expect(rows.map((r) => r.itemId)).toEqual(["priced"]);
    // It is still something you hold.
    expect(n).toBe(2);
  });

  it("leaves out a range whose latest price is more than a week old", () => {
    const week = RANGE_STALE_DAYS;
    const day = (n: number) =>
      new Date(now.getTime() - n * 86_400_000).toISOString().slice(0, 10);
    const at = (daysAgo: number) =>
      heldPositions([held()], ranges(range({ lastDay: day(daysAgo) })), now)
        .rows.length;
    expect(at(1)).toBe(1);
    expect(at(week)).toBe(1);
    expect(at(week + 2)).toBe(0);
  });

  it("works out the share of value in the top third of the range", () => {
    const r = heldPositions(
      [
        held({ itemId: "hi", productId: 1, marketValue: 3_000 }),
        held({ itemId: "mid", productId: 2, marketValue: 1_000 }),
        held({ itemId: "lo", productId: 3, marketValue: 6_000 }),
      ],
      ranges(
        range({ productId: 1, atNow: 190 }),
        range({ productId: 2, atNow: 150 }),
        range({ productId: 3, atNow: 110 }),
      ),
      now,
    );
    expect(r.topCount).toBe(1);
    expect(r.topShareOfValue).toBeCloseTo(0.3, 10);
  });

  it("has no share when nothing could be placed", () => {
    const r = heldPositions([held()], ranges(), now);
    expect(r.rows).toEqual([]);
    expect(r.topShareOfValue).toBeNull();
    expect(r.topCount).toBe(0);
    expect(r.held).toBe(1);
  });

  it("does not count a negative value towards the share", () => {
    const r = heldPositions(
      [
        held({ itemId: "a", productId: 1, marketValue: 1_000 }),
        held({ itemId: "b", productId: 2, marketValue: -500 }),
      ],
      ranges(
        range({ productId: 1, atNow: 190 }),
        range({ productId: 2, atNow: 110 }),
      ),
      now,
    );
    expect(r.topShareOfValue).toBe(1);
  });
});

describe("nearTop", () => {
  const place = (positions: Array<[string, number, number]>) =>
    heldPositions(
      positions.map(([itemId, , marketValue], i) =>
        held({ itemId, productId: i + 1, marketValue }),
      ),
      ranges(
        ...positions.map(([, atNow], i) =>
          range({ productId: i + 1, atNow: 100 + atNow }),
        ),
      ),
      now,
    ).rows;

  it("keeps the items at or above the line, the largest value first", () => {
    const rows = place([
      ["small top", 95, 100],
      ["big top", 91, 900],
      ["on the line", 90, 500],
      ["mid", 50, 9_000],
      ["low", 5, 9_000],
    ]);
    expect(nearTop(rows).map((r) => r.itemId)).toEqual([
      "big top",
      "on the line",
      "small top",
    ]);
  });

  it("is empty when nothing is near the top", () => {
    expect(nearTop(place([["mid", 50, 100]]))).toEqual([]);
    expect(nearTop([])).toEqual([]);
  });

  it("takes another line when asked", () => {
    const rows = place([
      ["a", 95, 1],
      ["b", 60, 2],
    ]);
    expect(nearTop(rows, 0.5).map((r) => r.itemId)).toEqual(["b", "a"]);
    expect(NEAR_TOP).toBe(0.9);
  });
});

describe("byPositionThenValue", () => {
  const r = (id: string, position: number | null, value: number) => ({
    id,
    position,
    value,
  });

  it("puts the highest in its range first and the larger value first among equals", () => {
    const sorted = byPositionThenValue([
      r("low", 0.1, 9_000),
      r("high small", 0.9, 100),
      r("high big", 0.9, 800),
      r("mid", 0.5, 500),
    ]);
    expect(sorted.map((x) => x.id)).toEqual([
      "high big",
      "high small",
      "mid",
      "low",
    ]);
  });

  it("puts what has no position last, the larger value first", () => {
    const sorted = byPositionThenValue([
      r("none small", null, 10),
      r("placed", 0.0, 1),
      r("none big", null, 99),
    ]);
    expect(sorted.map((x) => x.id)).toEqual([
      "placed",
      "none big",
      "none small",
    ]);
  });

  it("does not change the list it is given", () => {
    const rows = [r("a", 0.1, 1), r("b", 0.9, 1)];
    byPositionThenValue(rows);
    expect(rows.map((x) => x.id)).toEqual(["a", "b"]);
  });

  it("copes with an empty list", () => {
    expect(byPositionThenValue([])).toEqual([]);
  });
});

describe("positionOf", () => {
  it("places a product between the low and the high of its range", () => {
    expect(positionOf(range({ atNow: 100 }), now)).toBe(0);
    expect(positionOf(range({ atNow: 200 }), now)).toBe(1);
    expect(positionOf(range({ atNow: 150 }), now)).toBe(0.5);
  });

  it("is null for a thin or flat range, or a price over a week old", () => {
    expect(positionOf(range({ readings: 5 }), now)).toBeNull();
    expect(positionOf(range({ low: 100, high: 100 }), now)).toBeNull();
    expect(positionOf(range({ lastDay: "2026-11-20" }), now)).toBeNull();
    expect(positionOf(range({ lastDay: "2026-11-24" }), now)).toBe(0.5);
    expect(positionOf(range({ lastDay: "garbage" }), now)).toBeNull();
  });
});

describe("positionsByItem", () => {
  it("maps each linked item to where its product stands, leaving out what cannot be placed", () => {
    const out = positionsByItem(
      [
        { itemId: "a", productId: 1 },
        { itemId: "b", productId: 2 },
        { itemId: "unlinked", productId: null },
        { itemId: "no range", productId: 9 },
        { itemId: "stale", productId: 3 },
      ],
      ranges(
        range({ productId: 1, atNow: 150 }),
        range({ productId: 2, atNow: 190 }),
        range({ productId: 3, lastDay: "2026-10-01" }),
      ),
      now,
    );
    expect(out).toEqual({ a: 0.5, b: 0.9 });
  });

  it("gives two items on one product the same position, and nothing for no links", () => {
    const out = positionsByItem(
      [
        { itemId: "x", productId: 1 },
        { itemId: "y", productId: 1 },
      ],
      ranges(range({ productId: 1, atNow: 120 })),
      now,
    );
    expect(out.x).toBeCloseTo(0.2, 10);
    expect(out.y).toBe(out.x);
    expect(positionsByItem([], ranges(), now)).toEqual({});
  });
});
