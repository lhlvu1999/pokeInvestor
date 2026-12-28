import { describe, expect, it } from "vitest";
import {
  absorbRounding,
  bridgeTotal,
  itemBridges,
  summarizeBridge,
  switchWorthSaying,
  type SourcedRow,
} from "./value_bridge";
import { computePortfolioSnapshots } from "./portfolio_value";

const d = (iso: string) => new Date(iso);
const tx = (type: "buy" | "sell", qty: number, at: string) => ({
  type,
  quantity: qty,
  finalValueCents: qty * 1000,
  occurredAt: d(at),
  currency: "VND",
  lotId: null,
  status: "received" as const,
  shippingCents: null,
});
const buy = (qty: number, at: string) => tx("buy", qty, at);
const sell = (qty: number, at: string) => tx("sell", qty, at);
const row = (cents: number, at: string, source: string): SourcedRow => ({
  priceCents: cents,
  fetchedAt: d(at),
  source,
});

const FROM = d("2026-11-01T00:00:00Z");
const TO = d("2026-11-30T00:00:00Z");

type Fixture = {
  txs: Record<string, Array<ReturnType<typeof tx>>>;
  prices: Record<string, SourcedRow[]>;
};
const bridge = (f: Fixture) =>
  itemBridges(
    FROM,
    TO,
    new Map(Object.entries(f.txs)),
    new Map(Object.entries(f.prices)),
    new Map(Object.keys(f.txs).map((k) => [k, "VND"])),
  );
const one = (f: Fixture) => {
  const [b] = bridge(f);
  return b;
};

describe("itemBridges: one item at a time", () => {
  it("a price move in the same source is market", () => {
    const b = one({
      txs: { a: [buy(3, "2026-10-01T00:00:00Z")] },
      prices: { a: [row(1000, "2026-10-20T00:00:00Z", "ebay"), row(1100, "2026-11-25T00:00:00Z", "ebay")] },
    });
    expect(b.parts).toEqual({ bought: 0, sold: 0, market: 300, switched: 0, coverage: 0 });
  });
  it("a price from another source now is a switch, whatever the gap", () => {
    const b = one({
      txs: { a: [buy(3, "2026-10-01T00:00:00Z")] },
      prices: { a: [row(1000, "2026-10-20T00:00:00Z", "ebay"), row(600, "2026-11-25T00:00:00Z", "snkrdunk")] },
    });
    expect(b.parts).toEqual({ bought: 0, sold: 0, market: 0, switched: -1200, coverage: 0 });
    expect([b.switchedFrom, b.switchedTo]).toEqual(["ebay", "snkrdunk"]);
  });
  it("units bought in the range are valued at today's price", () => {
    const b = one({
      txs: { a: [buy(2, "2026-10-01T00:00:00Z"), buy(3, "2026-11-10T00:00:00Z")] },
      prices: { a: [row(1000, "2026-10-20T00:00:00Z", "ebay"), row(1100, "2026-11-25T00:00:00Z", "ebay")] },
    });
    expect(b.parts).toEqual({ bought: 3300, sold: 0, market: 200, switched: 0, coverage: 0 });
  });
  it("units sold in the range take their value out at today's price", () => {
    const b = one({
      txs: { a: [buy(4, "2026-10-01T00:00:00Z"), sell(3, "2026-11-10T00:00:00Z")] },
      prices: { a: [row(1000, "2026-10-20T00:00:00Z", "ebay"), row(1100, "2026-11-25T00:00:00Z", "ebay")] },
    });
    expect(b.parts).toEqual({ bought: 0, sold: -3300, market: 400, switched: 0, coverage: 0 });
  });
  it("an item bought after the start is all purchase", () => {
    const b = one({
      txs: { a: [buy(2, "2026-11-10T00:00:00Z")] },
      prices: { a: [row(1000, "2026-11-12T00:00:00Z", "tcgplayer")] },
    });
    expect(b.parts).toEqual({ bought: 2000, sold: 0, market: 0, switched: 0, coverage: 0 });
  });
  it("an item with no price at the start counts as newly priced", () => {
    const b = one({
      txs: { a: [buy(2, "2026-10-01T00:00:00Z")] },
      prices: { a: [row(1500, "2026-11-25T00:00:00Z", "snkrdunk")] },
    });
    expect(b.parts).toEqual({ bought: 0, sold: 0, market: 0, switched: 0, coverage: 3000 });
  });
  it("splits newly priced from bought when both happened", () => {
    const b = one({
      txs: { a: [buy(2, "2026-10-01T00:00:00Z"), buy(1, "2026-11-10T00:00:00Z")] },
      prices: { a: [row(1500, "2026-11-25T00:00:00Z", "snkrdunk")] },
    });
    expect(b.parts).toEqual({ bought: 1500, sold: 0, market: 0, switched: 0, coverage: 3000 });
  });
  it("an item that has never had a price contributes nothing (the chart does not count it)", () => {
    const b = one({
      txs: { a: [buy(2, "2026-10-01T00:00:00Z"), buy(1, "2026-11-10T00:00:00Z")] },
      prices: { a: [] },
    });
    expect(b.parts).toEqual({ bought: 0, sold: 0, market: 0, switched: 0, coverage: 0 });
  });
  it("leaves out an item held at neither end", () => {
    expect(
      bridge({
        txs: { a: [buy(2, "2026-09-01T00:00:00Z"), sell(2, "2026-10-01T00:00:00Z")] },
        prices: { a: [row(1000, "2026-09-05T00:00:00Z", "ebay")] },
      }),
    ).toEqual([]);
  });
});

