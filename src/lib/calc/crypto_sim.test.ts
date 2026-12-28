import { describe, expect, it } from "vitest";
import {
  applyChange,
  histogram,
  horizonOutcomes,
  parseSimParams,
  returnHistogram,
  quantile,
  recoveryNeeded,
  sampleNote,
  startFor,
} from "./crypto_sim";
import type { DailyPoint } from "./crypto_analysis";

const DAY = 86_400_000;
const T0 = Date.parse("2026-01-01T00:00:00Z");
const daily = (prices: number[], t0 = T0): DailyPoint[] => prices.map((price, i) => ({ t: t0 + i * DAY, price }));

describe("startFor", () => {
  const s = daily(Array.from({ length: 100 }, () => 1));
  it("looks back from the last day, and clamps to the first", () => {
    expect(startFor(s, 30)).toEqual({ startT: s[99].t - 30 * DAY, clamped: false });
    expect(startFor(s, 500)).toEqual({ startT: s[0].t, clamped: true });
    expect(startFor(s, null)).toEqual({ startT: s[0].t, clamped: false });
    expect(startFor([], 30)).toBeNull();
  });
});

describe("quantile and histogram", () => {
  it("interpolates between neighbours", () => {
    expect(quantile([1, 2, 3, 4], 0.5)).toBe(2.5);
    expect(quantile([1, 2, 3, 4], 0)).toBe(1);
    expect(quantile([1, 2, 3, 4], 1)).toBe(4);
    expect(quantile([], 0.5)).toBeNaN();
  });
  it("bins values and keeps the maximum in the last bin", () => {
    const h = histogram([0, 1, 2, 3, 4], 4);
    expect(h.map((b) => b.count)).toEqual([1, 1, 1, 2]);
    expect(h[0].from).toBe(0);
    expect(h[3].to).toBe(4);
    expect(histogram([5, 5], 3)).toEqual([{ from: 5, to: 5, count: 2 }]);
    expect(histogram([], 3)).toEqual([]);
  });
  it("groups values beyond a given range into the end bins", () => {
    const h = histogram([-50, 0, 1, 2, 3, 500], 4, { lo: 0, hi: 4 });
    expect(h.map((b) => b.count)).toEqual([2, 1, 1, 2]);
    expect(h[0].from).toBe(0);
    expect(h[3].to).toBe(4);
  });
});

describe("returnHistogram", () => {
  it("bins in log terms: a doubling and a halving take equal width, and 0% sits at the middle of a symmetric spread", () => {
    const r = [-0.5, -0.5, 1, 1, 0, 0];
    const h = returnHistogram(r, 6);
    expect(h.histogramZero).toBeCloseTo(0.5);
    const widths = h.histogram.map((b) => Math.log1p(b.to) - Math.log1p(b.from));
    expect(Math.max(...widths) - Math.min(...widths)).toBeLessThan(1e-9);
    expect(h.histogram.reduce((s, b) => s + b.count, 0)).toBe(6);
  });
  it("has no zero marker when every result is on one side", () => {
    expect(returnHistogram([0.1, 0.2, 0.5, 1]).histogramZero).toBeNull();
  });
  it("reports when extremes were grouped into the end bins", () => {
    const many = Array.from({ length: 100 }, (_, i) => i / 100);
    expect(returnHistogram([...many, 50]).histogramClipped.high).toBe(true);
    // Identical results have no extremes to group.
    expect(returnHistogram([0.2, 0.2, 0.2]).histogramClipped).toEqual({ low: false, high: false });
  });
});

describe("horizonOutcomes", () => {
  it("finds every start with a full period after it", () => {
    const o = horizonOutcomes(daily([100, 110, 121, 133.1, 146.41]), 2)!;
    expect(o.windows).toBe(3);
    expect(o.histogramClipped).toEqual({ low: false, high: false });
    expect(o.median).toBeCloseTo(0.21);
    expect(o.lossShare).toBe(0);
    expect(o.best.startT).toBeGreaterThanOrEqual(T0);
  });

  it("counts losses, halvings, extremes and the dip inside a period", () => {
    // up 100%, then down to 40, then back up.
    const o = horizonOutcomes(daily([100, 200, 40, 100]), 2)!;
    expect(o.windows).toBe(2);
    // window 0: 100 -> 40: -60%, dip -60%. window 1: 200 -> 100: -50%, dip -80%.
    expect(o.worst.pct).toBeCloseTo(-0.6);
    expect(o.worst.startT).toBe(T0);
    expect(o.lossShare).toBe(1);
    expect(o.halvedShare).toBe(0.5);
    expect(o.deepDip).toBeCloseTo(quantile([-0.8, -0.6], 0.1));
  });

  it("counts separate periods, not overlapping ones", () => {
    const o = horizonOutcomes(daily(Array.from({ length: 101 }, (_, i) => 100 + i)), 10)!;
    expect(o.windows).toBe(91);
    expect(o.independent).toBe(10);
  });

  it("skips periods with a gap and is null when history is shorter than the horizon", () => {
    // Days 0,1 then 5,6: no start day has a full 2-day period after it.
    const noWindow = [...daily([100, 110]), { t: T0 + 5 * DAY, price: 120 }, { t: T0 + 6 * DAY, price: 130 }];
    expect(horizonOutcomes(noWindow, 2)).toBeNull();
    // Days 0,1,2 then 5,6,7: only 0->2 and 5->7 are whole periods.
    const some = [...daily([100, 110, 120]), ...daily([200, 210, 220], T0 + 5 * DAY)];
    expect(horizonOutcomes(some, 2)?.windows).toBe(2);
    expect(horizonOutcomes(daily([1, 2, 3]), 10)).toBeNull();
  });
});

