import { describe, expect, it } from "vitest";
import {
  MIN_BUYS,
  buyGapsBySource,
  extremes,
  gapText,
  gapsByQuarter,
  headlineGap,
  paidRatio,
  positionText,
  quarterOf,
  rangePosition,
  timingSummary,
  type BuySample,
  type TimingSample,
  ageAtPurchase,
  timingByPhase,
  changeAfter,
  changeText,
  outcomes,
  gapsByGroup,
  gapsByKind,
  itemPaidVsMarket,
  purchaseCount,
  tradeRows,
  foldRuns,
  foldTrades,
} from "./buy_gaps";

let n = 0;
/** A purchase of one unit for `paid`, when the price was `price`. */
const buy = (
  paid: number,
  price: number,
  source = "tcgplayer",
  over: Partial<BuySample> = {},
): BuySample => ({
  buyId: `b${n}`,
  // Each call is a different product unless a test says otherwise: purchases of one product on one
  // day at one price count as a single purchase.
  itemId: `i${n++}`,
  itemName: "Item",
  source,
  boughtOn: new Date("2026-02-10T00:00:00Z"),
  quantity: 1,
  currency: "VND",
  paidUnit: paid,
  marketUnit: price,
  via: "catalogue",
  ...over,
});
const buys = (count: number, ratio: number, source = "tcgplayer") =>
  Array.from({ length: count }, () => buy(ratio * 1000, 1000, source));

describe("paidRatio", () => {
  it("is what you paid over the price", () => {
    expect(paidRatio({ paidUnit: 860, marketUnit: 1000 })).toBeCloseTo(
      0.86,
      10,
    );
    expect(paidRatio({ paidUnit: 1500, marketUnit: 1000 })).toBe(1.5);
  });
  it("is null when either side is not a price", () => {
    expect(paidRatio({ paidUnit: 0, marketUnit: 1000 })).toBeNull();
    expect(paidRatio({ paidUnit: 500, marketUnit: 0 })).toBeNull();
    expect(paidRatio({ paidUnit: NaN, marketUnit: 1000 })).toBeNull();
  });
});

describe("buyGapsBySource", () => {
  it("takes the middle ratio and the middle half per source", () => {
    const [g] = buyGapsBySource([
      buy(700, 1000),
      buy(800, 1000),
      buy(900, 1000),
      buy(1000, 1000),
      buy(1300, 1000),
    ]);
    expect(g.n).toBe(5);
    expect(g.median).toBeCloseTo(0.9, 10);
    expect(g.low).toBeCloseTo(0.8, 10);
    expect(g.high).toBeCloseTo(1.0, 10);
  });

  it("weights the money version by what each purchase came to", () => {
    // One unit at 50% of a 1,000 price, and 9 units at 100% of it.
    const [g] = buyGapsBySource([
      buy(500, 1000),
      buy(1000, 1000, "tcgplayer", { quantity: 9 }),
    ]);
    expect(g.units).toBe(10);
    expect(g.paid).toBe(500 + 9000);
    expect(g.worth).toBe(1000 + 9000);
    expect(g.moneyRatio).toBeCloseTo(0.95, 10);
    // The unweighted middle of two is their midpoint.
    expect(g.median).toBeCloseTo(0.75, 10);
  });

  it("has no money figure when the purchases are in more than one currency", () => {
    const [g] = buyGapsBySource([
      buy(900, 1000),
      buy(9, 10, "tcgplayer", { currency: "USD" }),
    ]);
    expect(g.n).toBe(2);
    expect(g.currency).toBeNull();
    expect(g.paid).toBeNaN();
    expect(g.worth).toBeNaN();
    expect(g.moneyRatio).toBeNaN();
    // The ratios themselves are still comparable.
    expect(g.median).toBeCloseTo(0.9, 10);
  });

  it("names the currency when there is only one", () => {
    expect(buyGapsBySource([buy(900, 1000)])[0].currency).toBe("VND");
  });

  it("keeps sources apart, the one with the most purchases first", () => {
    const gaps = buyGapsBySource([
      ...buys(2, 0.9, "ebay"),
      ...buys(4, 1.1, "tcgplayer"),
    ]);
    expect(gaps.map((g) => [g.source, g.n])).toEqual([
      ["tcgplayer", 4],
      ["ebay", 2],
    ]);
  });

  it("skips purchases with no usable price and handles none at all", () => {
    expect(buyGapsBySource([])).toEqual([]);
    expect(buyGapsBySource([buy(0, 1000), buy(500, 0)])).toEqual([]);
  });

  it("reports the first and last purchase it compared", () => {
    const [g] = buyGapsBySource([
      buy(900, 1000, "tcgplayer", {
        boughtOn: new Date("2026-03-01T00:00:00Z"),
      }),
      buy(900, 1000, "tcgplayer", {
        boughtOn: new Date("2025-11-05T00:00:00Z"),
      }),
    ]);
    expect(g.first.toISOString().slice(0, 10)).toBe("2025-11-05");
    expect(g.last.toISOString().slice(0, 10)).toBe("2026-03-01");
  });
});

