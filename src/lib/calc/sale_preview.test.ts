import { describe, expect, it } from "vitest";
import { computeHoldings, openLots } from "./holdings";
import { isAfterLatest, previewSale } from "./sale_preview";

const d = (iso: string) => new Date(iso);
const buy = (qty: number, cents: number, at: string, over: Record<string, unknown> = {}) => ({
  type: "buy" as const,
  quantity: qty,
  finalValueCents: cents,
  occurredAt: d(at),
  currency: "VND",
  lotId: null,
  status: "received" as const,
  shippingCents: null,
  ...over,
});
const sell = (qty: number, cents: number, at: string) => ({
  type: "sell" as const,
  quantity: qty,
  finalValueCents: cents,
  occurredAt: d(at),
  currency: "VND",
  lotId: null,
  status: "received" as const,
  shippingCents: null,
});

// 2 units at 1,000 each, then 2 more at 1,500 each.
const history = [buy(2, 2000, "2026-01-01T00:00:00Z"), buy(2, 3000, "2026-02-01T00:00:00Z")];

describe("openLots", () => {
  it("is the inventory a sale would draw on, oldest first", () => {
    expect(openLots(history, "fifo")).toEqual([
      { qty: 2, cost: 2000, lotId: null },
      { qty: 2, cost: 3000, lotId: null },
    ]);
  });
  it("leaves out what was already sold and what has not arrived", () => {
    const lots = openLots(
      [...history, sell(3, 5000, "2026-03-01T00:00:00Z"), buy(5, 9999, "2026-03-02T00:00:00Z", { status: "pending" })],
      "fifo",
    );
    expect(lots).toEqual([{ qty: 1, cost: 1500, lotId: null }]);
  });
  it("is empty with nothing held", () => {
    expect(openLots([], "fifo")).toEqual([]);
    expect(openLots([buy(1, 100, "2026-01-01T00:00:00Z"), sell(1, 200, "2026-01-02T00:00:00Z")], "fifo")).toEqual([]);
  });
});

describe("previewSale", () => {
  const lots = openLots(history, "fifo");
  it("under FIFO the oldest units leave first", () => {
    expect(previewSale(lots, 2, 4000, "fifo")).toEqual({ cost: 2000, profit: 2000, margin: 1, left: 2 });
    expect(previewSale(lots, 3, 5000, "fifo")).toMatchObject({ cost: 3500, profit: 1500, left: 1 });
  });
  it("under the average method every unit carries the average", () => {
    const avg = openLots(history, "average");
    expect(previewSale(avg, 2, 4000, "average")).toMatchObject({ cost: 2500, profit: 1500, left: 2 });
  });
  it("shows a loss and a write-off as a negative profit", () => {
    expect(previewSale(lots, 1, 400, "fifo")).toMatchObject({ cost: 1000, profit: -600 });
    expect(previewSale(lots, 1, 0, "fifo")).toMatchObject({ profit: -1000, margin: -1 });
  });
  it("does not change the inventory it was given", () => {
    const before = JSON.stringify(lots);
    previewSale(lots, 3, 5000, "fifo");
    expect(JSON.stringify(lots)).toBe(before);
  });
  it("has no margin for units that cost nothing", () => {
    const free = [{ qty: 2, cost: 0, lotId: null }];
    expect(previewSale(free, 1, 500, "fifo")).toMatchObject({ profit: 500, margin: null });
  });
  it("is null for more units than are held, a bad quantity, or a bad amount", () => {
    expect(previewSale(lots, 5, 1000, "fifo")).toBeNull();
    expect(previewSale(lots, 0, 1000, "fifo")).toBeNull();
    expect(previewSale(lots, 1.5, 1000, "fifo")).toBeNull();
    expect(previewSale(lots, 1, null, "fifo")).toBeNull();
    expect(previewSale(lots, 1, -5, "fifo")).toBeNull();
    expect(previewSale([], 1, 1000, "fifo")).toBeNull();
  });
});

describe("previewSale matches what saving the sale records", () => {
  const cases: Array<["fifo" | "average", number, number]> = [
    ["fifo", 1, 1800],
    ["fifo", 3, 6000],
    ["fifo", 4, 7000],
    ["average", 1, 1800],
    ["average", 3, 6000],
    ["average", 4, 7000],
  ];
  it.each(cases)("%s, selling %i for %i", (method, qty, value) => {
    const before = computeHoldings(history, method);
    const after = computeHoldings([...history, sell(qty, value, "2026-04-01T00:00:00Z")], method);
    const preview = previewSale(openLots(history, method), qty, value, method);
    expect(preview?.profit).toBe(after.realizedProfitCents - before.realizedProfitCents);
    expect(preview?.left).toBe(after.quantity);
  });
});

describe("isAfterLatest", () => {
  const T = Date.UTC(2026, 10, 30, 12, 0);
  it("is true for a sale after everything recorded, and for an item with nothing", () => {
    expect(isAfterLatest(T + 60_000, T)).toBe(true);
    expect(isAfterLatest(T, null)).toBe(true);
  });
  it("counts an entry at exactly the same time as after (it is replayed later)", () => {
    expect(isAfterLatest(T, T)).toBe(true);
  });
  it("is false for a sale dated before the latest entry", () => {
    expect(isAfterLatest(T - 1, T)).toBe(false);
  });
  it("is false when the date box is empty or unreadable", () => {
    expect(isAfterLatest(Number.NaN, T)).toBe(false);
    expect(isAfterLatest(Number.NaN, null)).toBe(false);
  });
});

describe("why a back-dated sale cannot be previewed from today's inventory", () => {
  // buy A (100) 1 Jan, buy B (300) 1 Jun, sell one 1 Jul, then log a sale dated 1 Feb for 200.
  const txs = [
    buy(1, 100, "2026-01-01T00:00:00Z"),
    buy(1, 300, "2026-06-01T00:00:00Z"),
    sell(1, 250, "2026-07-01T00:00:00Z"),
  ];
  it("the units it draws on, and so its cost and profit, are the ones held on its date", () => {
    // Preview from today's inventory: only B is left (300), so a loss of 100.
    const today = previewSale(openLots(txs, "fifo"), 1, 200, "fifo");
    expect(today).toMatchObject({ cost: 300, profit: -100 });
    // Saved on 1 Feb it draws on A (100): the history up to that sale realizes +100.
    const onItsDate = computeHoldings(
      [buy(1, 100, "2026-01-01T00:00:00Z"), sell(1, 200, "2026-02-01T00:00:00Z")],
      "fifo",
    );
    expect(onItsDate.realizedProfitCents).toBe(100);
    expect(onItsDate.realizedProfitCents).not.toBe(today?.profit);
  });
  it("is told apart from a sale dated after the latest entry, which the preview does handle", () => {
    const lastMs = Date.parse("2026-07-01T00:00:00Z");
    expect(isAfterLatest(Date.parse("2026-02-01T00:00:00Z"), lastMs)).toBe(false);
    expect(isAfterLatest(Date.parse("2026-11-30T00:00:00Z"), lastMs)).toBe(true);
  });
});
