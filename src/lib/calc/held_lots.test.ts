import { describe, expect, it } from "vitest";
import { computeHoldings, heldUnits } from "./holdings";
import { heldFor, lotsView } from "./held_lots";

const day = (n: number) => new Date(Date.UTC(2026, 0, 1) + n * 86_400_000);

function tx(
  type: "buy" | "sell",
  quantity: number,
  value: number,
  at: Date,
  over: { status?: "pending" | "received"; lotId?: string | null } = {},
) {
  return {
    type,
    quantity,
    finalValueCents: value,
    shippingCents: null,
    occurredAt: at,
    currency: "VND",
    lotId: over.lotId ?? null,
    status: over.status ?? ("received" as const),
  };
}

describe("heldUnits", () => {
  it("lists each purchase still held, oldest first, with what it carries", () => {
    const txs = [tx("buy", 2, 2_000, day(0)), tx("buy", 3, 4_500, day(10))];
    expect(heldUnits(txs)).toEqual([
      { qty: 2, cost: 2_000, boughtAt: day(0) },
      { qty: 3, cost: 4_500, boughtAt: day(10) },
    ]);
  });

  it("takes sold units from the oldest purchase first (FIFO), leaving the rest", () => {
    const txs = [
      tx("buy", 2, 2_000, day(0)),
      tx("buy", 3, 4_500, day(10)),
      tx("sell", 3, 6_000, day(20)),
    ];
    // The 2 oldest go, then 1 of the 3: that leaves 2 units carrying 2/3 of 4,500.
    expect(heldUnits(txs, "fifo")).toEqual([
      { qty: 2, cost: 3_000, boughtAt: day(10) },
    ]);
  });

  it("gives every unit the pool's average under the average method", () => {
    const txs = [
      tx("buy", 2, 2_000, day(0)),
      tx("buy", 3, 4_500, day(10)),
      tx("sell", 1, 2_000, day(20)),
    ];
    const lots = heldUnits(txs, "average");
    // 6,500 over 5 units = 1,300 each; one leaves, so 4 units carry 5,200.
    expect(lots.reduce((s, l) => s + l.qty, 0)).toBe(4);
    expect(lots.reduce((s, l) => s + l.cost, 0)).toBe(5_200);
    for (const l of lots) expect(Math.round(l.cost / l.qty)).toBe(1_300);
  });

  it("leaves out purchases that have not arrived, and sold-out purchases", () => {
    const txs = [
      tx("buy", 1, 1_000, day(0)),
      tx("sell", 1, 1_500, day(5)),
      tx("buy", 4, 8_000, day(6), { status: "pending" }),
      tx("buy", 2, 3_000, day(7)),
    ];
    expect(heldUnits(txs)).toEqual([{ qty: 2, cost: 3_000, boughtAt: day(7) }]);
  });

  it("adds up to the same units and cost as the holdings total", () => {
    const txs = [
      tx("buy", 5, 5_001, day(0)),
      tx("buy", 7, 9_999, day(3)),
      tx("sell", 4, 7_000, day(5)),
      tx("buy", 3, 4_444, day(9)),
      tx("sell", 6, 9_000, day(12)),
    ];
    for (const method of ["fifo", "average"] as const) {
      const lots = heldUnits(txs, method);
      const snap = computeHoldings(txs, method);
      expect(lots.reduce((s, l) => s + l.qty, 0)).toBe(snap.quantity);
      // Rounded average × units is within a rounding unit per unit of the pooled cost.
      const pooled = lots.reduce((s, l) => s + l.cost, 0);
      expect(
        Math.abs(pooled - snap.quantity * snap.avgCostCents),
      ).toBeLessThanOrEqual(snap.quantity);
    }
  });

  it("is empty with no transactions", () => {
    expect(heldUnits([])).toEqual([]);
  });

  it("refuses mixed currencies, as the holdings do", () => {
    expect(() =>
      heldUnits([
        tx("buy", 1, 1, day(0)),
        { ...tx("buy", 1, 1, day(1)), currency: "USD" },
      ]),
    ).toThrow();
  });
});