describe("headlineGap", () => {
  it("leads with the source with most purchases, once it has enough", () => {
    const gaps = buyGapsBySource(buys(MIN_BUYS, 0.9));
    expect(headlineGap(gaps)?.source).toBe("tcgplayer");
  });
  it("says nothing on too few", () => {
    expect(headlineGap(buyGapsBySource(buys(MIN_BUYS - 1, 0.9)))).toBeNull();
    expect(headlineGap([])).toBeNull();
  });
});

describe("gapText", () => {
  it("says under, over or at", () => {
    expect(gapText(0.86)).toBe("14% under the price");
    expect(gapText(1.03)).toBe("3% over the price");
    expect(gapText(1.004)).toBe("at the price");
    expect(gapText(1)).toBe("at the price");
  });
  it("does not print a number for nonsense", () => {
    expect(gapText(NaN)).toBe("—");
  });
});

describe("quarterOf and gapsByQuarter", () => {
  it("names calendar quarters in UTC", () => {
    expect(quarterOf(new Date("2026-01-01T00:00:00Z"))).toBe("2026 Q1");
    expect(quarterOf(new Date("2026-03-31T23:59:59Z"))).toBe("2026 Q1");
    expect(quarterOf(new Date("2026-04-01T00:00:00Z"))).toBe("2026 Q2");
    expect(quarterOf(new Date("2025-12-31T23:00:00Z"))).toBe("2025 Q4");
  });

  it("lists quarters oldest first and drops those with too few purchases", () => {
    const q = (iso: string, paid: number) =>
      buy(paid, 1000, "tcgplayer", { boughtOn: new Date(iso) });
    const rows = gapsByQuarter(
      [
        q("2026-05-01T00:00:00Z", 1100),
        q("2026-05-02T00:00:00Z", 1100),
        q("2026-05-03T00:00:00Z", 1100),
        q("2026-01-10T00:00:00Z", 800),
        q("2026-01-11T00:00:00Z", 800),
        q("2026-02-10T00:00:00Z", 800),
        q("2026-02-11T00:00:00Z", 800),
        q("2025-10-01T00:00:00Z", 500), // alone in its quarter
      ],
      "tcgplayer",
    );
    expect(rows.map((r) => r.period)).toEqual(["2026 Q1", "2026 Q2"]);
    expect(rows[0].n).toBe(4);
    expect(rows[0].median).toBeCloseTo(0.8, 10);
    expect(rows[1].median).toBeCloseTo(1.1, 10);
  });

  it("only counts the source asked for", () => {
    expect(gapsByQuarter([...buys(5, 0.9, "ebay")], "tcgplayer")).toEqual([]);
  });
});

