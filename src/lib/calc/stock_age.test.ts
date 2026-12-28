import { describe, expect, it } from "vitest";
import {
  AGE_BANDS,
  OLD_DAYS,
  ageDays,
  stockAge,
  type AgeLot,
} from "./stock_age";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-01T12:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * DAY);

const lot = (
  over: Partial<AgeLot> & { itemId: string; days: number },
): AgeLot => ({
  name: over.itemId,
  qty: 1,
  cost: 100,
  boughtAt: ago(over.days),
  unitValue: 100,
  ...over,
});

describe("ageDays", () => {
  it("counts whole days back from now", () => {
    expect(ageDays(ago(0), now)).toBe(0);
    expect(ageDays(ago(10.9), now)).toBe(10);
    expect(ageDays(ago(400), now)).toBe(400);
  });

  it("counts a purchase dated ahead as today", () => {
    expect(ageDays(new Date(now.getTime() + 3 * DAY), now)).toBe(0);
  });
});

describe("AGE_BANDS", () => {
  it("run on from each other with no gap, from today to open-ended", () => {
    expect(AGE_BANDS[0].from).toBe(0);
    for (let i = 1; i < AGE_BANDS.length; i++) {
      expect(AGE_BANDS[i].from).toBe(AGE_BANDS[i - 1].to);
    }
    expect(AGE_BANDS[AGE_BANDS.length - 1].to).toBe(Infinity);
  });

  it("start the old bands at the old threshold", () => {
    expect(AGE_BANDS.some((b) => b.from === OLD_DAYS)).toBe(true);
  });
});

describe("stockAge", () => {
  it("is null with nothing held", () => {
    expect(stockAge([], now)).toBeNull();
    expect(stockAge([lot({ itemId: "a", days: 5, qty: 0 })], now)).toBeNull();
  });

  it("puts each purchase in the band for its age, edges going to the older band", () => {
    const s = stockAge(
      [
        lot({ itemId: "a", days: 0 }),
        lot({ itemId: "b", days: 29 }),
        lot({ itemId: "c", days: 30 }),
        lot({ itemId: "d", days: 179 }),
        lot({ itemId: "e", days: 180 }),
        lot({ itemId: "f", days: 365 }),
      ],
      now,
    )!;
    expect(s.bands.map((b) => [b.key, b.units])).toEqual([
      ["m1", 2],
      ["m3", 1],
      ["m6", 1],
      ["y1", 1],
      ["y1plus", 1],
    ]);
  });

  it("lists only the bands that hold something", () => {
    const s = stockAge([lot({ itemId: "a", days: 400 })], now)!;
    expect(s.bands.map((b) => b.key)).toEqual(["y1plus"]);
  });

  it("totals units and cost, and the band shares of cost add to 1", () => {
    const s = stockAge(
      [
        lot({ itemId: "a", days: 10, qty: 2, cost: 300 }),
        lot({ itemId: "b", days: 200, qty: 3, cost: 700 }),
      ],
      now,
    )!;
    expect(s.units).toBe(5);
    expect(s.cost).toBe(1000);
    expect(s.bands.reduce((a, b) => a + b.share, 0)).toBeCloseTo(1, 12);
    expect(s.bands[0].share).toBeCloseTo(0.3, 12);
  });

  it("averages age by unit and takes the median by cost", () => {
    // 1 unit of 10 days costing 100; 3 units of 110 days costing 900.
    const s = stockAge(
      [
        lot({ itemId: "a", days: 10, qty: 1, cost: 100 }),
        lot({ itemId: "b", days: 110, qty: 3, cost: 900 }),
      ],
      now,
    )!;
    expect(s.avgDays).toBeCloseTo((10 + 330) / 4, 12);
    // 90% of the money is 110 days old, so the money-weighted median is 110.
    expect(s.medianDays).toBe(110);
  });

  it("takes the median by units when nothing carries a cost", () => {
    const s = stockAge(
      [
        lot({ itemId: "a", days: 10, qty: 1, cost: 0 }),
        lot({ itemId: "b", days: 50, qty: 1, cost: 0 }),
        lot({ itemId: "c", days: 90, qty: 1, cost: 0 }),
      ],
      now,
    )!;
    expect(s.cost).toBe(0);
    expect(s.medianDays).toBe(50);
    expect(s.bands.every((b) => b.share === 0)).toBe(true);
  });

  it("works out gain on the priced units only, and counts the rest apart", () => {
    const s = stockAge(
      [
        lot({ itemId: "a", days: 10, qty: 2, cost: 200, unitValue: 150 }),
        lot({ itemId: "b", days: 12, qty: 3, cost: 900, unitValue: null }),
      ],
      now,
    )!;
    const b = s.bands[0];
    expect(b.cost).toBe(1100);
    expect(b.pricedCost).toBe(200);
    expect(b.value).toBe(300);
    expect(b.gain).toBe(100);
    expect(b.gainPct).toBeCloseTo(0.5, 12);
    expect(b.unpricedUnits).toBe(3);
  });

  it("has no gain percentage when nothing priced carries a cost", () => {
    const s = stockAge(
      [lot({ itemId: "a", days: 10, cost: 0, unitValue: 50 })],
      now,
    )!;
    expect(s.bands[0].gainPct).toBeNull();
    expect(s.old.gainPct).toBeNull();
  });

  it("counts the band's items once each however many purchases they came from", () => {
    const s = stockAge(
      [
        lot({ itemId: "a", days: 10 }),
        lot({ itemId: "a", days: 12 }),
        lot({ itemId: "b", days: 15 }),
      ],
      now,
    )!;
    expect(s.bands[0].items).toBe(2);
  });
});

