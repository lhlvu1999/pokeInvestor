import { describe, expect, it } from "vitest";
import { historyTotals, type TotalsRow } from "./history_totals";

const row = (over: Partial<TotalsRow> = {}): TotalsRow => ({
  type: "buy",
  quantity: 1,
  finalValueCents: 100,
  currency: "VND",
  exitReason: null,
  cost: null,
  ...over,
});

describe("historyTotals", () => {
  it("is empty for no lines", () => {
    expect(historyTotals([])).toEqual([]);
  });

  it("adds up purchases: lines, units and what they cost", () => {
    const [t] = historyTotals([
      row({ quantity: 2, finalValueCents: 300 }),
      row({ quantity: 5, finalValueCents: 700 }),
    ]);
    expect(t.bought).toEqual({ lines: 2, units: 7, amount: 1000 });
    expect(t.sold.lines).toBe(0);
    expect(t.lines).toBe(2);
  });

  it("adds up sales with what the units cost and the profit on them", () => {
    const [t] = historyTotals([
      row({ type: "sell", quantity: 2, finalValueCents: 500, cost: 300 }),
      row({ type: "sell", quantity: 1, finalValueCents: 100, cost: 150 }),
    ]);
    expect(t.sold).toEqual({
      lines: 2,
      units: 3,
      amount: 600,
      cost: 450,
      profit: 150,
      unknownCost: 0,
    });
  });

  it("leaves a sale of unknown cost out of cost and profit, and counts it", () => {
    const [t] = historyTotals([
      row({ type: "sell", finalValueCents: 500, cost: 300 }),
      row({ type: "sell", finalValueCents: 900, cost: null }),
    ]);
    expect(t.sold.amount).toBe(1400);
    expect(t.sold.cost).toBe(300);
    expect(t.sold.profit).toBe(200);
    expect(t.sold.unknownCost).toBe(1);
  });

  it("keeps gifts, losses and opened packs apart from sales", () => {
    const [t] = historyTotals([
      row({ type: "sell", finalValueCents: 500, cost: 300 }),
      row({
        type: "sell",
        quantity: 2,
        finalValueCents: 0,
        cost: 200,
        exitReason: "gifted",
      }),
      row({
        type: "sell",
        finalValueCents: 80,
        cost: 100,
        exitReason: "opened",
      }),
      row({ type: "sell", finalValueCents: 0, cost: 100, exitReason: "lost" }),
    ]);
    expect(t.sold.lines).toBe(1);
    expect(t.exits).toEqual({ lines: 3, units: 4, amount: 80, cost: 400 });
    expect(t.lines).toBe(4);
  });

  it("adds each currency up on its own, the busiest first", () => {
    const out = historyTotals([
      row({ currency: "USD", finalValueCents: 50 }),
      row({ currency: "VND", finalValueCents: 1000 }),
      row({ currency: "VND", finalValueCents: 2000 }),
    ]);
    expect(out.map((t) => [t.currency, t.bought.amount])).toEqual([
      ["VND", 3000],
      ["USD", 50],
    ]);
  });

  it("breaks a tie on lines by currency code", () => {
    const out = historyTotals([
      row({ currency: "VND" }),
      row({ currency: "USD" }),
    ]);
    expect(out.map((t) => t.currency)).toEqual(["USD", "VND"]);
  });

  it("does not change what it is given", () => {
    const input = [row(), row({ type: "sell", cost: 10 })];
    const before = JSON.stringify(input);
    historyTotals(input);
    expect(JSON.stringify(input)).toBe(before);
  });
});