describe("extremes", () => {
  const set = [
    buy(500, 1000, "tcgplayer", { itemName: "Cheapest" }),
    buy(700, 1000, "tcgplayer", { itemName: "Cheap" }),
    buy(1000, 1000, "tcgplayer", { itemName: "Even" }),
    buy(1300, 1000, "tcgplayer", { itemName: "Dear" }),
    buy(1900, 1000, "tcgplayer", { itemName: "Dearest" }),
    buy(3100, 1000, "tcgplayer", { itemName: "Extra zero" }),
    buy(300, 1000, "tcgplayer", { itemName: "A third" }),
    buy(200, 1000, "ebay", { itemName: "Other source" }),
  ];

  it("lists the furthest under first and the furthest over first", () => {
    const e = extremes(set, "tcgplayer", 2);
    expect(e.under.map((r) => r.itemName)).toEqual(["Cheapest", "Cheap"]);
    expect(e.over.map((r) => r.itemName)).toEqual(["Dearest", "Dear"]);
  });

  it("sets apart a purchase at three times the price or a third of it", () => {
    const e = extremes(set, "tcgplayer");
    expect(e.suspect.map((r) => r.itemName).sort()).toEqual([
      "A third",
      "Extra zero",
    ]);
    // ...and does not let them lead the lists.
    expect(e.under.some((r) => r.itemName === "A third")).toBe(false);
    expect(e.over.some((r) => r.itemName === "Extra zero")).toBe(false);
  });

  it("leaves an even purchase out of both lists, and other sources out", () => {
    const e = extremes(set, "tcgplayer");
    expect(e.under.concat(e.over).some((r) => r.itemName === "Even")).toBe(
      false,
    );
    expect(
      [...e.under, ...e.over, ...e.suspect].some(
        (r) => r.itemName === "Other source",
      ),
    ).toBe(false);
  });

  it("merges one-at-a-time purchases of the same product, day and price into one row", () => {
    const same = (over: Partial<BuySample> = {}) =>
      buy(500, 1000, "tcgplayer", {
        itemId: "eevee",
        itemName: "Eevee blister",
        boughtOn: new Date("2026-03-02T01:00:00Z"),
        ...over,
      });
    const e = extremes(
      [
        same(),
        same({ boughtOn: new Date("2026-03-02T20:00:00Z") }),
        same({ quantity: 2 }),
        // Another day, and another price, stay separate rows.
        same({ boughtOn: new Date("2026-03-03T01:00:00Z") }),
        same({ paidUnit: 600 }),
      ],
      "tcgplayer",
    );
    expect(e.under).toHaveLength(3);
    expect(e.under[0].quantity).toBe(4);
    expect(e.under[0].ratio).toBeCloseTo(0.5, 10);
  });

  it("merges the set-apart purchases the same way", () => {
    const slip = () =>
      buy(5000, 1000, "tcgplayer", { itemId: "x", itemName: "X" });
    expect(extremes([slip(), slip()], "tcgplayer").suspect).toHaveLength(1);
  });

  it("carries the ratio on each row", () => {
    const [first] = extremes(set, "tcgplayer").under;
    expect(first.ratio).toBeCloseTo(0.5, 10);
  });
});

describe("rangePosition", () => {
  const t = (over: Partial<TimingSample> = {}): TimingSample => ({
    txId: "b",
    itemId: `i${n++}`,
    itemName: "Item",
    tradedOn: new Date("2026-02-10T00:00:00Z"),
    quantity: 1,
    atBuy: 150,
    low: 100,
    high: 200,
    readings: 60,
    releasedOn: null,
    later: null,
    ...over,
  });

  it("is 0 at the low and 1 at the high", () => {
    expect(rangePosition(t({ atBuy: 100 }))).toBe(0);
    expect(rangePosition(t({ atBuy: 200 }))).toBe(1);
    expect(rangePosition(t())).toBeCloseTo(0.5, 10);
  });
  it("is null when the range is thin or flat", () => {
    expect(rangePosition(t({ readings: 5 }))).toBeNull();
    expect(rangePosition(t({ low: 100, high: 100 }))).toBeNull();
  });
  it("holds a price outside the range to its ends", () => {
    expect(rangePosition(t({ atBuy: 250 }))).toBe(1);
    expect(rangePosition(t({ atBuy: 50 }))).toBe(0);
  });
});

describe("timingSummary", () => {
  const at = (atBuy: number): TimingSample => ({
    txId: "b",
    itemId: `i${n++}`,
    itemName: "Item",
    tradedOn: new Date("2026-02-10T00:00:00Z"),
    quantity: 1,
    atBuy,
    low: 0,
    high: 100,
    readings: 90,
    releasedOn: null,
    later: null,
  });

  it("splits purchases into thirds of the range and finds the middle", () => {
    // positions 0.05, 0.2, 0.5, 0.8, 0.95
    const s = timingSummary([5, 20, 50, 80, 95].map(at))!;
    expect(s.n).toBe(5);
    expect(s.median).toBeCloseTo(0.5, 10);
    expect(s.lowThird).toBeCloseTo(0.4, 10);
    expect(s.midThird).toBeCloseTo(0.2, 10);
    expect(s.highThird).toBeCloseTo(0.4, 10);
    expect(s.nearLow).toBeCloseTo(0.2, 10);
    expect(s.nearHigh).toBeCloseTo(0.2, 10);
  });

  it("puts every purchase in exactly one third", () => {
    const s = timingSummary([0, 10, 33, 34, 66, 67, 90, 100].map(at))!;
    expect(s.lowThird + s.midThird + s.highThird).toBeCloseTo(1, 10);
  });

  it("is null with too few usable purchases", () => {
    expect(timingSummary([10, 20, 30, 40].map(at))).toBeNull();
    // Five purchases, but only four with a range that moves.
    const flat: TimingSample = { ...at(50), low: 50, high: 50 };
    expect(timingSummary([...[10, 20, 30, 40].map(at), flat])).toBeNull();
  });
});

