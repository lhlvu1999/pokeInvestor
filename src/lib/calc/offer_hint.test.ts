import { describe, expect, it } from "vitest";
import { MIN_SALES, type SaleSample } from "./realizable";
import { suggestedPct, usualSaleRatio } from "./offer_hint";

let n = 0;
/** A sale that brought in `got` when the price was `price`. */
const sale = (
  got: number,
  price = 1000,
  over: Partial<SaleSample> = {},
): SaleSample => ({
  saleId: `s${n++}`,
  itemId: "i",
  itemName: "Item",
  source: "ebay",
  soldOn: new Date("2026-06-01T00:00:00Z"),
  quantity: 1,
  currency: "VND",
  realizedUnit: got,
  marketUnit: price,
  via: "stored",
  ...over,
});

describe("usualSaleRatio", () => {
  it("is the middle share of the price and the middle half", () => {
    const u = usualSaleRatio([
      sale(700),
      sale(800),
      sale(900),
      sale(1000),
      sale(1100),
    ])!;
    expect(u.sales).toBe(5);
    expect(u.median).toBeCloseTo(0.9, 10);
    expect(u.low).toBeCloseTo(0.8, 10);
    expect(u.high).toBeCloseTo(1.0, 10);
  });

  it("counts a sale once however many prices it was compared with", () => {
    // One sale compared with three sources is one sale, at the middle of its three ratios.
    const three = (id: string) => [
      sale(500, 1000, { saleId: id, source: "ebay" }),
      sale(800, 1000, { saleId: id, source: "snkrdunk" }),
      sale(900, 1000, { saleId: id, source: "tcgplayer" }),
    ];
    const u = usualSaleRatio([
      ...three("a"),
      ...three("b"),
      ...three("c"),
      ...three("d"),
      ...three("e"),
    ])!;
    expect(u.sales).toBe(5);
    expect(u.median).toBeCloseTo(0.8, 10);
  });

  it("is null with fewer than the minimum number of sales", () => {
    const few = Array.from({ length: MIN_SALES - 1 }, () => sale(900));
    expect(usualSaleRatio(few)).toBeNull();
    expect(usualSaleRatio([])).toBeNull();
  });

  it("ignores sales with no usable price", () => {
    const rows = [
      ...Array.from({ length: MIN_SALES - 1 }, () => sale(900)),
      sale(0),
      sale(900, 0),
    ];
    expect(usualSaleRatio(rows)).toBeNull();
  });

  it("does not depend on the order of the sales", () => {
    const rows = [sale(600), sale(700), sale(800), sale(900), sale(1000)];
    expect(usualSaleRatio([...rows].reverse())).toEqual(usualSaleRatio(rows));
  });
});

describe("suggestedPct", () => {
  it("rounds the usual share to a whole percent", () => {
    expect(suggestedPct({ median: 0.844 })).toBe(84);
    expect(suggestedPct({ median: 0.846 })).toBe(85);
  });
  it("never goes over the market price, or under 1%", () => {
    expect(suggestedPct({ median: 1.3 })).toBe(100);
    expect(suggestedPct({ median: 0 })).toBe(1);
    expect(suggestedPct({ median: 0.001 })).toBe(1);
  });
});
