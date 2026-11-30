import { describe, expect, it } from "vitest";
import {
  MIN_SALES,
  belowText,
  discountOf,
  gapsBySource,
  headlineEstimate,
  percentText,
  quantile,
  ratioFor,
  ratioOf,
  realizableValue,
  sourceName,
  type SaleSample,
  type SourceGap,
} from "./realizable";

let n = 0;
/** A sale of one unit for `got`, when the price from `source` was `price`. */
const sale = (
  got: number,
  price: number,
  source = "ebay",
  over: Partial<SaleSample> = {},
): SaleSample => ({
  saleId: `s${n++}`,
  itemId: "i1",
  itemName: "Item",
  source,
  soldOn: new Date("2026-06-01T00:00:00Z"),
  quantity: 1,
  currency: "VND",
  realizedUnit: got,
  marketUnit: price,
  via: "stored",
  ...over,
});
/** `count` sales that each brought in `ratio` of the price. */
const sales = (count: number, ratio: number, source = "ebay") =>
  Array.from({ length: count }, () => sale(ratio * 1000, 1000, source));

describe("ratioOf", () => {
  it("is what you received over the price", () => {
    expect(ratioOf({ realizedUnit: 840, marketUnit: 1000 })).toBeCloseTo(0.84);
    expect(ratioOf({ realizedUnit: 1100, marketUnit: 1000 })).toBeCloseTo(1.1);
  });
  it("is null when either amount is not positive", () => {
    expect(ratioOf({ realizedUnit: 0, marketUnit: 1000 })).toBeNull();
    expect(ratioOf({ realizedUnit: 500, marketUnit: 0 })).toBeNull();
    expect(ratioOf({ realizedUnit: 500, marketUnit: -1 })).toBeNull();
  });
});

describe("quantile", () => {
  it("picks the middle and the quartiles, between neighbours when needed", () => {
    expect(quantile([1, 2, 3, 4, 5], 0.5)).toBe(3);
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4, 5], 0.25)).toBe(2);
    expect(quantile([1, 2, 3, 4, 5], 0.75)).toBe(4);
  });
  it("copes with one value, none, and out-of-range quantiles", () => {
    expect(quantile([7], 0.9)).toBe(7);
    expect(quantile([], 0.5)).toBeNaN();
    expect(quantile([1, 2, 3], 5)).toBe(3);
    expect(quantile([1, 2, 3], -1)).toBe(1);
  });
});

describe("gapsBySource", () => {
  it("works out the middle ratio and the middle half for each source", () => {
    const samples = [
      ...[0.75, 0.8, 0.84, 0.88, 0.9].map((r) => sale(r * 1000, 1000, "ebay")),
      ...[0.85, 0.9, 0.95].map((r) => sale(r * 1000, 1000, "tcgplayer")),
    ];
    const [ebay, tcg] = gapsBySource(samples);
    expect(ebay).toMatchObject({ source: "ebay", n: 5 });
    expect(ebay.median).toBeCloseTo(0.84);
    expect(ebay.low).toBeCloseTo(0.8);
    expect(ebay.high).toBeCloseTo(0.88);
    expect(tcg).toMatchObject({ source: "tcgplayer", n: 3 });
    expect(tcg.median).toBeCloseTo(0.9);
  });

  it("puts the source with most sales first and counts units and dates", () => {
    const samples = [
      sale(900, 1000, "tcgplayer", {
        quantity: 4,
        soldOn: new Date("2026-03-01T00:00:00Z"),
      }),
      sale(800, 1000, "ebay", {
        quantity: 2,
        soldOn: new Date("2026-02-01T00:00:00Z"),
      }),
      sale(850, 1000, "ebay", {
        quantity: 3,
        soldOn: new Date("2026-05-01T00:00:00Z"),
      }),
    ];
    const gaps = gapsBySource(samples);
    expect(gaps.map((g) => g.source)).toEqual(["ebay", "tcgplayer"]);
    expect(gaps[0].units).toBe(5);
    expect(gaps[0].firstSale).toEqual(new Date("2026-02-01T00:00:00Z"));
    expect(gaps[0].lastSale).toEqual(new Date("2026-05-01T00:00:00Z"));
  });

  it("skips sales that cannot be compared and is empty for none", () => {
    expect(gapsBySource([])).toEqual([]);
    expect(gapsBySource([sale(0, 1000), sale(500, 0)])).toEqual([]);
  });

  it("one big sale counts as one sale, not as its quantity", () => {
    const gaps = gapsBySource([
      ...sales(4, 0.8),
      sale(1000, 1000, "ebay", { quantity: 50 }),
    ]);
    expect(gaps[0].n).toBe(5);
    expect(gaps[0].median).toBeCloseTo(0.8);
  });
});