describe("positionText", () => {
  it("describes the middle position in words", () => {
    expect(positionText(0.1)).toMatch(/near the low/);
    expect(positionText(0.3)).toMatch(/lower part/);
    expect(positionText(0.5)).toMatch(/middle/);
    expect(positionText(0.7)).toMatch(/upper part/);
    expect(positionText(0.9)).toMatch(/near the high/);
  });
});

describe("ageAtPurchase", () => {
  const sample = (tradedOn: string, releasedOn: string | null) => ({
    tradedOn: new Date(tradedOn),
    releasedOn,
  });
  it("counts days from the set's release to the purchase", () => {
    expect(ageAtPurchase(sample("2026-02-10T12:00:00Z", "2026-02-01"))).toBe(9);
    expect(ageAtPurchase(sample("2026-02-01T00:00:00Z", "2026-02-01"))).toBe(0);
  });
  it("is negative for a purchase made before the set came out", () => {
    expect(ageAtPurchase(sample("2026-01-25T00:00:00Z", "2026-02-01"))).toBe(
      -7,
    );
  });
  it("is null without a usable release date", () => {
    expect(ageAtPurchase(sample("2026-02-01T00:00:00Z", null))).toBeNull();
    expect(
      ageAtPurchase(sample("2026-02-01T00:00:00Z", "not a date")),
    ).toBeNull();
  });
});

describe("timingByPhase", () => {
  const made = (
    atBuy: number,
    tradedOn: string,
    releasedOn: string | null,
  ) => ({
    txId: "b",
    itemId: `i${n++}`,
    itemName: "Item",
    tradedOn: new Date(tradedOn),
    quantity: 1,
    atBuy,
    low: 0,
    high: 100,
    readings: 90,
    releasedOn,
    later: null,
  });

  it("groups by how old the product was, youngest band first", () => {
    const rows = timingByPhase([
      // Established: a year or more after release, near the low.
      made(10, "2027-06-01T00:00:00Z", "2026-01-01"),
      made(20, "2027-06-02T00:00:00Z", "2026-01-01"),
      made(30, "2027-06-03T00:00:00Z", "2026-01-01"),
      // Launch window: first month, near the high.
      made(90, "2026-01-05T00:00:00Z", "2026-01-01"),
      made(95, "2026-01-06T00:00:00Z", "2026-01-01"),
      made(85, "2026-01-07T00:00:00Z", "2026-01-01"),
    ]);
    expect(rows.map((r) => r.phase)).toEqual(["launch", "established"]);
    expect(rows[0].median).toBeCloseTo(0.9, 10);
    expect(rows[0].highThird).toBe(1);
    expect(rows[1].median).toBeCloseTo(0.2, 10);
    expect(rows[1].highThird).toBe(0);
  });

  it("counts a purchase before release as not out yet", () => {
    const rows = timingByPhase([
      made(50, "2025-12-20T00:00:00Z", "2026-01-01"),
      made(60, "2025-12-21T00:00:00Z", "2026-01-01"),
      made(70, "2025-12-22T00:00:00Z", "2026-01-01"),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0].phase).toBe("upcoming");
    expect(rows[0].label).toBe("Not out yet");
  });

  it("leaves out bands with too few purchases and purchases with no release date", () => {
    expect(
      timingByPhase([
        made(10, "2026-01-05T00:00:00Z", "2026-01-01"),
        made(20, "2026-01-06T00:00:00Z", "2026-01-01"),
        made(30, "2026-01-07T00:00:00Z", null),
        made(40, "2026-01-08T00:00:00Z", null),
      ]),
    ).toEqual([]);
  });

  it("leaves out purchases whose range is too thin to place them", () => {
    const thin = {
      ...made(10, "2026-01-05T00:00:00Z", "2026-01-01"),
      readings: 3,
    };
    expect(timingByPhase([thin, thin, thin])).toEqual([]);
  });
});

