import { describe, expect, it } from "vitest";
import {
  MIN_PACE_DAYS,
  PACE_DAYS,
  monthsText,
  paceWindow,
  perMonthText,
  sellPace,
  windowText,
  type PaceHolding,
  type PaceSale,
} from "./sell_pace";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date("2026-12-01T12:00:00Z");
const ago = (days: number) => new Date(now.getTime() - days * DAY);
const first = ago(400);

const held = (
  over: Partial<PaceHolding> & { itemId: string },
): PaceHolding => ({
  name: over.itemId,
  product: "etb",
  units: 10,
  value: 1_000_000,
  ...over,
});
const sale = (over: Partial<PaceSale> & { itemId: string }): PaceSale => ({
  product: "etb",
  units: 1,
  at: ago(10),
  ...over,
});

describe("paceWindow", () => {
  it("looks back six months when the history is longer", () => {
    const w = paceWindow(now, first);
    expect(w.days).toBe(PACE_DAYS);
    expect(w.from.getTime()).toBe(now.getTime() - PACE_DAYS * DAY);
  });

  it("looks back only as far as the first entry when the history is shorter", () => {
    expect(paceWindow(now, ago(90)).days).toBe(90);
  });

  it("never uses fewer days than the minimum", () => {
    expect(paceWindow(now, ago(3)).days).toBe(MIN_PACE_DAYS);
    expect(paceWindow(now, now).days).toBe(MIN_PACE_DAYS);
  });

  it("uses the full window when there is no first entry", () => {
    expect(paceWindow(now, null).days).toBe(PACE_DAYS);
  });
});

describe("sellPace", () => {
  it("turns units sold in the window into a pace and the time to clear what is held", () => {
    // 6 units in 180 days is 1 a month (180 / 30.4375 = 5.91 months).
    const p = sellPace(
      [held({ itemId: "a", units: 10 }), held({ itemId: "b", units: 20 })],
      [sale({ itemId: "a", units: 6 })],
      now,
      first,
    );
    expect(p.soldUnits).toBe(6);
    expect(p.perMonth).toBeCloseTo(6 / (180 / 30.4375), 10);
    expect(p.unitsHeld).toBe(30);
    expect(p.monthsToClear).toBeCloseTo(30 / p.perMonth!, 10);
  });

  it("has no pace, and no time to clear, when nothing sold in the window", () => {
    const p = sellPace([held({ itemId: "a" })], [], now, first);
    expect(p.soldUnits).toBe(0);
    expect(p.perMonth).toBeNull();
    expect(p.monthsToClear).toBeNull();
    expect(p.idle.units).toBe(10);
    expect(p.active).toEqual({ items: 0, units: 0, value: 0, share: 0 });
  });

  it("leaves out sales older than the window, and sales dated in the future", () => {
    const p = sellPace(
      [held({ itemId: "a" })],
      [
        sale({ itemId: "a", at: ago(PACE_DAYS + 1), units: 50 }),
        sale({ itemId: "a", at: new Date(now.getTime() + DAY), units: 50 }),
        sale({ itemId: "a", at: ago(5), units: 2 }),
      ],
      now,
      first,
    );
    expect(p.soldUnits).toBe(2);
  });

  it("counts a sale exactly at the start of the window", () => {
    const w = paceWindow(now, first);
    const p = sellPace(
      [held({ itemId: "a" })],
      [sale({ itemId: "a", at: w.from })],
      now,
      first,
    );
    expect(p.soldUnits).toBe(1);
  });

  it("counts units sold of products that are sold out, but not as stock", () => {
    const p = sellPace(
      [held({ itemId: "a" })],
      [sale({ itemId: "gone", units: 4 })],
      now,
      first,
    );
    expect(p.soldUnits).toBe(4);
    // What is held is not in a product that sold lately, so it all counts as idle.
    expect(p.idle.units).toBe(10);
    expect(p.monthsToClear).toBeCloseTo(10 / p.perMonth!, 10);
  });

  it("measures a short history over its own days, not over six months", () => {
    // 30 units in the 60 days since the first entry is 15 a month, not 5.
    const p = sellPace(
      [held({ itemId: "a", units: 30 })],
      [sale({ itemId: "a", units: 30, at: ago(20) })],
      now,
      ago(60),
    );
    expect(p.window.days).toBe(60);
    expect(p.perMonth).toBeCloseTo(30 / (60 / 30.4375), 10);
  });

  it("splits the stock into products that sold lately and products that did not", () => {
    const p = sellPace(
      [
        held({ itemId: "a", units: 2, value: 100 }),
        held({ itemId: "b", units: 8, value: 300 }),
        held({ itemId: "c", units: 5, value: 600 }),
      ],
      [sale({ itemId: "a" })],
      now,
      first,
    );
    expect(p.active).toEqual({ items: 1, units: 2, value: 100, share: 0.1 });
    expect(p.idle.items).toBe(2);
    expect(p.idle.units).toBe(13);
    expect(p.idle.value).toBe(900);
    expect(p.idle.share).toBeCloseTo(0.9, 12);
    expect(p.active.share + p.idle.share).toBeCloseTo(1, 12);
  });

  it("ignores items with nothing held", () => {
    const p = sellPace(
      [held({ itemId: "a", units: 0, value: 999 }), held({ itemId: "b" })],
      [],
      now,
      first,
    );
    expect(p.unitsHeld).toBe(10);
    expect(p.idle.items).toBe(1);
  });

  it("does not count a negative value towards the shares", () => {
    const p = sellPace(
      [held({ itemId: "a", value: -50 }), held({ itemId: "b", value: 100 })],
      [],
      now,
      first,
    );
    expect(p.valueHeld).toBe(100);
    expect(p.idle.value).toBe(100);
    expect(p.idle.share).toBe(1);
  });

  it("has no shares to speak of with nothing held", () => {
    const p = sellPace([], [sale({ itemId: "a" })], now, first);
    expect(p.unitsHeld).toBe(0);
    expect(p.valueHeld).toBe(0);
    expect(p.monthsToClear).toBe(0);
    expect(p.byKind).toEqual([]);
    expect(p.idleTop).toEqual([]);
  });
});

