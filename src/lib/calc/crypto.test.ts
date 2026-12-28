import { describe, expect, it } from "vitest";
import {
  computePosition,
  formatQuantity,
  formatUsdPrice,
  gapToTarget,
  targetReached,
  valuePosition,
  type CryptoTx,
} from "./crypto";

const buy = (quantity: number, dollars: number, occurredOn = "2026-01-01"): CryptoTx => ({
  type: "buy",
  quantity,
  totalCents: Math.round(dollars * 100),
  occurredOn,
});
const sell = (quantity: number, dollars: number, occurredOn = "2026-02-01"): CryptoTx => ({
  type: "sell",
  quantity,
  totalCents: Math.round(dollars * 100),
  occurredOn,
});

describe("computePosition", () => {
  it("is empty with no transactions", () => {
    expect(computePosition([])).toMatchObject({ quantity: 0, costCents: 0, realizedCents: 0 });
  });

  it("adds up buys at their total cost", () => {
    const p = computePosition([buy(1, 100), buy(1, 300)]);
    expect(p.quantity).toBe(2);
    expect(p.costCents).toBe(40_000);
    expect(p.boughtCents).toBe(40_000);
  });

  it("books a sale against the average cost", () => {
    // avg cost $200/coin; selling 1 for $250 makes $50.
    const p = computePosition([buy(1, 100), buy(1, 300), sell(1, 250)]);
    expect(p.quantity).toBe(1);
    expect(p.costCents).toBeCloseTo(20_000);
    expect(p.realizedCents).toBeCloseTo(5_000);
    expect(p.soldCents).toBe(25_000);
  });

  it("books a loss as negative", () => {
    const p = computePosition([buy(2, 200), sell(1, 60)]);
    expect(p.realizedCents).toBeCloseTo(-4_000);
  });

  it("closes the position cleanly when everything is sold", () => {
    const p = computePosition([buy(0.1, 10), buy(0.2, 20), sell(0.3, 45)]);
    expect(p.quantity).toBe(0);
    expect(p.costCents).toBe(0);
    expect(p.realizedCents).toBeCloseTo(1_500);
  });

  it("orders by date, not by the order given", () => {
    const p = computePosition([sell(1, 150, "2026-03-01"), buy(1, 100, "2026-01-01")]);
    expect(p.quantity).toBe(0);
    expect(p.realizedCents).toBeCloseTo(5_000);
    expect(p.oversold).toBe(false);
  });

  it("counts same-day buys before sells", () => {
    const p = computePosition([sell(1, 120, "2026-01-05"), buy(1, 100, "2026-01-05")]);
    expect(p.oversold).toBe(false);
    expect(p.realizedCents).toBeCloseTo(2_000);
  });

  it("flags selling more than held and only counts the held part", () => {
    // Held 1, "sold" 2 for $300: only half of the proceeds belong to coins we had.
    const p = computePosition([buy(1, 100), sell(2, 300)]);
    expect(p.oversold).toBe(true);
    expect(p.quantity).toBe(0);
    expect(p.realizedCents).toBeCloseTo(5_000);
  });

  it("ignores a sale when nothing is held", () => {
    const p = computePosition([sell(1, 100)]);
    expect(p.oversold).toBe(true);
    expect(p.realizedCents).toBe(0);
    expect(p.soldCents).toBe(0);
  });
});

describe("valuePosition", () => {
  const held = computePosition([buy(2, 100)]);

  it("values at the price and works out profit and return", () => {
    const v = valuePosition(held, 75);
    expect(v.valueCents).toBeCloseTo(15_000);
    expect(v.unrealizedCents).toBeCloseTo(5_000);
    expect(v.returnPct).toBeCloseTo(0.5);
    expect(v.avgCostUsd).toBeCloseTo(50);
  });

  it("has no value without a price, but still knows the average cost", () => {
    const v = valuePosition(held, null);
    expect(v.valueCents).toBeNull();
    expect(v.unrealizedCents).toBeNull();
    expect(v.avgCostUsd).toBeCloseTo(50);
  });

  it("has no average cost or return for a closed position", () => {
    const closed = computePosition([buy(1, 10), sell(1, 20)]);
    const v = valuePosition(closed, 5);
    expect(v.avgCostUsd).toBeNull();
    expect(v.returnPct).toBeNull();
    expect(v.valueCents).toBe(0);
  });
});

describe("targets", () => {
  it("below: at or under the target", () => {
    expect(targetReached("below", 100, 100)).toBe(true);
    expect(targetReached("below", 100, 99.99)).toBe(true);
    expect(targetReached("below", 100, 100.01)).toBe(false);
  });
  it("above: at or over the target", () => {
    expect(targetReached("above", 100, 100)).toBe(true);
    expect(targetReached("above", 100, 99.99)).toBe(false);
  });
  it("gap is a fraction of the target", () => {
    expect(gapToTarget(100, 105)).toBeCloseTo(0.05);
    expect(gapToTarget(0, 5)).toBeNull();
  });
});

describe("formatting", () => {
  it("shows enough digits for small prices", () => {
    expect(formatUsdPrice(64210.5)).toBe("$64,210.50");
    expect(formatUsdPrice(0.4821)).toBe("$0.4821");
    expect(formatUsdPrice(0.00001234)).toBe("$0.00001234");
  });
  it("trims quantities", () => {
    expect(formatQuantity(0.5)).toBe("0.5");
    expect(formatQuantity(1250)).toBe("1,250");
    expect(formatQuantity(0.123456789)).toBe("0.12345679");
  });
});