describe("changeAfter", () => {
  it("is how far the price moved over the following days", () => {
    expect(changeAfter({ atBuy: 100, later: 112 })).toBeCloseTo(0.12, 10);
    expect(changeAfter({ atBuy: 100, later: 92 })).toBeCloseTo(-0.08, 10);
    expect(changeAfter({ atBuy: 100, later: 100 })).toBe(0);
  });
  it("is null when there is no later price or either price is not one", () => {
    expect(changeAfter({ atBuy: 100, later: null })).toBeNull();
    expect(changeAfter({ atBuy: 0, later: 100 })).toBeNull();
    expect(changeAfter({ atBuy: 100, later: 0 })).toBeNull();
  });
});

describe("outcomes", () => {
  /** A trade at `position` of a 0–100 range, with the price `later` afterwards. */
  const trade = (position: number, later: number | null): TimingSample => ({
    txId: "t",
    itemId: `i${n++}`,
    itemName: "Item",
    tradedOn: new Date("2026-02-10T00:00:00Z"),
    quantity: 1,
    atBuy: 100,
    low: 100 - position,
    high: 200 - position,
    readings: 90,
    releasedOn: null,
    later,
  });

  it("gives the middle change and the share that rose, for all and by third", () => {
    const rows = outcomes([
      // Lowest third (position 0.1, 0.2, 0.3): up 20%, up 10%, down 5%.
      trade(10, 120),
      trade(20, 110),
      trade(30, 95),
      // Highest third (0.8, 0.9, 0.95): down 10%, down 20%, up 5%.
      trade(80, 90),
      trade(90, 80),
      trade(95, 105),
    ]);
    const by = Object.fromEntries(rows.map((r) => [r.third, r]));
    expect(by.all.n).toBe(6);
    expect(by.low.n).toBe(3);
    expect(by.low.median).toBeCloseTo(0.1, 10);
    expect(by.low.higher).toBeCloseTo(2 / 3, 10);
    expect(by.high.median).toBeCloseTo(-0.1, 10);
    expect(by.high.higher).toBeCloseTo(1 / 3, 10);
    expect(by.mid).toBeUndefined();
  });

  it("lists all of them first, then the thirds from low to high", () => {
    const rows = outcomes([
      ...[10, 15, 20].map((p) => trade(p, 110)),
      ...[40, 50, 60].map((p) => trade(p, 100)),
      ...[80, 85, 90].map((p) => trade(p, 90)),
    ]);
    expect(rows.map((r) => r.third)).toEqual(["all", "low", "mid", "high"]);
  });

  it("skips trades with no later price", () => {
    const rows = outcomes([
      trade(10, 110),
      trade(20, 110),
      trade(30, 110),
      trade(40, null),
      trade(50, null),
    ]);
    expect(rows.find((r) => r.third === "all")?.n).toBe(3);
    expect(rows.find((r) => r.third === "mid")).toBeUndefined();
  });

  it("counts a trade with a later price but no usable range in the total only", () => {
    const thin = { ...trade(10, 130), readings: 3 };
    const rows = outcomes([
      thin,
      trade(10, 110),
      trade(20, 110),
      trade(30, 110),
    ]);
    expect(rows.find((r) => r.third === "all")?.n).toBe(4);
    expect(rows.find((r) => r.third === "low")?.n).toBe(3);
  });

  it("says nothing with too few to go on", () => {
    expect(outcomes([trade(10, 110), trade(20, 120)])).toEqual([]);
    expect(outcomes([])).toEqual([]);
  });

  it("does not count an unchanged price as higher", () => {
    const rows = outcomes([10, 20, 30].map((p) => trade(p, 100)));
    expect(rows[0].higher).toBe(0);
    expect(rows[0].median).toBe(0);
  });
});

describe("changeText", () => {
  it("prints a signed whole percent", () => {
    expect(changeText(0.124)).toBe("+12%");
    expect(changeText(-0.083)).toBe("−8%");
  });
  it("calls a move under half a percent the same", () => {
    expect(changeText(0.002)).toBe("about the same");
    expect(changeText(0)).toBe("about the same");
  });
  it("does not print a number for nonsense", () => {
    expect(changeText(NaN)).toBe("—");
  });
});