describe("sellPace by kind", () => {
  const stock = [
    held({ itemId: "e1", product: "etb", units: 12, value: 500 }),
    held({ itemId: "e2", product: "etb", units: 3, value: 100 }),
    held({ itemId: "c1", product: "case", units: 5, value: 2000 }),
    held({ itemId: "u1", product: "unlinked", units: 1, value: 50 }),
  ];

  it("groups what you hold by kind, biggest value first, with labels", () => {
    const p = sellPace(stock, [], now, first);
    expect(
      p.byKind.map((k) => [k.product, k.label, k.items, k.units, k.value]),
    ).toEqual([
      ["case", "Cases", 1, 5, 2000],
      ["etb", "Elite Trainer Boxes", 2, 15, 600],
      ["unlinked", "Not linked to the catalogue", 1, 1, 50],
    ]);
    expect(p.byKind.reduce((a, k) => a + k.share, 0)).toBeCloseTo(1, 12);
  });

  it("gives a kind its own pace and time to clear, from every item of that kind", () => {
    // 3 ETB units sold: one from a held item and two from an item that is sold out.
    const p = sellPace(
      stock,
      [
        sale({ itemId: "e1", product: "etb", units: 1 }),
        sale({ itemId: "gone", product: "etb", units: 2 }),
      ],
      now,
      first,
    );
    const etb = p.byKind.find((k) => k.product === "etb")!;
    expect(etb.soldUnits).toBe(3);
    expect(etb.monthsToClear).toBeCloseTo(15 / (3 / (180 / 30.4375)), 10);
  });

  it("gives no time to clear for a kind none of which sold", () => {
    const p = sellPace(stock, [sale({ itemId: "e1" })], now, first);
    const cases = p.byKind.find((k) => k.product === "case")!;
    expect(cases.soldUnits).toBe(0);
    expect(cases.monthsToClear).toBeNull();
  });

  it("does not list a kind you only sold and no longer hold", () => {
    const p = sellPace(
      stock,
      [sale({ itemId: "x", product: "tin", units: 9 })],
      now,
      first,
    );
    expect(p.byKind.some((k) => k.product === "tin")).toBe(false);
  });
});

describe("sellPace idle list", () => {
  it("lists the biggest idle positions first, capped, with how long since each sold", () => {
    const p = sellPace(
      [
        held({ itemId: "a", value: 100 }),
        held({ itemId: "b", value: 500 }),
        held({ itemId: "c", value: 300 }),
        held({ itemId: "d", value: 900 }),
      ],
      [
        sale({ itemId: "c", at: ago(PACE_DAYS + 20) }),
        sale({ itemId: "d", at: ago(5) }),
      ],
      now,
      first,
      2,
    );
    // d sold lately, so it is not idle; the cap keeps the two biggest of the rest.
    expect(p.idleTop.map((r) => r.itemId)).toEqual(["b", "c"]);
    expect(p.idleTop[0].lastSoldDaysAgo).toBeNull();
    expect(p.idleTop[1].lastSoldDaysAgo).toBe(PACE_DAYS + 20);
  });

  it("breaks ties on value by name", () => {
    const p = sellPace(
      [
        held({ itemId: "1", name: "Beta", value: 10 }),
        held({ itemId: "2", name: "Alpha", value: 10 }),
      ],
      [],
      now,
      first,
    );
    expect(p.idleTop.map((r) => r.name)).toEqual(["Alpha", "Beta"]);
  });

  it("uses the latest sale of an item for how long ago it sold", () => {
    const p = sellPace(
      [held({ itemId: "a" })],
      [
        sale({ itemId: "a", at: ago(400) }),
        sale({ itemId: "a", at: ago(250) }),
      ],
      now,
      first,
    );
    expect(p.idleTop[0].lastSoldDaysAgo).toBe(250);
  });

  it("does not change what it is given", () => {
    const h = [held({ itemId: "a" }), held({ itemId: "b", value: 5 })];
    const s = [sale({ itemId: "a" })];
    const before = JSON.stringify([h, s]);
    sellPace(h, s, now, first);
    expect(JSON.stringify([h, s])).toBe(before);
  });
});

describe("text", () => {
  it("names the window", () => {
    expect(windowText(PACE_DAYS)).toBe("last 6 months");
    expect(windowText(41)).toBe("last 41 days");
  });

  it("puts a time in plain words", () => {
    expect(monthsText(0.4)).toBe("under a month");
    expect(monthsText(1)).toBe("about 1 month");
    expect(monthsText(7.6)).toBe("about 8 months");
    expect(monthsText(23.4)).toBe("about 23 months");
    expect(monthsText(39)).toBe("about 3.3 years");
    expect(monthsText(36)).toBe("about 3 years");
  });

  it("shows no time for something that cannot be measured", () => {
    expect(monthsText(Number.NaN)).toBe("—");
    expect(monthsText(Number.POSITIVE_INFINITY)).toBe("—");
    expect(monthsText(-2)).toBe("—");
  });

  it("shows a pace to one decimal under ten a month and whole above", () => {
    expect(perMonthText(1.04)).toBe("1");
    expect(perMonthText(2.46)).toBe("2.5");
    expect(perMonthText(9.94)).toBe("9.9");
    expect(perMonthText(14.6)).toBe("15");
  });
});