describe("the parts add up to the chart's own change", () => {
  // The chart reads units and the latest price on or before each snapshot; so does this.
  const scenario: Fixture = {
    txs: {
      same: [buy(3, "2026-10-01T00:00:00Z")],
      switched: [buy(4, "2026-10-01T00:00:00Z")],
      bought: [buy(2, "2026-10-01T00:00:00Z"), buy(5, "2026-11-12T00:00:00Z")],
      sold: [buy(6, "2026-10-01T00:00:00Z"), sell(4, "2026-11-12T00:00:00Z")],
      fresh: [buy(2, "2026-11-15T00:00:00Z")],
      newlyPriced: [buy(3, "2026-10-01T00:00:00Z")],
    },
    prices: {
      same: [row(1000, "2026-10-20T00:00:00Z", "ebay"), row(1250, "2026-11-20T00:00:00Z", "ebay")],
      switched: [row(2000, "2026-10-20T00:00:00Z", "ebay"), row(1500, "2026-11-25T00:00:00Z", "tcgplayer")],
      bought: [row(800, "2026-10-20T00:00:00Z", "tcgplayer"), row(900, "2026-11-20T00:00:00Z", "tcgplayer")],
      sold: [row(500, "2026-10-20T00:00:00Z", "ebay"), row(450, "2026-11-20T00:00:00Z", "ebay")],
      fresh: [row(700, "2026-11-16T00:00:00Z", "snkrdunk")],
      newlyPriced: [row(4000, "2026-11-26T00:00:00Z", "snkrdunk")],
    },
  };
  it("sums to the change in market value between the two snapshots", () => {
    const snaps = computePortfolioSnapshots(
      [FROM, TO],
      new Map(Object.entries(scenario.txs)),
      new Map(Object.entries(scenario.prices).map(([k, v]) => [k, v.map((r) => ({ ...r, currency: "VND" }))])),
      new Map(Object.keys(scenario.txs).map((k) => [k, "VND"])),
    );
    const value = (i: number) => snaps[i].buckets.find((b) => b.currency === "VND")?.marketValue ?? 0;
    const summary = summarizeBridge(bridge(scenario), (m) => m);
    expect(bridgeTotal(summary)).toBe(value(1) - value(0));
    // and each part is what it should be
    expect(summary.market).toBe(3 * 250 + 2 * 100 + 6 * -50);
    expect(summary.switched).toBe(4 * (1500 - 2000));
    expect(summary.coverage).toBe(3 * 4000);
    expect(summary.bought).toBe(5 * 900 + 2 * 700);
    expect(summary.sold).toBe(-4 * 450);
  });
});