describe("gapsByGroup", () => {
  it("splits one source's purchases by the key and gives each group its usual gap", () => {
    const rows = gapsByGroup(
      [
        buy(800, 1000, "tcgplayer", { itemName: "a" }),
        buy(900, 1000, "tcgplayer", { itemName: "a" }),
        buy(1000, 1000, "tcgplayer", { itemName: "a" }),
        buy(1200, 1000, "tcgplayer", { itemName: "b" }),
        buy(1300, 1000, "tcgplayer", { itemName: "b" }),
        buy(1400, 1000, "tcgplayer", { itemName: "b" }),
        buy(100, 1000, "ebay", { itemName: "a" }),
      ],
      "tcgplayer",
      (s) => s.itemName,
    );
    const by = Object.fromEntries(rows.map((r) => [r.key, r]));
    expect(by.a.median).toBeCloseTo(0.9, 10);
    expect(by.b.median).toBeCloseTo(1.3, 10);
    expect(by.a.n).toBe(3);
    expect(by.a.currency).toBe("VND");
    // The eBay purchase is another source and is left out.
    expect(rows.reduce((n, r) => n + r.n, 0)).toBe(6);
  });

  it("leaves out a group with fewer than the minimum", () => {
    const rows = gapsByGroup(
      [buy(900, 1000), buy(900, 1000)],
      "tcgplayer",
      () => "only",
    );
    expect(rows).toEqual([]);
    expect(
      gapsByGroup([buy(900, 1000), buy(900, 1000)], "tcgplayer", () => "x", 2),
    ).toHaveLength(1);
  });
});

describe("gapsByKind", () => {
  const of = (name: string, paid: number) =>
    buy(paid, 1000, "tcgplayer", { itemName: name });

  it("groups by kind of product, the kind with the most purchases first", () => {
    const rows = gapsByKind(
      [
        ...[700, 750, 800].map((p) =>
          of("Chaos Rising Booster Box 36 packs", p),
        ),
        ...[900, 950, 1000, 1050].map((p) =>
          of("Black Bolt Elite Trainer Box", p),
        ),
        ...[1200, 1250, 1300].map((p) =>
          of("Premium Poster Collection Case", p),
        ),
      ],
      "tcgplayer",
    );
    expect(rows.map((r) => [r.kind, r.n])).toEqual([
      ["etb", 4],
      ["box", 3],
      ["case", 3],
    ]);
    expect(rows[0].label).toBe("Elite Trainer Boxes");
    expect(rows.find((r) => r.kind === "box")!.median).toBeCloseTo(0.75, 10);
  });

  it("breaks a tie by name so the order is stable", () => {
    const rows = gapsByKind(
      [
        ...[1, 2, 3].map((i) => of("Surging Sparks Booster Bundle", 900 + i)),
        ...[1, 2, 3].map((i) => of("Black Bolt Elite Trainer Box", 900 + i)),
      ],
      "tcgplayer",
    );
    expect(rows.map((r) => r.kind)).toEqual(["bundle", "etb"]);
  });

  it("is empty with nothing to group", () => {
    expect(gapsByKind([], "tcgplayer")).toEqual([]);
  });
});

describe("itemPaidVsMarket", () => {
  it("is what the purchases came to in all over what the units were worth", () => {
    // 1 unit at 50% of a 1,000 price and 9 units at 100%: 9,500 paid for 10,000 worth.
    const r = itemPaidVsMarket([
      buy(500, 1000),
      buy(1000, 1000, "tcgplayer", { quantity: 9 }),
    ])!;
    expect(r.ratio).toBeCloseTo(0.95, 10);
    expect(r.purchases).toBe(2);
    expect(r.source).toBe("tcgplayer");
  });

  it("falls back to the middle ratio when the purchases are in more than one currency", () => {
    const r = itemPaidVsMarket([
      buy(900, 1000),
      buy(80, 100, "tcgplayer", { currency: "USD" }),
      buy(700, 1000, "tcgplayer", { currency: "USD" }),
    ])!;
    expect(r.ratio).toBeCloseTo(0.8, 10);
  });

  it("prefers TCGplayer, and otherwise takes the source with the most purchases", () => {
    const withBoth = itemPaidVsMarket([
      ...buys(3, 0.7, "ebay"),
      buy(900, 1000, "tcgplayer"),
    ])!;
    expect(withBoth.source).toBe("tcgplayer");
    const ebayOnly = itemPaidVsMarket([
      ...buys(3, 0.7, "ebay"),
      ...buys(1, 0.9, "snkrdunk"),
    ])!;
    expect(ebayOnly.source).toBe("ebay");
    expect(ebayOnly.purchases).toBe(3);
  });

  it("is null when nothing could be compared", () => {
    expect(itemPaidVsMarket([])).toBeNull();
    expect(itemPaidVsMarket([buy(0, 1000), buy(500, 0)])).toBeNull();
  });

  it("works from a single purchase", () => {
    const r = itemPaidVsMarket([buy(860, 1000)])!;
    expect(r.purchases).toBe(1);
    expect(r.ratio).toBeCloseTo(0.86, 10);
  });
});