describe("stockAge old stock", () => {
  const lots = [
    lot({ itemId: "young", days: 20, qty: 5, cost: 500, unitValue: 100 }),
    lot({ itemId: "old1", days: 200, qty: 2, cost: 600, unitValue: 400 }),
    lot({ itemId: "old1", days: 300, qty: 1, cost: 200, unitValue: 400 }),
    lot({ itemId: "old2", days: 400, qty: 4, cost: 400, unitValue: 50 }),
    lot({ itemId: "old3", days: 190, qty: 1, cost: 900, unitValue: null }),
  ];

  it("sums what has been held for the old threshold or longer", () => {
    const s = stockAge(lots, now)!;
    expect(s.old.units).toBe(8);
    expect(s.old.items).toBe(3);
    expect(s.old.cost).toBe(2100);
    expect(s.old.share).toBeCloseTo(2100 / 2600, 12);
  });

  it("gives the old stock's gain on the units that have a price", () => {
    const s = stockAge(lots, now)!;
    // Priced old: old1 (3 units × 400 = 1200 vs 800 cost) and old2 (4 × 50 = 200 vs 400).
    expect(s.old.pricedCost).toBe(1200);
    expect(s.old.gain).toBe(1400 - 1200);
    expect(s.old.gainPct).toBeCloseTo(200 / 1200, 12);
  });

  it("lists the old items by the cost held, merging an item's purchases", () => {
    const s = stockAge(lots, now)!;
    expect(s.oldItems.map((i) => [i.itemId, i.units, i.cost])).toEqual([
      ["old3", 1, 900],
      ["old1", 3, 800],
      ["old2", 4, 400],
    ]);
    const old1 = s.oldItems.find((i) => i.itemId === "old1")!;
    expect(old1.oldestDays).toBe(300);
    expect(old1.gain).toBe(400);
    expect(old1.gainPct).toBeCloseTo(0.5, 12);
  });

  it("gives no gain for an old item with no market price", () => {
    const s = stockAge(lots, now)!;
    const old3 = s.oldItems.find((i) => i.itemId === "old3")!;
    expect(old3.gain).toBeNull();
    expect(old3.gainPct).toBeNull();
  });

  it("caps the list and breaks ties on cost by name", () => {
    const many = ["d", "b", "c", "a"].map((id) =>
      lot({ itemId: id, name: id, days: 250, cost: 100 }),
    );
    const s = stockAge(many, now, 3)!;
    expect(s.oldItems.map((i) => i.name)).toEqual(["a", "b", "c"]);
  });

  it("has an empty old list when everything is young", () => {
    const s = stockAge([lot({ itemId: "a", days: 5 })], now)!;
    expect(s.old).toMatchObject({ units: 0, items: 0, cost: 0, share: 0 });
    expect(s.oldItems).toEqual([]);
  });

  it("does not change what it is given", () => {
    const before = JSON.stringify(lots);
    stockAge(lots, now);
    expect(JSON.stringify(lots)).toBe(before);
  });
});
