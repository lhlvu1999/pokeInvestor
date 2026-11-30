import { describe, expect, it } from "vitest";
import {
  computePortfolioSnapshots,
  chartSnapshotDates,
  weeklySnapshotDates,
} from "./portfolio_value";

const d = (iso: string) => new Date(iso);

const buy = (opts: {
  qty: number;
  cents: number;
  at: string;
  currency?: string;
  status?: "received" | "pending";
}) => ({
  type: "buy" as const,
  quantity: opts.qty,
  finalValueCents: opts.cents,
  occurredAt: d(opts.at),
  currency: opts.currency ?? "USD",
  lotId: null,
  status: opts.status ?? ("received" as const),
  shippingCents: null,
});

const sell = (opts: {
  qty: number;
  cents: number;
  at: string;
  currency?: string;
}) => ({
  type: "sell" as const,
  quantity: opts.qty,
  finalValueCents: opts.cents,
  occurredAt: d(opts.at),
  currency: opts.currency ?? "USD",
  lotId: null,
  status: "received" as const,
  shippingCents: null,
});

const price = (opts: { cents: number; at: string; currency?: string }) => ({
  priceCents: opts.cents,
  currency: opts.currency ?? "USD",
  fetchedAt: d(opts.at),
});

describe("computePortfolioSnapshots", () => {
  it("returns one bucket per currency held at the snapshot date", () => {
    const dates = [d("2026-06-01T00:00:00Z")];
    const txs = new Map([
      ["a", [buy({ qty: 2, cents: 20_000, at: "2026-01-01T00:00:00Z" })]],
      [
        "b",
        [
          buy({
            qty: 1,
            cents: 500_000,
            at: "2026-02-01T00:00:00Z",
            currency: "VND",
          }),
        ],
      ],
    ]);
    const currencies = new Map([
      ["a", "USD"],
      ["b", "VND"],
    ]);
    const [snap] = computePortfolioSnapshots(dates, txs, new Map(), currencies);
    expect(snap.buckets).toHaveLength(2);
    expect(snap.itemsHeld).toBe(2);
    const usd = snap.buckets.find((b) => b.currency === "USD")!;
    expect(usd.costBasis).toBe(20_000);
    expect(usd.marketValue).toBeNull(); // no price data
    const vnd = snap.buckets.find((b) => b.currency === "VND")!;
    expect(vnd.costBasis).toBe(500_000);
  });

  it("ignores items with no transactions on/before the snapshot date", () => {
    const dates = [d("2026-01-10T00:00:00Z")];
    const txs = new Map([
      ["future", [buy({ qty: 1, cents: 10_000, at: "2026-06-01T00:00:00Z" })]],
    ]);
    const [snap] = computePortfolioSnapshots(
      dates,
      txs,
      new Map(),
      new Map([["future", "USD"]]),
    );
    expect(snap.buckets).toHaveLength(0);
    expect(snap.itemsHeld).toBe(0);
  });

  it("uses the latest market price on/before the snapshot for marketValue", () => {
    const dates = [d("2026-03-15T00:00:00Z"), d("2026-06-15T00:00:00Z")];
    const txs = new Map([
      ["a", [buy({ qty: 2, cents: 20_000, at: "2026-01-01T00:00:00Z" })]],
    ]);
    const prices = new Map([
      [
        "a",
        [
          price({ cents: 12_000, at: "2026-02-01T00:00:00Z" }),
          price({ cents: 15_000, at: "2026-05-01T00:00:00Z" }),
          price({ cents: 20_000, at: "2026-07-01T00:00:00Z" }), // after snap 2
        ],
      ],
    ]);
    const currencies = new Map([["a", "USD"]]);
    const [snap1, snap2] = computePortfolioSnapshots(
      dates,
      txs,
      prices,
      currencies,
    );
    // Snap 1 (2026-03-15): only Feb price applies → 2 * 12_000
    expect(snap1.buckets[0].marketValue).toBe(24_000);
    expect(snap1.buckets[0].itemsWithPrice).toBe(1);
    // Snap 2 (2026-06-15): May price is latest ≤ date → 2 * 15_000
    expect(snap2.buckets[0].marketValue).toBe(30_000);
  });

  it("returns null marketValue for a currency bucket with zero priced items", () => {
    const dates = [d("2026-01-15T00:00:00Z")];
    const txs = new Map([
      ["a", [buy({ qty: 1, cents: 10_000, at: "2026-01-01T00:00:00Z" })]],
    ]);
    // Only a *future* price exists — nothing on/before the snapshot.
    const prices = new Map([
      ["a", [price({ cents: 20_000, at: "2026-02-01T00:00:00Z" })]],
    ]);
    const [snap] = computePortfolioSnapshots(
      dates,
      txs,
      prices,
      new Map([["a", "USD"]]),
    );
    expect(snap.buckets[0].marketValue).toBeNull();
    expect(snap.buckets[0].itemsWithPrice).toBe(0);
  });

  it("shrinks cost basis after a sell", () => {
    const dates = [d("2026-06-01T00:00:00Z")];
    const txs = new Map([
      [
        "a",
        [
          buy({ qty: 4, cents: 40_000, at: "2026-01-01T00:00:00Z" }),
          sell({ qty: 3, cents: 45_000, at: "2026-02-01T00:00:00Z" }),
        ],
      ],
    ]);
    const [snap] = computePortfolioSnapshots(
      dates,
      txs,
      new Map(),
      new Map([["a", "USD"]]),
    );
    // 1 unit left @ 10_000 avg cost = 10_000 cost basis
    expect(snap.buckets[0].costBasis).toBe(10_000);
  });
});

