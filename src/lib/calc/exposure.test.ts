import { describe, expect, it } from "vitest";
import {
  concentration,
  productLabel,
  sliceBy,
  type Holding,
} from "./exposure";

const h = (over: Partial<Holding> & { itemId: string; value: number }): Holding => ({
  name: over.itemId,
  units: 1,
  cost: 0,
  atCost: false,
  kind: "etb",
  product: "etb",
  language: "en",
  setId: 1,
  setName: "Set A",
  ...over,
});

const holdings = [
  h({ itemId: "a", value: 500, kind: "etb", setId: 1, setName: "Set A" }),
  h({ itemId: "b", value: 300, kind: "box", setId: 2, setName: "Set B" }),
  h({ itemId: "c", value: 100, kind: "etb", setId: 1, setName: "Set A", atCost: true }),
  h({ itemId: "d", value: 100, kind: "unlinked", language: null, setId: null, setName: null }),
  h({ itemId: "e", value: 0 }),
];

describe("sliceBy", () => {
  it("splits value by a key, biggest first, with shares that add to 1", () => {
    const s = sliceBy(holdings, (x) => ({ key: x.kind, label: x.kind }));
    expect(s.map((x) => [x.key, x.value, x.items])).toEqual([
      ["etb", 600, 2],
      ["box", 300, 1],
      ["unlinked", 100, 1],
    ]);
    expect(s.reduce((a, x) => a + x.share, 0)).toBeCloseTo(1, 12);
    expect(s[0].share).toBeCloseTo(0.6, 12);
  });

  it("tracks how much of a slice is at cost", () => {
    const s = sliceBy(holdings, (x) => ({ key: x.kind, label: x.kind }));
    expect(s[0].atCostValue).toBe(100);
    expect(s[1].atCostValue).toBe(0);
  });

  it("ignores zero and negative values and handles nothing", () => {
    expect(sliceBy([h({ itemId: "z", value: 0 })], (x) => ({ key: x.kind, label: x.kind }))).toEqual([]);
    expect(sliceBy([], (x) => ({ key: x.kind, label: x.kind }))).toEqual([]);
  });

  it("breaks ties by label", () => {
    const s = sliceBy(
      [h({ itemId: "p", value: 10, kind: "pack" }), h({ itemId: "q", value: 10, kind: "box" })],
      (x) => ({ key: x.kind, label: x.kind }),
    );
    expect(s.map((x) => x.key)).toEqual(["box", "pack"]);
  });
});

describe("concentration", () => {
  it("is the share held in the biggest one and five items", () => {
    const c = concentration(holdings);
    expect(c.total).toBe(1000);
    expect(c.items).toBe(4);
    expect(c.top1).toBeCloseTo(0.5, 12);
    expect(c.top5).toBeCloseTo(1, 12); // only four items have value
  });
  it("covers a long list", () => {
    const many = Array.from({ length: 10 }, (_, i) => h({ itemId: `i${i}`, value: 10 }));
    const c = concentration(many);
    expect(c.top1).toBeCloseTo(0.1, 12);
    expect(c.top5).toBeCloseTo(0.5, 12);
  });
  it("is zero for an empty stock", () => {
    expect(concentration([])).toEqual({ total: 0, items: 0, top1: 0, top5: 0 });
  });
});

describe("productLabel", () => {
  it("names each kind of product and the unlinked", () => {
    expect(productLabel("etb")).toBe("Elite Trainer Boxes");
    expect(productLabel("case")).toBe("Cases");
    expect(productLabel("collection")).toBe("Collections and boxes");
    expect(productLabel("unlinked")).toBe("Not linked to the catalogue");
  });
});

describe("slicing by product", () => {
  it("splits what the narrow kind called 'other' into its own kinds", () => {
    const stock = [
      h({ itemId: "a", value: 600, kind: "other", product: "case" }),
      h({ itemId: "b", value: 300, kind: "other", product: "collection" }),
      h({ itemId: "c", value: 100, kind: "other", product: "case" }),
      h({ itemId: "d", value: 50, kind: "etb", product: "etb" }),
    ];
    const slices = sliceBy(stock, (x) => ({
      key: x.product,
      label: productLabel(x.product),
    }));
    expect(slices.map((s) => [s.label, s.value])).toEqual([
      ["Cases", 700],
      ["Collections and boxes", 300],
      ["Elite Trainer Boxes", 50],
    ]);
    expect(slices[0].items).toBe(2);
  });
});

describe("sliceBy gain", () => {
  const key = (x: Holding) => ({ key: x.kind, label: x.kind });

  it("measures each slice's gain against what its priced items cost", () => {
    const s = sliceBy(
      [
        h({ itemId: "a", value: 600, cost: 500, kind: "etb" }),
        h({ itemId: "b", value: 300, cost: 400, kind: "etb" }),
        h({ itemId: "c", value: 100, cost: 80, kind: "box" }),
      ],
      key,
    );
    const etb = s.find((x) => x.key === "etb")!;
    expect(etb.cost).toBe(900);
    expect(etb.pricedCost).toBe(900);
    expect(etb.gain).toBe(0);
    expect(etb.gainPct).toBe(0);
    const box = s.find((x) => x.key === "box")!;
    expect(box.gain).toBe(20);
    expect(box.gainPct).toBeCloseTo(0.25, 12);
  });

  it("leaves items without a market price out of the gain, though not out of the cost", () => {
    const s = sliceBy(
      [
        h({ itemId: "a", value: 150, cost: 100 }),
        h({ itemId: "b", value: 700, cost: 700, atCost: true }),
      ],
      key,
    )[0];
    expect(s.cost).toBe(800);
    expect(s.pricedCost).toBe(100);
    expect(s.gain).toBe(50);
    expect(s.gainPct).toBeCloseTo(0.5, 12);
  });

  it("has no gain percentage when nothing priced carries a cost", () => {
    const s = sliceBy(
      [
        h({ itemId: "a", value: 50, cost: 0 }),
        h({ itemId: "b", value: 700, cost: 700, atCost: true }),
      ],
      key,
    )[0];
    expect(s.gain).toBe(50);
    expect(s.gainPct).toBeNull();
  });

  it("adds up across slices to the stock's gain", () => {
    const stock = [
      h({ itemId: "a", value: 600, cost: 500, kind: "etb" }),
      h({ itemId: "b", value: 300, cost: 400, kind: "box" }),
      h({ itemId: "c", value: 100, cost: 80, kind: "pack" }),
    ];
    const total = sliceBy(stock, key).reduce((a, x) => a + x.gain, 0);
    expect(total).toBe(1000 - 980);
  });
});