describe("lotsView", () => {
  const units = [
    { qty: 2, cost: 2_000, boughtAt: day(0) }, // 1,000 each
    { qty: 3, cost: 4_500, boughtAt: day(10) }, // 1,500 each
  ];
  const now = day(40);

  it("shows each batch with its cost, age and what it would gain", () => {
    const v = lotsView(units, 1_200, now, "fifo");
    expect(v).not.toBeNull();
    if (!v) return;
    expect(v.rows).toHaveLength(2);
    const [a, b] = v.rows;
    expect([a.qty, a.costTotal, a.costEach, a.ageDays]).toEqual([
      2, 2_000, 1_000, 40,
    ]);
    // 2 × 1,200 = 2,400 against 2,000 cost.
    expect(a.gain).toBe(400);
    expect(a.gainPct).toBeCloseTo(0.2, 10);
    expect([b.qty, b.costTotal, b.costEach, b.ageDays]).toEqual([
      3, 4_500, 1_500, 30,
    ]);
    // 3 × 1,200 = 3,600 against 4,500: under water.
    expect(b.gain).toBe(-900);
    expect(b.gainPct).toBeCloseTo(-0.2, 10);
    // The batch gains add up to the position's unrealized profit.
    expect(a.gain! + b.gain!).toBe(5 * 1_200 - 6_500);
  });

  it("totals units, average and oldest age, and the cheapest and dearest unit", () => {
    const v = lotsView(units, 1_200, now, "fifo")!;
    expect(v.units).toBe(5);
    // (2 × 40 + 3 × 30) / 5 = 34 days.
    expect(v.avgAgeDays).toBeCloseTo(34, 10);
    expect(v.oldestDays).toBe(40);
    expect(v.cheapestEach).toBe(1_000);
    expect(v.dearestEach).toBe(1_500);
  });

  it("marks the batch a sale draws on first, under FIFO only and only when there is a choice", () => {
    expect(
      lotsView(units, 1_200, now, "fifo")!.rows.map((r) => r.sellsNext),
    ).toEqual([true, false]);
    expect(
      lotsView(units, 1_200, now, "average")!.rows.map((r) => r.sellsNext),
    ).toEqual([false, false]);
    expect(lotsView([units[0]], 1_200, now, "fifo")!.rows[0].sellsNext).toBe(
      false,
    );
  });

  it("has no gains without a price to compare with", () => {
    for (const price of [null, 0]) {
      const v = lotsView(units, price, now, "fifo")!;
      for (const r of v.rows) {
        expect(r.gain).toBeNull();
        expect(r.gainPct).toBeNull();
      }
    }
  });

  it("is null when nothing is held", () => {
    expect(lotsView([], 1_000, now, "fifo")).toBeNull();
    expect(
      lotsView([{ qty: 0, cost: 0, boughtAt: day(0) }], 1_000, now, "fifo"),
    ).toBeNull();
  });

  it("merges purchases made the same day at the same cost each into one batch", () => {
    const minute = (n: number) => new Date(day(5).getTime() + n * 60_000);
    const v = lotsView(
      [
        { qty: 1, cost: 2_850, boughtAt: minute(0) },
        { qty: 1, cost: 2_850, boughtAt: minute(1) },
        { qty: 1, cost: 3_100, boughtAt: minute(2) }, // same day, dearer: its own batch
        { qty: 2, cost: 5_700, boughtAt: minute(3) }, // same day and 2,850 each: joins the first
        { qty: 1, cost: 2_850, boughtAt: day(9) }, // another day: its own batch
      ],
      3_000,
      day(40),
      "fifo",
    )!;
    expect(v.rows.map((r) => [r.qty, r.costEach])).toEqual([
      [4, 2_850],
      [1, 3_100],
      [1, 2_850],
    ]);
    expect(v.rows[0].costTotal).toBe(11_400);
    expect(v.rows[0].gain).toBe(4 * 3_000 - 11_400);
    expect(v.purchases).toBe(5);
    expect(v.units).toBe(6);
    expect(v.rows.map((r) => r.sellsNext)).toEqual([true, false, false]);
    // Merging changes how it reads, not what it adds up to.
    expect(v.rows.reduce((s, r) => s + (r.gain ?? 0), 0)).toBe(
      6 * 3_000 - (11_400 + 3_100 + 2_850),
    );
  });

  it("counts a single merged batch as no choice, so no sells-first mark", () => {
    const v = lotsView(
      [
        { qty: 1, cost: 100, boughtAt: day(1) },
        { qty: 1, cost: 100, boughtAt: day(1) },
      ],
      100,
      day(5),
      "fifo",
    )!;
    expect(v.rows).toHaveLength(1);
    expect(v.rows[0].sellsNext).toBe(false);
  });

  it("does not report a negative age for a purchase dated in the future", () => {
    const v = lotsView(
      [{ qty: 1, cost: 100, boughtAt: day(50) }],
      100,
      day(40),
      "fifo",
    )!;
    expect(v.rows[0].ageDays).toBe(0);
  });
});

describe("heldFor", () => {
  it("reads naturally at each scale", () => {
    expect(heldFor(0)).toBe("today");
    expect(heldFor(1)).toBe("1 day");
    expect(heldFor(41)).toBe("41 days");
    expect(heldFor(60)).toBe("2 months");
    expect(heldFor(200)).toBe("7 months");
    expect(heldFor(730)).toBe("2.0 years");
    expect(heldFor(520)).toBe("17 months");
  });
});
