import { describe, expect, it } from "vitest";
import { netWorth, shareLabel } from "./net_worth";

describe("netWorth", () => {
  it("adds the parts, and their profits add up to the total's", () => {
    const n = netWorth({ cards: { value: 1500, cost: 1000 }, crypto: { value: 500, cost: 800 } });
    expect(n.total).toMatchObject({ value: 2000, cost: 1800, profit: 200 });
    expect(n.parts.cards.profit + n.parts.crypto.profit).toBe(n.total.profit);
    expect(n.total.profitPct).toBeCloseTo(200 / 1800);
    expect(n.parts.cards.share).toBeCloseTo(0.75);
    expect(n.parts.crypto).toMatchObject({ profit: -300, share: 0.25 });
  });

  it("has no percentage when nothing was paid, and no share of nothing", () => {
    const n = netWorth({ cards: { value: 0, cost: 0 }, crypto: { value: 0, cost: 0 } });
    expect(n.total.profitPct).toBeNull();
    expect(n.parts.cards.share).toBe(0);
  });
});

describe("shareLabel", () => {
  it("rounds, but never hides a small part or claims all of it", () => {
    expect(shareLabel(0.478)).toBe("48%");
    expect(shareLabel(0.001)).toBe("<1%");
    expect(shareLabel(0.999)).toBe(">99%");
    expect(shareLabel(0)).toBe("0%");
    expect(shareLabel(1)).toBe("100%");
  });
});
