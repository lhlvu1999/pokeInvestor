import { describe, expect, it } from "vitest";
import {
  BUNDLE_NOTE_PREFIX,
  allocate,
  bundleNote,
  splitBundle,
} from "./bundle_split";

const sum = (xs: ReadonlyArray<number>) => xs.reduce((a, b) => a + b, 0);

describe("allocate", () => {
  it("splits in proportion to the weights", () => {
    expect(allocate(1000, [1, 3])).toEqual([250, 750]);
    expect(allocate(900, [1, 2, 3])).toEqual([150, 300, 450]);
  });

  it("always adds back up to the total, whatever the weights", () => {
    // A small deterministic generator: the same cases on every run.
    let seed = 12345;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648);
    for (let round = 0; round < 500; round++) {
      const n = 1 + (next() % 8);
      const weights = Array.from({ length: n }, () => next() % 5000);
      const total = next() % 1_000_000;
      const parts = allocate(total, weights);
      expect(parts).toHaveLength(n);
      expect(sum(parts)).toBe(total);
      for (const p of parts) expect(p).toBeGreaterThanOrEqual(0);
    }
  });

  it("hands the leftover units to the biggest remainders, earlier line first on a tie", () => {
    // 100 over three equal weights: 33 each, one left over, and the first line takes it.
    expect(allocate(100, [1, 1, 1])).toEqual([34, 33, 33]);
    // 10 over 1:1:1:1:1:1 leaves 4; the first four lines take one each.
    expect(allocate(10, [1, 1, 1, 1, 1, 1])).toEqual([2, 2, 2, 2, 1, 1]);
    // 7 over 2:1 = 4.667 / 2.333: the line with the bigger remainder (.667) rounds up.
    expect(allocate(7, [2, 1])).toEqual([5, 2]);
  });

  it("splits equally when every weight is zero", () => {
    expect(allocate(9, [0, 0, 0])).toEqual([3, 3, 3]);
    expect(allocate(10, [0, 0, 0])).toEqual([4, 3, 3]);
  });

  it("gives a zero-weight line nothing when the others have weight", () => {
    expect(allocate(100, [0, 5, 5])).toEqual([0, 50, 50]);
  });

  it("is exact where plain numbers would not be (a big lot in dong)", () => {
    // 9,000,000,000,001 × a worth of 9,000,000,000,000 is far past 2^53 as a product.
    const total = 9_000_000_000_001;
    const parts = allocate(total, [4_500_000_000_000, 4_500_000_000_000]);
    expect(sum(parts)).toBe(total);
    expect(parts).toEqual([4_500_000_000_001, 4_500_000_000_000]);
  });

  it("handles nothing to split and a single line", () => {
    expect(allocate(500, [])).toEqual([]);
    expect(allocate(500, [7])).toEqual([500]);
    expect(allocate(0, [3, 4])).toEqual([0, 0]);
  });

  it("refuses a total that is not a whole non-negative amount", () => {
    expect(() => allocate(-1, [1])).toThrow(RangeError);
    expect(() => allocate(1.5, [1])).toThrow(RangeError);
  });
});

