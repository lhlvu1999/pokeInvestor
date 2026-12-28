import { describe, expect, it } from "vitest";
import { findings, share, startSensitivity, strideFor } from "./crypto_sim_analysis";
import { simulate, type StrategySpec } from "./crypto_strategies";
import type { DailyPoint } from "./crypto_analysis";

const DAY = 86_400_000;
const T0 = Date.parse("2026-01-01T00:00:00Z");
const daily = (prices: number[], t0 = T0): DailyPoint[] => prices.map((price, i) => ({ t: t0 + i * DAY, price }));
const lump: StrategySpec = { kind: "lump" };
const dca: StrategySpec = { kind: "dca", every: "week", spreadMonths: null, upfrontPct: 0 };

describe("simulate with an end day", () => {
  it("stops on the end day and gives the same answer as a series cut there", () => {
    const s = daily(Array.from({ length: 40 }, (_, i) => 100 + (i % 7) * 3));
    const a = simulate(s, dca, { budget: 400, startT: T0 + 5 * DAY, feePct: 0.5, endT: T0 + 25 * DAY })!;
    const b = simulate(s.slice(0, 26), dca, { budget: 400, startT: T0 + 5 * DAY, feePct: 0.5 })!;
    expect(a.endT).toBe(T0 + 25 * DAY);
    expect(a.finalValue).toBeCloseTo(b.finalValue);
    expect(a.points).toHaveLength(21);
  });
});

describe("startSensitivity", () => {
  const rising = daily(Array.from({ length: 200 }, (_, i) => 100 + i)); // steady climb

  it("replays each plan from many start days for a fixed length", () => {
    const r = startSensitivity(rising, [lump, dca], { budget: 1000, feePct: 0, lengthDays: 50, stride: 10 })!;
    // starts at 0,10,...,150 (last start index is 200-1-50 = 149 -> 0..140): 15 starts
    expect(r.starts).toBe(15);
    const [l, d] = r.rows;
    expect(l.profitableShare).toBe(1);
    expect(d.profitableShare).toBe(1);
    expect(l.median).toBeGreaterThan(d.median); // in a steady climb, everything-at-once beats spreading
    expect(l.beatLumpShare).toBeNull();
    expect(d.beatLumpShare).toBe(0);
    expect(l.worstDrawdown).toBe(0);
  });

  it("counts a falling market as losses and finds the best and worst start", () => {
    const falling = daily(Array.from({ length: 120 }, (_, i) => 200 - i));
    const r = startSensitivity(falling, [lump], { budget: 100, feePct: 0, lengthDays: 20, stride: 5 })!;
    expect(r.rows[0].profitableShare).toBe(0);
    expect(r.rows[0].worst.pct).toBeLessThan(r.rows[0].best.pct);
    expect(r.rows[0].worstDrawdown).toBeLessThan(0);
  });

  it("is null when history is shorter than the length or no plan is given", () => {
    expect(startSensitivity(rising, [lump], { budget: 1, feePct: 0, lengthDays: 500, stride: 1 })).toBeNull();
    expect(startSensitivity(rising, [], { budget: 1, feePct: 0, lengthDays: 10, stride: 1 })).toBeNull();
  });

  it("counts separate periods, not overlapping start days", () => {
    const r = startSensitivity(rising, [lump], { budget: 1, feePct: 0, lengthDays: 50, stride: 1 })!;
    expect(r.independent).toBe(3); // 199 days of span / 50
  });

  it("skips start days whose period has a gap", () => {
    const gapped = [...daily([1, 2, 3, 4, 5]), ...daily([6, 7, 8, 9, 10], T0 + 10 * DAY)];
    const r = startSensitivity(gapped, [lump], { budget: 1, feePct: 0, lengthDays: 4, stride: 1 })!;
    expect(r.starts).toBe(2); // 0->4 and 5->9 only
  });
});

describe("share", () => {
  it("never rounds to a false all or none", () => {
    expect([1, 0.996, 0.5, 0.003, 0].map(share)).toEqual(["100%", ">99%", "50%", "<1%", "0%"]);
  });
});

describe("strideFor", () => {
  it("looks at every day for short periods and less often for long ones", () => {
    expect([30, 90, 365, 1461].map(strideFor)).toEqual([1, 3, 7, 7]);
  });
});

describe("findings", () => {
  const prices = [100, 120, 60, 90, 130, 140];
  const s = daily(prices);
  const run = (spec: StrategySpec, label: string) => ({ label, spec, result: simulate(s, spec, { budget: 1000, startT: T0, feePct: 0 })! });

  it("names the highest and lowest, the deepest fall and how it recovered", () => {
    const f = findings({ coinName: "X", budget: 1000, runs: [run(lump, "All at the start"), run(dca, "DCA")], btcLump: null, sensitivity: null });
    expect(f[0]).toMatch(/finished highest at .* finished lowest at/);
    const dd = f.find((x) => x.startsWith("The deepest fall"))!;
    expect(dd).toContain("−50%");
    expect(dd).toContain("All at the start");
    expect(dd).toContain("days from its low to get back to that high");
    expect(dd).toContain("The shallowest was");
  });

  it("says when a fall had not recovered", () => {
    const stuck = daily([100, 50, 60]);
    const r = { label: "Lump", spec: lump, result: simulate(stuck, lump, { budget: 1000, startT: T0, feePct: 0 })! };
    const f = findings({ coinName: "X", budget: 1000, runs: [r], btcLump: null, sensitivity: null });
    expect(f.join(" ")).toContain("had not got back to that high by the end");
    expect(f[0]).toContain("turned $1,000 into $600");
  });

  it("points out idle cash, Bitcoin's result and heavy fees", () => {
    const dip: StrategySpec = { kind: "dip", dipPct: 20, tranches: 5 };
    const up = daily([100, 101, 102, 103, 104]);
    const idle = { label: "Dip", spec: dip, result: simulate(up, dip, { budget: 1000, startT: T0, feePct: 0 })! };
    const costly = { label: "Lump", spec: lump, result: simulate(up, lump, { budget: 1000, startT: T0, feePct: 5 })! };
    const btc = simulate(up, lump, { budget: 1000, startT: T0, feePct: 0 })!;
    const f = findings({ coinName: "X", budget: 1000, runs: [idle, costly], btcLump: btc, sensitivity: null }).join("\n");
    expect(f).toContain("Dip still held $1,000 in cash");
    expect(f).toContain("Bitcoin bought all at once over the same days returned +4.0%");
    expect(f).toContain("Lump paid $50 in fees (5.0% of the amount)");
  });

  it("adds start-date findings with the small-sample caution", () => {
    const rising = daily(Array.from({ length: 200 }, (_, i) => 100 + i));
    const sens = startSensitivity(rising, [lump, dca], { budget: 1000, feePct: 0, lengthDays: 100, stride: 5 })!;
    const f = findings({ coinName: "X", budget: 1000, runs: [run(lump, "All at the start"), run(dca, "DCA")], btcLump: null, sensitivity: sens }).join("\n");
    expect(f).toContain("across");
    expect(f).toContain("finished in profit most often (100%)");
    expect(f).toContain("DCA every week until the end beat buying all at once in 0% of those start dates");
    expect(f).toContain("Only 1 separate period");
  });

  it("is empty with no results", () => {
    expect(findings({ coinName: "X", budget: 1, runs: [], btcLump: null, sensitivity: null })).toEqual([]);
  });
});