const gap = (source: string, median: number, count = MIN_SALES): SourceGap => ({
  source,
  n: count,
  median,
  low: median - 0.05,
  high: median + 0.05,
  units: count,
  firstSale: new Date("2026-01-01T00:00:00Z"),
  lastSale: new Date("2026-06-01T00:00:00Z"),
});

describe("ratioFor", () => {
  it("uses a source's own gap once it has enough sales", () => {
    expect(ratioFor("ebay", [gap("ebay", 0.84)])).toEqual({
      ratio: 0.84,
      basis: "own",
    });
    expect(ratioFor("tcgplayer", [gap("tcgplayer", 0.89)])).toEqual({
      ratio: 0.89,
      basis: "own",
    });
  });

  it("does not use a gap built from too few sales", () => {
    expect(
      ratioFor("tcgplayer", [gap("tcgplayer", 0.5, MIN_SALES - 1)]),
    ).toEqual({
      ratio: 1,
      basis: "none",
    });
  });

  it("lets one asking price stand in for the other, and says so", () => {
    expect(ratioFor("snkrdunk", [gap("ebay", 0.84)])).toEqual({
      ratio: 0.84,
      basis: "assumed",
      from: "ebay",
    });
    expect(ratioFor("ebay", [gap("snkrdunk", 0.9)])).toEqual({
      ratio: 0.9,
      basis: "assumed",
      from: "snkrdunk",
    });
  });

  it("prefers a source's own gap over a borrowed one", () => {
    const r = ratioFor("snkrdunk", [gap("ebay", 0.84), gap("snkrdunk", 0.92)]);
    expect(r).toEqual({ ratio: 0.92, basis: "own" });
  });

  it("never borrows across kinds of price: TCGplayer is a market price, not an ask", () => {
    expect(ratioFor("tcgplayer", [gap("ebay", 0.8)])).toEqual({
      ratio: 1,
      basis: "none",
    });
    expect(ratioFor("ebay", [gap("tcgplayer", 0.8)])).toEqual({
      ratio: 1,
      basis: "none",
    });
  });

  it("leaves typed-in prices and unpriced items alone", () => {
    expect(ratioFor("manual", [gap("manual", 0.5)])).toEqual({
      ratio: 1,
      basis: "typed",
    });
    expect(ratioFor("snkrdunk_sold", [])).toEqual({ ratio: 1, basis: "typed" });
    expect(ratioFor(null, [gap("ebay", 0.8)])).toEqual({
      ratio: 1,
      basis: "none",
    });
  });

  it("never goes above 1: selling above the price does not raise the value", () => {
    expect(ratioFor("ebay", [gap("ebay", 1.1)])).toEqual({
      ratio: 1,
      basis: "own",
    });
    expect(ratioFor("snkrdunk", [gap("ebay", 1.2)]).ratio).toBe(1);
  });
});