describe("summarizeBridge", () => {
  const mk = (currency: string, parts: Partial<ReturnType<typeof one>["parts"]>, from?: string, to?: string) => ({
    itemId: Math.random().toString(),
    currency,
    parts: { bought: 0, sold: 0, market: 0, switched: 0, coverage: 0, ...parts },
    switchedFrom: from ?? null,
    switchedTo: to ?? null,
  });
  it("names the commonest pair and counts the switched items", () => {
    const s = summarizeBridge(
      [
        mk("VND", { switched: -100 }, "ebay", "tcgplayer"),
        mk("VND", { switched: -50 }, "ebay", "tcgplayer"),
        mk("VND", { switched: 20 }, "ebay", "snkrdunk"),
      ],
      (m) => m,
    );
    expect(s).toMatchObject({ switched: -130, switchedCount: 3, mostly: "eBay → TCGplayer" });
  });
  it("converts each item to the display currency", () => {
    const s = summarizeBridge([mk("USD", { market: 10, bought: 5 })], (m, c) => (c === "USD" ? m * 25 : m));
    expect(s).toMatchObject({ market: 250, bought: 125 });
  });
  it("leaves out an item it cannot convert, whole", () => {
    const s = summarizeBridge(
      [mk("USD", { market: 10, switched: 3 }, "ebay", "snkrdunk"), mk("VND", { market: 7 })],
      (m, c) => (c === "USD" ? null : m),
    );
    expect(s).toMatchObject({ market: 7, switched: 0, switchedCount: 0 });
  });
  it("is empty for nothing", () => {
    expect(summarizeBridge([], (m) => m)).toEqual({
      bought: 0, sold: 0, market: 0, switched: 0, coverage: 0, switchedCount: 0, mostly: null,
    });
  });
});

describe("switchWorthSaying", () => {
  const s = (switched: number, switchedCount = 5) => ({
    bought: 0, sold: 0, market: 0, coverage: 0, switched, switchedCount, mostly: null,
  });
  it("is true for a switch that is a real share of the starting value", () => {
    expect(switchWorthSaying(s(-83_000_000), 1_880_000_000)).toBe(true);
  });
  it("is false for a tiny one, for none, and without a starting value", () => {
    expect(switchWorthSaying(s(-1_000_000), 1_000_000_000)).toBe(false);
    expect(switchWorthSaying(s(0, 0), 1000)).toBe(false);
    expect(switchWorthSaying(s(50), 0)).toBe(false);
  });
});

describe("absorbRounding", () => {
  const parts = (over: Partial<ReturnType<typeof summarizeBridge>> = {}) => ({
    bought: 1000, sold: -400, market: 200, switched: -300, coverage: 100,
    switchedCount: 2, mostly: "eBay → TCGplayer", ...over,
  });
  it("leaves a bridge that already adds up untouched", () => {
    const s = parts();
    expect(absorbRounding(s, bridgeTotal(s))).toBe(s);
  });
  it("puts a few units of rounding into the price-move line", () => {
    const s = parts();
    const out = absorbRounding(s, bridgeTotal(s) + 3);
    expect(out.market).toBe(203);
    expect(bridgeTotal(out)).toBe(bridgeTotal(s) + 3);
    expect(out.bought).toBe(s.bought);
    expect(out.switchedCount).toBe(2);
  });
  it("works for a negative difference too", () => {
    const s = parts();
    expect(absorbRounding(s, bridgeTotal(s) - 2).market).toBe(198);
  });
  it("does not hide a real gap", () => {
    const s = parts();
    expect(absorbRounding(s, bridgeTotal(s) + 5_000)).toBe(s);
    expect(absorbRounding(s, bridgeTotal(s) + 5_000, 10_000).market).toBe(5_200);
  });
  it("does nothing without a chart figure to compare with", () => {
    const s = parts();
    expect(absorbRounding(s, null)).toBe(s);
    expect(absorbRounding(s, Number.NaN)).toBe(s);
  });
});
