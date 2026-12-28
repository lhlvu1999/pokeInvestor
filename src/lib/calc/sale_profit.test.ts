import { describe, expect, it } from "vitest";
import { computeHoldings, saleCosts } from "./holdings";
import { marginText, saleProfit, zeroCostSale } from "./sale_profit";

const d = (iso: string) => new Date(iso);
let n = 0;
const tx = (
  type: "buy" | "sell",
  quantity: number,
  cents: number,
  at: string,
  over: Record<string, unknown> = {},
) => ({
  id: `t${++n}`,
  type,
  quantity,
  finalValueCents: cents,
  occurredAt: d(at),
  currency: "VND",
  lotId: null,
  status: "received" as const,
  shippingCents: null,
  ...over,
});

describe("saleCosts", () => {
  // 2 at 1,000 each (1 Jan), 2 at 1,500 each (1 Feb); then three sales.
  const history = () => {
    n = 0;
    return [
      tx("buy", 2, 2000, "2026-01-01T00:00:00Z"),
      tx("buy", 2, 3000, "2026-02-01T00:00:00Z"),
      tx("sell", 1, 1800, "2026-03-01T00:00:00Z"),
      tx("sell", 2, 4000, "2026-03-02T00:00:00Z"),
      tx("sell", 1, 0, "2026-03-03T00:00:00Z"), // a loss: nothing received
    ];
  };

  it("FIFO: each sale carries the cost of the oldest units", () => {
    const txs = history();
    const costs = saleCosts(txs, "fifo");
    expect(costs.get(txs[2].id)).toBe(1000); // the first unit
    expect(costs.get(txs[3].id)).toBe(1000 + 1500); // the last of the first buy and one of the second
    expect(costs.get(txs[4].id)).toBe(1500);
  });
  it("average: every unit carries the pool's average at the time", () => {
    const txs = history();
    const costs = saleCosts(txs, "average");
    expect(costs.get(txs[2].id)).toBe(1250); // pool 5000 / 4 units
    expect(costs.get(txs[3].id)).toBe(2500); // 3 units left, 3750 -> 1250 each, two units
    expect(costs.get(txs[4].id)).toBe(1250);
  });
  it.each(["fifo", "average"] as const)(
    "%s: the sales' profits add up to the item's realized profit",
    (method) => {
      const txs = history();
      const costs = saleCosts(txs, method);
      const sum = txs
        .filter((t) => t.type === "sell")
        .reduce((s, t) => s + saleProfit(t.finalValueCents, costs.get(t.id) as number).profit, 0);
      expect(sum).toBe(computeHoldings(txs, method).realizedProfitCents);
    },
  );
  it("a write-off's cost is what was lost", () => {
    const txs = history();
    const costs = saleCosts(txs, "fifo");
    expect(saleProfit(0, costs.get(txs[4].id) as number).profit).toBe(-1500);
  });
  it("does not depend on the order the rows come in", () => {
    const txs = history();
    const shuffled = [txs[4], txs[1], txs[3], txs[0], txs[2]];
    expect([...saleCosts(shuffled, "fifo")].sort()).toEqual([...saleCosts(txs, "fifo")].sort());
  });
  it("has nothing for purchases or an empty history", () => {
    expect(saleCosts([], "fifo").size).toBe(0);
    n = 0;
    const onlyBuys = [tx("buy", 1, 100, "2026-01-01T00:00:00Z")];
    expect(saleCosts(onlyBuys, "fifo").size).toBe(0);
  });
  it("refuses a history across two currencies, as holdings does", () => {
    n = 0;
    const mixed = [tx("buy", 1, 100, "2026-01-01T00:00:00Z"), tx("buy", 1, 100, "2026-01-02T00:00:00Z", { currency: "USD" })];
    expect(() => saleCosts(mixed, "fifo")).toThrow();
  });
  it("a lot-specific sale takes only its own lot's units", () => {
    n = 0;
    const txs = [
      tx("buy", 1, 1000, "2026-01-01T00:00:00Z", { lotId: "a" }),
      tx("buy", 1, 5000, "2026-01-02T00:00:00Z", { lotId: "b" }),
      tx("sell", 1, 6000, "2026-02-01T00:00:00Z", { lotId: "b" }),
    ];
    expect(saleCosts(txs, "fifo").get(txs[2].id)).toBe(5000);
  });
});

describe("saleProfit and marginText", () => {
  it("is value less cost, over cost", () => {
    expect(saleProfit(3000, 2100)).toEqual({ cost: 2100, profit: 900, margin: 900 / 2100 });
    expect(saleProfit(1000, 2100).profit).toBe(-1100);
  });
  it("has no margin for units that cost nothing", () => {
    expect(saleProfit(500, 0)).toEqual({ cost: 0, profit: 500, margin: null });
  });
  it("writes the margin with its sign", () => {
    expect(marginText(0.4286)).toBe("+42.9%");
    expect(marginText(-0.5238)).toBe("−52.4%");
    expect(marginText(0)).toBe("0.0%");
    expect(marginText(null)).toBe("");
    expect(marginText(Number.NaN)).toBe("");
  });
});

describe("zeroCostSale", () => {
  it("is a sale that brought something in for units that cost nothing", () => {
    expect(zeroCostSale(1_800_000, 0)).toBe(true);
  });
  it("is not a normal sale, a write-off of a free unit, or nothing for nothing", () => {
    expect(zeroCostSale(1_800_000, 1_000_000)).toBe(false);
    expect(zeroCostSale(0, 0)).toBe(false);
    expect(zeroCostSale(0, 500)).toBe(false);
  });
});
