import { describe, expect, it } from "vitest";
import {
  HIGH_WINDOW_DAYS,
  recentHigh,
  roundSig3,
  suggestSellTargets,
  type PriceReading,
} from "./sell_suggest";

const NOW = new Date("2026-11-30T00:00:00Z");
const daysAgo = (d: number) => new Date(NOW.getTime() - d * 86_400_000);
const reading = (
  d: number,
  cents: number,
  source = "tcgplayer",
): PriceReading => ({
  fetchedAt: daysAgo(d),
  priceCents: cents,
  source,
});
const series = (cents: number[], source = "tcgplayer") =>
  cents.map((c, i) => reading(cents.length - 1 - i, c, source));
const asPairs = (s: ReturnType<typeof suggestSellTargets>) =>
  s.map((x) => [x.key, x.cents]);

describe("roundSig3", () => {
  it("keeps three significant digits", () => {
    expect(roundSig3(2_630_000)).toBe(2_630_000);
    expect(roundSig3(2_625_000)).toBe(2_630_000);
    expect(roundSig3(2_631_457)).toBe(2_630_000);
    expect(roundSig3(7_150)).toBe(7_150);
    expect(roundSig3(7_149)).toBe(7_150);
    expect(roundSig3(123_456_789)).toBe(123_000_000);
  });
  it("leaves small amounts whole", () => {
    expect(roundSig3(95)).toBe(95);
    expect(roundSig3(1)).toBe(1);
  });
  it("is 0 for nothing usable", () => {
    expect(roundSig3(0)).toBe(0);
    expect(roundSig3(-5)).toBe(0);
    expect(roundSig3(Number.NaN)).toBe(0);
  });
});

describe("recentHigh", () => {
  it("is the highest price over the days the readings span", () => {
    expect(
      recentHigh(series([100, 120, 110, 105, 115, 108, 112, 109])),
    ).toEqual({ cents: 120, spanDays: 7 });
  });
  it("needs enough readings", () => {
    expect(recentHigh(series([100, 120, 110]))).toBeNull();
    expect(recentHigh([])).toBeNull();
  });
  it("ignores readings older than the window", () => {
    const old = [
      reading(HIGH_WINDOW_DAYS + 5, 9_999),
      reading(HIGH_WINDOW_DAYS + 6, 9_999),
    ];
    const recent = series([100, 101, 102, 103, 104, 105, 106]);
    expect(recentHigh([...old, ...recent])?.cents).toBe(106);
  });
  it("ignores prices from another source than the latest one", () => {
    const ebay = [reading(40, 5_000, "ebay"), reading(39, 5_100, "ebay")];
    const tcg = series([100, 101, 102, 103, 104, 105, 106]);
    expect(recentHigh([...ebay, ...tcg])?.cents).toBe(106);
  });
  it("does not depend on the order", () => {
    const s = series([100, 120, 110, 105, 115, 108, 112, 109]);
    expect(recentHigh([...s].reverse())).toEqual(recentHigh(s));
  });
});

describe("suggestSellTargets", () => {
  it("offers cost-based and step-above-now anchors, lowest first, for an item below its targets", () => {
    // cost 2,100,000, market 2,200,000
    const s = suggestSellTargets({
      avgCostCents: 2_100_000,
      marketCents: 2_200_000,
    });
    expect(asPairs(s)).toEqual([
      ["above10", 2_420_000],
      ["cost25", 2_630_000], // 2,625,000 rounds to 3 s.f.
      ["above25", 2_750_000],
      ["cost50", 3_150_000],
    ]);
  });
  it("leaves out targets the market has already passed", () => {
    // market 3,853,020 is far above cost +25% and +50%
    const s = suggestSellTargets({
      avgCostCents: 2_100_000,
      marketCents: 3_853_020,
    });
    expect(s.map((x) => x.key)).toEqual(["above10", "above25"]);
    for (const x of s) expect(x.cents).toBeGreaterThan(3_853_020 * 1.02);
  });
  it("offers the recent high when it is still above today's price", () => {
    const history = series([100, 130, 120, 110, 105, 108, 112, 100]); // high 130, now 100
    const s = suggestSellTargets({
      avgCostCents: null,
      marketCents: 100,
      history,
    });
    expect(s.find((x) => x.key === "high")).toEqual({
      key: "high",
      label: "7-day high",
      cents: 130,
    });
  });
  it("drops the high when today's price is at it", () => {
    const history = series([100, 101, 102, 103, 104, 105, 106]);
    const s = suggestSellTargets({
      avgCostCents: null,
      marketCents: 106,
      history,
    });
    expect(s.map((x) => x.key)).toEqual(["above10", "above25"]);
  });
  it("leaves out a near-duplicate, keeping the earlier preference", () => {
    // cost +25% = 1,250; 10% above now (1,100 * 1.1 = 1,210) is 3% away: kept. Make it 1% away.
    const s = suggestSellTargets({ avgCostCents: 1_000, marketCents: 1_135 });
    // 10% above now = 1,248.5 -> 1,250 duplicates cost +25% (1,250): cost +25% wins.
    expect(s.map((x) => x.key)).toEqual(["cost25", "above25", "cost50"]);
  });
  it("works without a cost (an item you hold none of)", () => {
    expect(
      suggestSellTargets({ avgCostCents: 0, marketCents: 10_000 }).map(
        (x) => x.key,
      ),
    ).toEqual(["above10", "above25"]);
    expect(
      suggestSellTargets({ avgCostCents: null, marketCents: 10_000 }),
    ).toHaveLength(2);
  });
  it("offers nothing without a market price", () => {
    expect(
      suggestSellTargets({ avgCostCents: 2_100_000, marketCents: null }),
    ).toEqual([]);
    expect(
      suggestSellTargets({ avgCostCents: 2_100_000, marketCents: 0 }),
    ).toEqual([]);
  });
  it("is sorted from nearest to furthest", () => {
    const s = suggestSellTargets({
      avgCostCents: 500_000,
      marketCents: 520_000,
      history: series([
        520_000, 700_000, 650_000, 600_000, 580_000, 560_000, 540_000,
      ]),
    });
    const prices = s.map((x) => x.cents);
    expect(prices).toEqual([...prices].sort((a, b) => a - b));
    expect(new Set(prices).size).toBe(prices.length);
  });
});
