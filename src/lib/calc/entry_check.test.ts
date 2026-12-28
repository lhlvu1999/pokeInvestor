import { describe, expect, it } from "vitest";
import { describeGap, entryCheck } from "./entry_check";

const buy = (over: Partial<Parameters<typeof entryCheck>[0]> = {}) =>
  entryCheck({
    type: "buy",
    itemMinor: 2_100_000,
    quantity: 1,
    marketUnit: 2_520_000,
    lastBuyUnit: 2_300_000,
    ...over,
  });

describe("describeGap", () => {
  it("says a price at least double as a multiple", () => {
    expect(describeGap(1)).toBe("2.0×");
    expect(describeGap(1.4)).toBe("2.4×");
    expect(describeGap(8.86)).toBe("9.9×");
    expect(describeGap(11.6)).toBe("13×");
    expect(describeGap(0.99)).toBe("99% over");
  });
  it("says under, over and about", () => {
    expect(describeGap(-0.1667)).toBe("17% under");
    expect(describeGap(0.04)).toBe("4% over");
    expect(describeGap(0.019)).toBe("about");
    expect(describeGap(-0.019)).toBe("about");
    expect(describeGap(0)).toBe("about");
  });
  it("keeps the 2% edge on the 'under/over' side", () => {
    expect(describeGap(0.02)).toBe("2% over");
    expect(describeGap(-0.02)).toBe("2% under");
  });
});

describe("entryCheck for a buy", () => {
  it("works out the price per unit from the total and the quantity", () => {
    const c = buy({ itemMinor: 6_300_000, quantity: 3 });
    expect(c?.unit).toBe(2_100_000);
  });
  it("sets the price against the market price and the last buy", () => {
    const c = buy();
    expect(c?.market).toMatchObject({ text: "17% under", tone: "good" });
    expect(c?.lastBuy).toMatchObject({ text: "9% under", tone: "neutral" });
    expect(c?.slip).toBeNull();
  });
  it("marks a price above the market as worth a look", () => {
    const c = buy({ itemMinor: 2_800_000 });
    expect(c?.market).toMatchObject({ text: "11% over", tone: "warn" });
  });
  it("calls a price within 2% of the market 'about'", () => {
    const c = buy({ itemMinor: 2_500_000 });
    expect(c?.market).toMatchObject({ text: "about", tone: "neutral" });
  });
  it("compares only with what is there", () => {
    expect(buy({ lastBuyUnit: null })?.lastBuy).toBeNull();
    expect(buy({ marketUnit: null })?.market).toBeNull();
    expect(buy({ marketUnit: null })?.lastBuy).not.toBeNull();
  });
  it("has nothing to say with no reference at all", () => {
    expect(buy({ marketUnit: null, lastBuyUnit: null })).toBeNull();
  });
});

describe("entryCheck for a sale", () => {
  const sell = (over: Partial<Parameters<typeof entryCheck>[0]> = {}) =>
    entryCheck({
      type: "sell",
      itemMinor: 2_268_000,
      quantity: 1,
      marketUnit: 2_520_000,
      lastBuyUnit: 2_300_000,
      ...over,
    });
  it("describes the gap but never calls it bad: a sale is entered net of fees", () => {
    const c = sell();
    expect(c?.market).toMatchObject({ text: "10% under", tone: "neutral" });
  });
  it("does not compare with the last buy", () => {
    expect(sell()?.lastBuy).toBeNull();
    expect(sell({ marketUnit: null })).toBeNull();
  });
});

describe("entryCheck slips", () => {
  it("flags an amount several times the market price", () => {
    expect(buy({ itemMinor: 25_200_000 })?.slip).toBe(
      "That is far above the market price: check for an extra zero.",
    );
    expect(buy({ itemMinor: 25_200_000 })?.market?.text).toBe("10×");
    expect(buy({ itemMinor: 7_560_000 })?.slip).toContain("extra zero");
    expect(buy({ itemMinor: 7_000_000 })?.slip).toBeNull();
  });
  it("flags an amount under a third of the market price", () => {
    expect(buy({ itemMinor: 252_000 })?.slip).toContain("missing zero");
    expect(buy({ itemMinor: 900_000 })?.slip).toBeNull();
  });
  it("does not flag an ordinary price", () => {
    expect(buy({ itemMinor: 5_000_000 })?.slip).toBeNull();
  });
  it("applies to a sale too", () => {
    expect(
      entryCheck({ type: "sell", itemMinor: 25_200_000, quantity: 1, marketUnit: 2_520_000, lastBuyUnit: null })?.slip,
    ).toContain("extra zero");
  });
});

describe("entryCheck with unusable input", () => {
  it("is null for no amount, zero, or a bad quantity", () => {
    expect(buy({ itemMinor: null })).toBeNull();
    expect(buy({ itemMinor: 0 })).toBeNull();
    expect(buy({ itemMinor: -5 })).toBeNull();
    expect(buy({ quantity: 0 })).toBeNull();
    expect(buy({ quantity: 1.5 })).toBeNull();
    expect(buy({ quantity: Number.NaN })).toBeNull();
  });
  it("ignores a zero market price", () => {
    expect(buy({ marketUnit: 0 })?.market).toBeNull();
  });
});