describe("sampleNote", () => {
  it("warns when separate periods are few", () => {
    expect(sampleNote(1)).toContain("single story");
    expect(sampleNote(3)).toContain("rough");
    expect(sampleNote(10)).toBeNull();
  });
});

describe("scenario helpers", () => {
  it("works out what it takes to recover a loss", () => {
    expect(recoveryNeeded(50)).toBeCloseTo(100);
    expect(recoveryNeeded(60)).toBeCloseTo(150);
    expect(recoveryNeeded(0)).toBeNull();
    expect(recoveryNeeded(100)).toBeNull();
  });
  it("applies a change without going below zero", () => {
    expect(applyChange(1000, -60)).toBe(400);
    expect(applyChange(1000, 150)).toBe(2500);
    expect(applyChange(1000, -150)).toBe(0);
  });
});

describe("parseSimParams", () => {
  const ok = (id: string) => id === "bitcoin" || id === "near";
  it("reads settings and falls back to safe defaults", () => {
    const p = parseSimParams({ coin: "near", amount: "2,500", horizon: "4y", fee: "0.5" }, ok);
    expect(p).toMatchObject({ coin: "near", budget: 2500, horizon: "4y", feePct: 0.5 });
    const d = parseSimParams({}, ok);
    expect(d).toMatchObject({ coin: "bitcoin", budget: 1000, horizon: "1y", feePct: 0.1, compareBtc: true });
    expect(d.choices).toEqual({ keys: ["lump", "dca"], freq: "month", spread: null, upfront: 0, dipPct: 20, tranches: 5 });
    expect(d.strategies.map((x) => x.kind)).toEqual(["lump", "dca"]);
    expect(parseSimParams({ coin: "nope", amount: "-5", horizon: "9y", fee: "99" }, ok)).toMatchObject({ coin: "bitcoin", budget: 1, horizon: "1y", feePct: 5 });
  });

  it("reads the chosen ways of buying in a fixed order and ignores unknown ones", () => {
    const p = parseSimParams({ s: "trend,dip,bogus,lump", freq: "week", spread: "12", upfront: "25", dip: "30", tranches: "10" }, ok);
    expect(p.choices.keys).toEqual(["lump", "dip", "trend"]);
    expect(p.strategies).toEqual([{ kind: "lump" }, { kind: "dip", dipPct: 30, tranches: 10 }, { kind: "trend", maDays: 200 }]);
    expect(p.choices).toMatchObject({ freq: "week", spread: 12, upfront: 25, dipPct: 30, tranches: 10 });
  });

  it("reads ticked boxes sent as repeated values", () => {
    const p = parseSimParams({ f: "1", s: ["dip", "lump"] }, ok);
    expect(p.choices.keys).toEqual(["lump", "dip"]);
  });

  it("builds DCA and value-averaging plans from the shared schedule choices", () => {
    const p = parseSimParams({ s: "dca,value", freq: "quarter", spread: "6", upfront: "50" }, ok);
    expect(p.strategies).toEqual([
      { kind: "dca", every: "quarter", spreadMonths: 6, upfrontPct: 50 },
      { kind: "value", every: "quarter", spreadMonths: 6 },
    ]);
  });

  it("falls back to buying at once when everything is unticked, and refuses odd values", () => {
    expect(parseSimParams({ s: "" }, ok).choices.keys).toEqual(["lump"]);
    // The form was sent with nothing ticked: not the first-visit defaults.
    expect(parseSimParams({ f: "1" }, ok).choices.keys).toEqual(["lump"]);
    const p = parseSimParams({ s: "dca", freq: "daily", spread: "7", upfront: "99", dip: "5", tranches: "4" }, ok);
    expect(p.choices).toMatchObject({ freq: "month", spread: null, upfront: 0, dipPct: 20, tranches: 5 });
  });

  it("tells an unticked Bitcoin box from a first visit", () => {
    expect(parseSimParams({}, ok).compareBtc).toBe(true);
    expect(parseSimParams({ f: "1" }, ok).compareBtc).toBe(false);
    expect(parseSimParams({ f: "1", btc: "1" }, ok).compareBtc).toBe(true);
  });
});