describe("realizableValue", () => {
  const gaps = [gap("ebay", 0.8), gap("tcgplayer", 0.9)];

  it("applies each source's gap to what is held from it", () => {
    const r = realizableValue(
      [
        { marketValue: 1000, source: "ebay" },
        { marketValue: 500, source: "ebay" },
        { marketValue: 2000, source: "tcgplayer" },
      ],
      gaps,
    );
    expect(r.market).toBe(3500);
    expect(r.realizable).toBe(1200 + 1800);
    expect(r.adjusted).toBe(3500);
    expect(
      r.rows.map((x) => [x.source, x.items, x.market, x.realizable]),
    ).toEqual([
      ["tcgplayer", 1, 2000, 1800],
      ["ebay", 2, 1500, 1200],
    ]);
  });

  it("leaves items at their price when there is nothing to go on, and says how much that is", () => {
    const r = realizableValue(
      [
        { marketValue: 1000, source: "ebay" },
        { marketValue: 700, source: "manual" },
        { marketValue: 300, source: "pricecharting" },
      ],
      gaps,
    );
    expect(r.market).toBe(2000);
    expect(r.realizable).toBe(800 + 700 + 300);
    expect(r.adjusted).toBe(1000);
  });

  it("counts borrowed gaps as adjusted", () => {
    const r = realizableValue(
      [{ marketValue: 1000, source: "snkrdunk" }],
      [gap("ebay", 0.8)],
    );
    expect(r.realizable).toBe(800);
    expect(r.adjusted).toBe(1000);
    expect(r.rows[0].choice.basis).toBe("assumed");
  });

  it("ignores unpriced and zero-value items", () => {
    const r = realizableValue(
      [
        { marketValue: 0, source: "ebay" },
        { marketValue: 900, source: null },
      ],
      gaps,
    );
    expect(r).toEqual({ market: 0, realizable: 0, adjusted: 0, rows: [] });
  });

  it("is never above the market value", () => {
    const r = realizableValue(
      [{ marketValue: 1000, source: "ebay" }],
      [gap("ebay", 1.3)],
    );
    expect(r.realizable).toBe(1000);
  });

  it("rounds to whole minor units", () => {
    const r = realizableValue(
      [{ marketValue: 1001, source: "ebay" }],
      [gap("ebay", 0.8)],
    );
    expect(Number.isInteger(r.realizable)).toBe(true);
    expect(r.realizable).toBe(801);
  });
});

describe("headlineEstimate", () => {
  const gaps = [gap("ebay", 0.8)];
  it("gives the value, the discount and how much of the stock it covers", () => {
    const r = realizableValue(
      [
        { marketValue: 800, source: "ebay" },
        { marketValue: 200, source: "manual" },
      ],
      gaps,
    );
    const h = headlineEstimate(r);
    expect(h?.value).toBe(640 + 200);
    expect(h?.discount).toBeCloseTo(0.16);
    expect(h?.adjustedShare).toBeCloseTo(0.8);
  });
  it("waits when too little of the stock could be adjusted: a small gap on a sliver says nothing", () => {
    const r = realizableValue(
      [
        { marketValue: 100, source: "ebay" },
        { marketValue: 900, source: "tcgplayer" },
      ],
      gaps,
    );
    expect(r.adjusted / r.market).toBeCloseTo(0.1);
    expect(headlineEstimate(r)).toBeNull();
  });
  it("shows at exactly half", () => {
    const r = realizableValue(
      [
        { marketValue: 500, source: "ebay" },
        { marketValue: 500, source: "tcgplayer" },
      ],
      gaps,
    );
    expect(headlineEstimate(r)).not.toBeNull();
  });
  it("is null with nothing priced, or when there is no real gap", () => {
    expect(headlineEstimate(realizableValue([], gaps))).toBeNull();
    expect(headlineEstimate(realizableValue([{ marketValue: 1000, source: "ebay" }], [gap("ebay", 1.2)]))).toBeNull();
  });
});

describe("discountOf", () => {
  it("is how far below the market value the realizable one is", () => {
    expect(discountOf({ market: 1000, realizable: 890 })).toBeCloseTo(0.11);
    expect(discountOf({ market: 1000, realizable: 1000 })).toBe(0);
  });
  it("is null when there is no market value", () => {
    expect(discountOf({ market: 0, realizable: 0 })).toBeNull();
  });
});

describe("wording", () => {
  it("writes ratios as percentages", () => {
    expect(percentText(0.84)).toBe("84%");
    expect(percentText(1)).toBe("100%");
  });
  it("says whether sales were below or above the price", () => {
    expect(belowText(0.84)).toBe("16% below the price");
    expect(belowText(1.1)).toBe("10% above the price");
    expect(belowText(1)).toBe("at the price");
  });
  it("names the sources", () => {
    expect(sourceName("ebay")).toBe("eBay");
    expect(sourceName("tcgplayer")).toBe("TCGplayer");
    expect(sourceName("whatever")).toBe("whatever");
  });
});
