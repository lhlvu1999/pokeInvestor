import { describe, expect, it } from "vitest";
import { chartFrame, groupTrades, markPosition } from "./price_chart_marks";

const at = (iso: string) => new Date(iso);

describe("groupTrades", () => {
  it("makes one mark per day and direction at the units' average price", () => {
    const marks = groupTrades([
      {
        type: "buy",
        quantity: 1,
        totalCents: 2_850,
        occurredAt: at("2025-10-13T01:00:00Z"),
      },
      {
        type: "buy",
        quantity: 3,
        totalCents: 8_550,
        occurredAt: at("2025-10-13T09:30:00Z"),
      },
      {
        type: "buy",
        quantity: 1,
        totalCents: 4_150,
        occurredAt: at("2026-06-07T04:00:00Z"),
      },
    ]);
    expect(marks).toHaveLength(2);
    expect(marks[0]).toMatchObject({ type: "buy", qty: 4, unitCents: 2_850 });
    expect(marks[0].at).toEqual(at("2025-10-13T01:00:00Z"));
    expect(marks[1]).toMatchObject({ type: "buy", qty: 1, unitCents: 4_150 });
  });

  it("averages different prices on one day by what was paid in all", () => {
    const [m] = groupTrades([
      {
        type: "buy",
        quantity: 1,
        totalCents: 1_000,
        occurredAt: at("2026-01-02T00:00:00Z"),
      },
      {
        type: "buy",
        quantity: 3,
        totalCents: 4_000,
        occurredAt: at("2026-01-02T12:00:00Z"),
      },
    ]);
    // 5,000 for 4 units.
    expect(m).toMatchObject({ qty: 4, unitCents: 1_250 });
  });

  it("keeps a buy and a sell on the same day as two marks, the buy first", () => {
    const marks = groupTrades([
      {
        type: "sell",
        quantity: 1,
        totalCents: 3_000,
        occurredAt: at("2026-01-02T10:00:00Z"),
      },
      {
        type: "buy",
        quantity: 2,
        totalCents: 4_000,
        occurredAt: at("2026-01-02T10:00:00Z"),
      },
    ]);
    expect(marks.map((m) => m.type)).toEqual(["buy", "sell"]);
  });

  it("leaves out gifts, losses and opened packs, and anything with no price", () => {
    const marks = groupTrades([
      {
        type: "sell",
        quantity: 1,
        totalCents: 0,
        occurredAt: at("2026-01-02T00:00:00Z"),
        exitReason: "gifted",
      },
      {
        type: "sell",
        quantity: 1,
        totalCents: 500,
        occurredAt: at("2026-01-03T00:00:00Z"),
        exitReason: "opened",
      },
      {
        type: "buy",
        quantity: 1,
        totalCents: 0,
        occurredAt: at("2026-01-04T00:00:00Z"),
      },
      {
        type: "buy",
        quantity: 0,
        totalCents: 100,
        occurredAt: at("2026-01-05T00:00:00Z"),
      },
      {
        type: "sell",
        quantity: 1,
        totalCents: 900,
        occurredAt: at("2026-01-06T00:00:00Z"),
        exitReason: null,
      },
      {
        type: "sell",
        quantity: 1,
        totalCents: 800,
        occurredAt: at("2026-01-07T00:00:00Z"),
        exitReason: "sold",
      },
    ]);
    expect(marks.map((m) => [m.type, m.unitCents])).toEqual([
      ["sell", 900],
      ["sell", 800],
    ]);
  });

  it("is empty with no trades and sorts oldest first whatever the input order", () => {
    expect(groupTrades([])).toEqual([]);
    const marks = groupTrades([
      {
        type: "buy",
        quantity: 1,
        totalCents: 100,
        occurredAt: at("2026-03-01T00:00:00Z"),
      },
      {
        type: "buy",
        quantity: 1,
        totalCents: 100,
        occurredAt: at("2026-01-01T00:00:00Z"),
      },
    ]);
    expect(marks.map((m) => m.at.toISOString().slice(0, 10))).toEqual([
      "2026-01-01",
      "2026-03-01",
    ]);
  });
});

describe("chartFrame", () => {
  const prices = [
    { fetchedAt: at("2026-02-01T00:00:00Z"), priceCents: 1_000 },
    { fetchedAt: at("2026-03-01T00:00:00Z"), priceCents: 2_000 },
  ];

  it("pads the price range by 10% and spans the price dates when there is nothing else", () => {
    const f = chartFrame(prices, [], null)!;
    expect(f.lo).toBeCloseTo(900, 10);
    expect(f.hi).toBeCloseTo(2_100, 10);
    expect(f.t0).toBe(at("2026-02-01T00:00:00Z").getTime());
    expect(f.t1).toBe(at("2026-03-01T00:00:00Z").getTime());
  });

  it("stretches the value axis to hold a mark and the cost level, rather than dropping them", () => {
    const f = chartFrame(
      prices,
      [
        {
          at: at("2026-02-10T00:00:00Z"),
          type: "buy",
          qty: 1,
          unitCents: 3_000,
        },
      ],
      500,
    )!;
    // Everything from 500 to 3,000, padded by a tenth of that span.
    expect(f.lo).toBeCloseTo(500 - 250, 10);
    expect(f.hi).toBeCloseTo(3_000 + 250, 10);
  });

  it("keeps the time axis on the price line even when a purchase is much earlier", () => {
    const f = chartFrame(
      prices,
      [
        {
          at: at("2025-10-13T00:00:00Z"),
          type: "buy",
          qty: 1,
          unitCents: 1_500,
        },
      ],
      null,
    )!;
    expect(f.t0).toBe(at("2026-02-01T00:00:00Z").getTime());
    expect(f.t1).toBe(at("2026-03-01T00:00:00Z").getTime());
  });

  it("ignores a cost level of zero or none", () => {
    expect(chartFrame(prices, [], 0)).toEqual(chartFrame(prices, [], null));
  });

  it("copes with every value being the same", () => {
    const f = chartFrame(
      [
        { fetchedAt: at("2026-02-01T00:00:00Z"), priceCents: 1_000 },
        { fetchedAt: at("2026-02-02T00:00:00Z"), priceCents: 1_000 },
      ],
      [],
      1_000,
    )!;
    expect(f.hi).toBeGreaterThan(f.lo);
  });

  it("is null with no prices", () => {
    expect(chartFrame([], [], 500)).toBeNull();
  });
});

describe("markPosition", () => {
  const t0 = Date.UTC(2026, 1, 1);
  const t1 = Date.UTC(2026, 2, 1);

  it("places a trade within the prices by its share of the span", () => {
    expect(markPosition(t0, t0, t1)).toEqual({ frac: 0, outside: null });
    expect(markPosition(t1, t0, t1)).toEqual({ frac: 1, outside: null });
    const mid = markPosition((t0 + t1) / 2, t0, t1);
    expect(mid.frac).toBeCloseTo(0.5, 10);
    expect(mid.outside).toBeNull();
  });

  it("pins a trade before the first price to the left end, and after the last to the right", () => {
    expect(markPosition(t0 - 1, t0, t1)).toEqual({
      frac: 0,
      outside: "before",
    });
    expect(markPosition(t1 + 1, t0, t1)).toEqual({ frac: 1, outside: "after" });
  });

  it("centres a trade when the prices all share one moment", () => {
    expect(markPosition(t0, t0, t0)).toEqual({ frac: 0.5, outside: null });
  });
});