describe("weeklySnapshotDates", () => {
  it("returns the requested number of weekly dates in ascending order", () => {
    const dates = weeklySnapshotDates(4);
    expect(dates).toHaveLength(4);
    for (let i = 1; i < dates.length; i++) {
      const diffDays =
        (dates[i].getTime() - dates[i - 1].getTime()) / (1000 * 60 * 60 * 24);
      expect(diffDays).toBeCloseTo(7, 5);
    }
  });

  it("last date is on or after today", () => {
    const dates = weeklySnapshotDates(3);
    const last = dates[dates.length - 1];
    expect(last.getTime()).toBeGreaterThanOrEqual(
      Date.now() - 24 * 60 * 60 * 1000,
    );
  });
});

describe("chartSnapshotDates", () => {
  const now = new Date("2026-11-29T16:30:00Z");
  const longAgo = new Date("2025-09-23T08:00:00Z");
  const ms = (d: Date) => d.getTime();

  it("is empty with no activity", () => {
    expect(chartSnapshotDates(now, null)).toEqual([]);
  });

  it("is oldest first, strictly increasing and ends exactly at now", () => {
    const dates = chartSnapshotDates(now, longAgo);
    for (let i = 1; i < dates.length; i++) expect(ms(dates[i])).toBeGreaterThan(ms(dates[i - 1]));
    expect(ms(dates[dates.length - 1])).toBe(ms(now));
  });

  it("is hourly for the last 48 hours", () => {
    const dates = chartSnapshotDates(now, longAgo).filter((d) => ms(d) > ms(now) - 47 * 3_600_000);
    // 16:00 .. back to now-47h, hourly, plus the final point at now (16:30)
    const gaps = dates.slice(1, -1).map((d, i) => ms(d) - ms(dates[i]));
    expect(gaps.every((g) => g === 3_600_000)).toBe(true);
  });

  it("has enough points for every range button", () => {
    const dates = chartSnapshotDates(now, longAgo);
    const within = (days: number) => dates.filter((d) => ms(d) >= ms(now) - days * 86_400_000).length;
    expect(within(1)).toBeGreaterThanOrEqual(24);
    expect(within(7)).toBeGreaterThanOrEqual(40);
    expect(within(30)).toBeGreaterThanOrEqual(30);
    expect(within(90)).toBeGreaterThanOrEqual(90);
  });

  it("keeps each tier to its own window (no stray end-of-day points among the hourly ones)", () => {
    const dates = chartSnapshotDates(now, longAgo);
    const recent = dates.filter((d) => ms(d) > ms(now) - 47 * 3_600_000).slice(0, -1);
    expect(recent.every((d) => d.getUTCMinutes() === 0 && d.getUTCSeconds() === 0)).toBe(true);
    const sixHourly = dates.filter((d) => ms(d) < ms(now) - 49 * 3_600_000 && ms(d) > ms(now) - 7 * 86_400_000);
    expect(sixHourly.every((d) => d.getUTCHours() % 6 === 0 && d.getUTCMinutes() === 0)).toBe(true);
  });

  it("goes weekly beyond 180 days and not past the first activity", () => {
    const dates = chartSnapshotDates(now, longAgo);
    // (the very first point sits at the first activity, whatever day that is)
    const old = dates.slice(1).filter((d) => ms(d) < ms(now) - 181 * 86_400_000);
    expect(old.length).toBeGreaterThan(20);
    expect(old.every((d) => d.getUTCDay() === 0)).toBe(true);
    expect(ms(dates[0])).toBeGreaterThanOrEqual(ms(longAgo));
  });

  it("starts at the first activity when it is recent", () => {
    const recent = new Date("2026-11-28T10:15:00Z");
    const dates = chartSnapshotDates(now, recent);
    expect(ms(dates[0])).toBeGreaterThanOrEqual(ms(recent));
    expect(dates.every((d) => ms(d) >= ms(recent) && ms(d) <= ms(now))).toBe(true);
  });

  it("is a single point when activity starts at now", () => {
    expect(chartSnapshotDates(now, now)).toHaveLength(1);
  });
});