describe("splitBundle", () => {
  const lines = [
    { quantity: 2, unitValue: 10_000 }, // worth 20,000
    { quantity: 1, unitValue: 30_000 }, // worth 30,000
  ];

  it("divides the price by what each line is worth", () => {
    const r = splitBundle({
      goods: 40_000,
      shipping: 0,
      lines,
      basis: "value",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Worth 50,000 in all; paid 40,000 = 80%. The 2 × 10,000 line carries 2/5 of it.
    expect(r.lines.map((l) => l.goods)).toEqual([16_000, 24_000]);
    expect(r.lines.map((l) => l.total)).toEqual([16_000, 24_000]);
    expect(r.lines.map((l) => l.perUnit)).toEqual([8_000, 24_000]);
    expect(r.worth).toBe(50_000);
    expect(r.paidFraction).toBeCloseTo(0.8, 10);
    // Each line cost the same fraction of its own worth, which is the point of the method.
    for (const l of r.lines) expect(l.paidFraction).toBeCloseTo(0.8, 10);
    expect(sum(r.lines.map((l) => l.share))).toBeCloseTo(1, 10);
  });

  it("splits by units when asked, whatever the values", () => {
    const r = splitBundle({
      goods: 30_000,
      shipping: 0,
      lines,
      basis: "units",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // Three units in all, 10,000 each: the 2-unit line takes 20,000.
    expect(r.lines.map((l) => l.goods)).toEqual([20_000, 10_000]);
    expect(r.lines.map((l) => l.perUnit)).toEqual([10_000, 10_000]);
  });

  it("splits by units without any values at all", () => {
    const r = splitBundle({
      goods: 600,
      shipping: 0,
      lines: [
        { quantity: 1, unitValue: null },
        { quantity: 2, unitValue: null },
      ],
      basis: "units",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lines.map((l) => l.goods)).toEqual([200, 400]);
    expect(r.worth).toBeNull();
    expect(r.paidFraction).toBeNull();
    expect(r.lines.every((l) => l.paidFraction === null)).toBe(true);
  });

  it("divides the shipping the same way and keeps it apart from the goods", () => {
    const r = splitBundle({
      goods: 40_000,
      shipping: 5_000,
      lines,
      basis: "value",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lines.map((l) => l.shipping)).toEqual([2_000, 3_000]);
    expect(r.lines.map((l) => l.total)).toEqual([18_000, 27_000]);
    expect(r.total).toBe(45_000);
    // How much of its worth it cost looks at the goods only: shipping is not part of the deal.
    expect(r.paidFraction).toBeCloseTo(0.8, 10);
  });

  it("records exactly what was paid, however the rounding falls", () => {
    let seed = 99;
    const next = () => (seed = (seed * 1103515245 + 12345) % 2147483648);
    for (let round = 0; round < 300; round++) {
      const n = 2 + (next() % 6);
      const ls = Array.from({ length: n }, () => ({
        quantity: 1 + (next() % 5),
        unitValue: 1 + (next() % 90_000),
      }));
      const goods = next() % 5_000_000;
      const shipping = next() % 200_000;
      for (const basis of ["value", "units"] as const) {
        const r = splitBundle({ goods, shipping, lines: ls, basis });
        expect(r.ok).toBe(true);
        if (!r.ok) continue;
        expect(sum(r.lines.map((l) => l.goods))).toBe(goods);
        expect(sum(r.lines.map((l) => l.shipping))).toBe(shipping);
        expect(sum(r.lines.map((l) => l.total))).toBe(goods + shipping);
        for (const l of r.lines) expect(l.total).toBe(l.goods + l.shipping);
      }
    }
  });

  it("can price a freebie at nothing when the whole lot is free", () => {
    const r = splitBundle({ goods: 0, shipping: 0, lines, basis: "value" });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lines.map((l) => l.total)).toEqual([0, 0]);
    // Nothing paid for 50,000 of goods: 0%, and the shares fall back to an even split.
    expect(r.paidFraction).toBe(0);
    expect(r.lines.map((l) => l.share)).toEqual([0.5, 0.5]);
  });

  it("says which lines have no value when splitting by value", () => {
    const r = splitBundle({
      goods: 100,
      shipping: 0,
      lines: [
        { quantity: 1, unitValue: 50 },
        { quantity: 1, unitValue: null },
        { quantity: 1, unitValue: 0 },
      ],
      basis: "value",
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.reason).toBe("missing_value");
    expect("lines" in r && r.lines).toEqual([1, 2]);
    expect(r.message).toMatch(/2 products/);
  });

  it("uses singular wording for one product with no value", () => {
    const r = splitBundle({
      goods: 100,
      shipping: 0,
      lines: [
        { quantity: 1, unitValue: 50 },
        { quantity: 1, unitValue: null },
      ],
      basis: "value",
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.message).toMatch(/One product/);
  });

  it("still knows the worth is unknown when only some lines have a value", () => {
    const r = splitBundle({
      goods: 100,
      shipping: 0,
      lines: [
        { quantity: 1, unitValue: 50 },
        { quantity: 1, unitValue: null },
      ],
      basis: "units",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.worth).toBeNull();
    expect(r.lines[0].paidFraction).toBeCloseTo(1, 10);
    expect(r.lines[1].paidFraction).toBeNull();
  });

  it("rejects a quantity that is not a whole number of at least 1", () => {
    for (const quantity of [0, -1, 1.5, Number.NaN]) {
      const r = splitBundle({
        goods: 100,
        shipping: 0,
        lines: [
          { quantity: 1, unitValue: 10 },
          { quantity, unitValue: 10 },
        ],
        basis: "value",
      });
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.reason).toBe("bad_quantity");
      expect("lines" in r && r.lines).toEqual([1]);
    }
  });

  it("rejects no lines and amounts that are negative or fractional", () => {
    const empty = splitBundle({
      goods: 100,
      shipping: 0,
      lines: [],
      basis: "units",
    });
    expect(empty.ok).toBe(false);
    if (!empty.ok) expect(empty.reason).toBe("no_lines");
    for (const [goods, shipping] of [
      [-1, 0],
      [100, -5],
      [10.5, 0],
      [Number.NaN, 0],
    ]) {
      const r = splitBundle({ goods, shipping, lines, basis: "value" });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.reason).toBe("bad_amount");
    }
  });

  it("handles a single line: it takes the whole price", () => {
    const r = splitBundle({
      goods: 777,
      shipping: 23,
      lines: [{ quantity: 3, unitValue: 400 }],
      basis: "value",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lines[0].total).toBe(800);
    expect(r.lines[0].perUnit).toBe(267);
    expect(r.lines[0].share).toBe(1);
  });

  it("works for a zero-decimal currency with a big lot", () => {
    // ₫50,000,000 for a box worth ₫20,000,000 and a slab worth ₫60,000,000.
    const r = splitBundle({
      goods: 50_000_000,
      shipping: 0,
      lines: [
        { quantity: 1, unitValue: 20_000_000 },
        { quantity: 1, unitValue: 60_000_000 },
      ],
      basis: "value",
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.lines.map((l) => l.goods)).toEqual([12_500_000, 37_500_000]);
    expect(r.paidFraction).toBeCloseTo(0.625, 10);
  });
});

describe("bundleNote", () => {
  it("says where the purchase came from, then your own words", () => {
    expect(
      bundleNote({
        position: 2,
        count: 5,
        totalText: "$500.00",
        note: "From a collector in Hanoi",
      }),
    ).toBe(
      "Bundle purchase · 2 of 5 items · $500.00 in all\nFrom a collector in Hanoi",
    );
  });

  it("is just the header when there is nothing to add", () => {
    for (const note of [undefined, null, "", "   "]) {
      expect(
        bundleNote({ position: 1, count: 3, totalText: "₫5,000,000", note }),
      ).toBe("Bundle purchase · 1 of 3 items · ₫5,000,000 in all");
    }
  });
});

describe("BUNDLE_NOTE_PREFIX", () => {
  it("starts every note a split purchase carries, so reports can tell them apart", () => {
    expect(
      bundleNote({ position: 1, count: 2, totalText: "₫1", note: "mine" }),
    ).toMatch(new RegExp(`^${BUNDLE_NOTE_PREFIX}`));
    expect(
      bundleNote({ position: 1, count: 2, totalText: "₫1" }).startsWith(
        BUNDLE_NOTE_PREFIX,
      ),
    ).toBe(true);
  });
});