describe("extremes: the purchases behind a row", () => {
  it("keeps the id of every purchase a merged row stands for", () => {
    const same = (id: string) =>
      buy(5000, 1000, "tcgplayer", { buyId: id, itemId: "x", itemName: "X" });
    const e = extremes([same("a"), same("b"), same("c")], "tcgplayer");
    expect(e.suspect).toHaveLength(1);
    expect(e.suspect[0].buyIds).toEqual(["a", "b", "c"]);
    expect(e.suspect[0].quantity).toBe(3);
  });

  it("has the single id for a purchase on its own", () => {
    const e = extremes(
      [buy(500, 1000, "tcgplayer", { buyId: "only" })],
      "tcgplayer",
    );
    expect(e.under[0].buyIds).toEqual(["only"]);
  });
});

describe("purchaseCount", () => {
  it("counts the purchases, not the rows, and is zero for none", () => {
    expect(purchaseCount([{ buyIds: ["a", "b"] }, { buyIds: ["c"] }])).toBe(3);
    expect(purchaseCount([])).toBe(0);
  });
});

describe("tradeRows", () => {
  const trade = (over: Partial<TimingSample> = {}): TimingSample => ({
    txId: "t",
    itemId: "eevee",
    itemName: "Eevee blister",
    tradedOn: new Date("2026-03-02T09:00:00Z"),
    quantity: 1,
    atBuy: 150,
    low: 100,
    high: 200,
    readings: 90,
    releasedOn: null,
    later: 165,
    ...over,
  });

  it("is one row per product and day, adding up the units and counting the trades", () => {
    const rows = tradeRows([
      trade(),
      trade({ tradedOn: new Date("2026-03-02T20:00:00Z") }),
      trade({ quantity: 3 }),
    ]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ quantity: 5, trades: 3 });
  });

  it("places the trade in its range and says what the price did after", () => {
    const [r] = tradeRows([trade()]);
    expect(r.position).toBeCloseTo(0.5, 10);
    expect(r.change).toBeCloseTo(0.1, 10);
  });

  it("has no position or change when they cannot be told", () => {
    const [r] = tradeRows([trade({ readings: 3, later: null })]);
    expect(r.position).toBeNull();
    expect(r.change).toBeNull();
  });

  it("lists the newest first, then by name, and no more than the limit", () => {
    const day = (d: number) => new Date(Date.UTC(2026, 2, d, 9));
    const rows = tradeRows(
      [
        trade({ itemId: "a", itemName: "B item", tradedOn: day(1) }),
        trade({ itemId: "b", itemName: "A item", tradedOn: day(5) }),
        trade({ itemId: "c", itemName: "C item", tradedOn: day(5) }),
        trade({ itemId: "d", itemName: "D item", tradedOn: day(3) }),
      ],
      3,
    );
    expect(rows.map((r) => r.itemName)).toEqual(["A item", "C item", "D item"]);
  });

  it("keeps different products and different days apart", () => {
    const rows = tradeRows([
      trade(),
      trade({ itemId: "other", itemName: "Other" }),
      trade({ tradedOn: new Date("2026-03-03T09:00:00Z") }),
    ]);
    expect(rows).toHaveLength(3);
  });

  it("is empty for no trades", () => {
    expect(tradeRows([])).toEqual([]);
  });
});

