import { describe, expect, it } from "vitest";
import {
  STALE_ITEM_DAYS,
  isStalePrice,
  priceAgeDays,
  staleAgeShort,
  staleAgeText,
  staleHoldings,
} from "./stale_prices";

const NOW = new Date("2026-11-30T12:00:00Z");
const daysAgo = (d: number, extraHours = 0) =>
  new Date(NOW.getTime() - d * 86_400_000 - extraHours * 3_600_000);

describe("priceAgeDays", () => {
  it("counts whole days", () => {
    expect(priceAgeDays(daysAgo(0), NOW)).toBe(0);
    expect(priceAgeDays(daysAgo(3, 23), NOW)).toBe(3);
    expect(priceAgeDays(daysAgo(84), NOW)).toBe(84);
  });
  it("is never negative", () => {
    expect(priceAgeDays(new Date(NOW.getTime() + 5 * 3_600_000), NOW)).toBe(0);
  });
});

describe("isStalePrice", () => {
  it("is stale from a week old", () => {
    expect(isStalePrice(daysAgo(STALE_ITEM_DAYS - 1, 23), NOW)).toBe(false);
    expect(isStalePrice(daysAgo(STALE_ITEM_DAYS), NOW)).toBe(true);
    expect(isStalePrice(daysAgo(84), NOW)).toBe(true);
  });
  it("is not stale when there is no price: that is unpriced", () => {
    expect(isStalePrice(null, NOW)).toBe(false);
    expect(isStalePrice(undefined, NOW)).toBe(false);
  });
});

describe("staleAgeText and staleAgeShort", () => {
  it("reads in days, weeks and months", () => {
    expect(staleAgeText(9)).toBe("9 days old");
    expect(staleAgeText(14)).toBe("2 weeks old");
    expect(staleAgeText(59)).toBe("8 weeks old");
    expect(staleAgeText(84)).toBe("2 months old");
    expect(staleAgeShort(9)).toBe("9d");
    expect(staleAgeShort(21)).toBe("3w");
    expect(staleAgeShort(84)).toBe("2mo");
  });
});

describe("staleHoldings", () => {
  const row = (itemId: string, over: Record<string, unknown> = {}) => ({
    itemId,
    name: itemId,
    held: 1,
    priceAt: daysAgo(1),
    value: 100,
    ...over,
  });
  it("lists held items with an old price, oldest first", () => {
    const out = staleHoldings(
      [
        row("fresh"),
        row("a", { priceAt: daysAgo(30) }),
        row("b", { priceAt: daysAgo(84) }),
        row("c", { priceAt: daysAgo(9) }),
      ],
      NOW,
    );
    expect(out.map((r) => [r.itemId, r.ageDays])).toEqual([
      ["b", 84],
      ["a", 30],
      ["c", 9],
    ]);
  });
  it("puts the item with more value at stake first when ages tie", () => {
    const out = staleHoldings(
      [
        row("small", { priceAt: daysAgo(40), value: 10 }),
        row("big", { priceAt: daysAgo(40), value: 5000 }),
      ],
      NOW,
    );
    expect(out.map((r) => r.itemId)).toEqual(["big", "small"]);
  });
  it("leaves out items not held and items with no price", () => {
    const out = staleHoldings(
      [
        row("sold", { held: 0, priceAt: daysAgo(90) }),
        row("unpriced", { priceAt: null }),
        row("old", { priceAt: daysAgo(90) }),
      ],
      NOW,
    );
    expect(out.map((r) => r.itemId)).toEqual(["old"]);
  });
  it("is empty when every price is recent", () => {
    expect(staleHoldings([row("a"), row("b", { priceAt: daysAgo(6) })], NOW)).toEqual([]);
  });
});

describe("a slab valued at a typed sale", () => {
  const row = (over: Record<string, unknown> = {}) => ({
    itemId: "slab",
    name: "slab",
    held: 1,
    priceAt: daysAgo(40),
    value: 100,
    ...over,
  });
  it("is not listed as having a stuck price: it is not refreshed on purpose", () => {
    expect(staleHoldings([row({ valuedAtSale: true })], NOW)).toEqual([]);
  });
  it("is listed again once it goes back to the ask", () => {
    expect(staleHoldings([row({ valuedAtSale: false })], NOW).map((r) => r.itemId)).toEqual(["slab"]);
    expect(staleHoldings([row()], NOW)).toHaveLength(1);
  });
});