describe("runs of one-at-a-time purchases count once", () => {
  /** A box at a time: the same product, day, source and price. */
  const run = (count: number, over: Partial<BuySample> = {}) =>
    Array.from({ length: count }, (_, k) =>
      buy(800, 1000, "tcgplayer", {
        buyId: `run${k}`,
        itemId: "eevee",
        ...over,
      }),
    );

  it("foldRuns merges them into one sample with the units added up", () => {
    const folded = foldRuns(run(32));
    expect(folded).toHaveLength(1);
    expect(folded[0].quantity).toBe(32);
    expect(folded[0].buyId).toBe("run0");
  });

  it("keeps a different day, price, source or product apart, in order", () => {
    const folded = foldRuns([
      ...run(2),
      ...run(2, { boughtOn: new Date("2026-02-11T00:00:00Z") }),
      ...run(2, { paidUnit: 850 }),
      ...run(2, { source: "ebay" }),
      ...run(2, { itemId: "other" }),
    ]);
    expect(folded.map((f) => f.quantity)).toEqual([2, 2, 2, 2, 2]);
    expect(folded[0].itemId).toBe("eevee");
    expect(folded[4].itemId).toBe("other");
  });

  it("does not change what the money-weighted figures say", () => {
    const [folded] = buyGapsBySource(run(10));
    const [single] = buyGapsBySource([
      buy(800, 1000, "tcgplayer", { itemId: "eevee", quantity: 10 }),
    ]);
    expect(folded.moneyRatio).toBeCloseTo(single.moneyRatio, 10);
    expect(folded.paid).toBe(single.paid);
    expect(folded.units).toBe(10);
  });

  it("one afternoon's run is one purchase, so it cannot make a headline on its own", () => {
    expect(buyGapsBySource(run(30))[0].n).toBe(1);
    expect(headlineGap(buyGapsBySource(run(30)))).toBeNull();
  });

  it("does not let a long run outweigh everything else in the middle figure", () => {
    // 40 singles of one product at 80%, and 4 other products at 100%: the middle is 100%, not 80%.
    const [g] = buyGapsBySource([
      ...run(40),
      ...[1, 2, 3, 4].map((k) =>
        buy(1000, 1000, "tcgplayer", { itemId: `p${k}` }),
      ),
    ]);
    expect(g.n).toBe(5);
    expect(g.median).toBeCloseTo(1.0, 10);
  });

  it("is the same whether it was logged as one row or many", () => {
    const many = buyGapsBySource([
      ...run(5),
      ...[1, 2, 3, 4].map((k) =>
        buy(900, 1000, "tcgplayer", { itemId: `p${k}` }),
      ),
    ]);
    const one = buyGapsBySource([
      buy(800, 1000, "tcgplayer", { itemId: "eevee", quantity: 5 }),
      ...[1, 2, 3, 4].map((k) =>
        buy(900, 1000, "tcgplayer", { itemId: `p${k}` }),
      ),
    ]);
    expect(many[0].n).toBe(one[0].n);
    expect(many[0].median).toBeCloseTo(one[0].median, 10);
  });

  it("applies to the groups too (by quarter and by kind)", () => {
    const rows = gapsByGroup(run(10), "tcgplayer", () => "all", 1);
    expect(rows[0].n).toBe(1);
  });
});

describe("foldTrades", () => {
  const trade = (over: Partial<TimingSample> = {}): TimingSample => ({
    txId: "t",
    itemId: "eevee",
    itemName: "Eevee",
    tradedOn: new Date("2026-03-02T09:00:00Z"),
    quantity: 1,
    atBuy: 150,
    low: 100,
    high: 200,
    readings: 90,
    releasedOn: null,
    later: 165,
    ...over,
  });

  it("merges one product's trades on one day and adds up the units", () => {
    const folded = foldTrades([
      trade(),
      trade({ tradedOn: new Date("2026-03-02T20:00:00Z"), quantity: 4 }),
    ]);
    expect(folded).toHaveLength(1);
    expect(folded[0].quantity).toBe(5);
  });

  it("keeps other days and other products apart", () => {
    expect(
      foldTrades([
        trade(),
        trade({ tradedOn: new Date("2026-03-03T09:00:00Z") }),
        trade({ itemId: "other" }),
      ]),
    ).toHaveLength(3);
  });

  it("means a run of trades cannot fill the timing figures on its own", () => {
    const run = Array.from({ length: 30 }, () => trade());
    expect(timingSummary(run)).toBeNull();
    expect(outcomes(run)).toEqual([]);
    expect(
      timingByPhase(run.map((r) => ({ ...r, releasedOn: "2026-01-01" }))),
    ).toEqual([]);
  });
});
