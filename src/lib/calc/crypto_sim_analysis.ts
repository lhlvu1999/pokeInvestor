/**
 * The analyst's layer on top of a replay (pure): how a way of buying does when it starts on many different days, and the
 * plain-language findings drawn from the results. Everything describes history. Words stay neutral: a result is a result,
 * not a recommendation.
 */

import type { DailyPoint } from "./crypto_analysis";
import { quantile } from "./crypto_sim";
import { describeStrategy, simulate, type Backtest, type StrategySpec } from "./crypto_strategies";

const DAY = 86_400_000;

export type SensitivityRow = {
  spec: StrategySpec;
  label: string;
  starts: number;
  /** Final return from the whole budget, across start days. */
  p10: number;
  median: number;
  p90: number;
  best: { pct: number; startT: number };
  worst: { pct: number; startT: number };
  /** Share of start days that finished above where they began. */
  profitableShare: number;
  /** Share of start days this beat putting everything in on the first day (null for that plan itself). */
  beatLumpShare: number | null;
  /** The biggest fall from a peak: the typical one, and the worst. */
  medianDrawdown: number;
  worstDrawdown: number;
};

export type Sensitivity = {
  lengthDays: number;
  /** Number of start days tried. */
  starts: number;
  /** How many separate, non-overlapping periods of this length the history holds. */
  independent: number;
  rows: SensitivityRow[];
};

/**
 * Run each plan from many start days, each for `lengthDays`, and summarize the final returns. Start days are `stride`
 * days apart. Null when the history is shorter than the length.
 */
export function startSensitivity(
  series: ReadonlyArray<DailyPoint>,
  specs: ReadonlyArray<StrategySpec>,
  opts: { budget: number; feePct: number; lengthDays: number; stride: number },
): Sensitivity | null {
  const n = series.length;
  const last = n - 1 - opts.lengthDays;
  if (last < 0 || specs.length === 0) return null;

  const lumpSpec: StrategySpec = { kind: "lump" };
  const results = specs.map(() => ({ returns: [] as number[], dds: [] as number[], starts: [] as number[], beat: 0, counted: 0 }));
  let starts = 0;
  for (let i = 0; i <= last; i += Math.max(1, opts.stride)) {
    if (series[i + opts.lengthDays].t - series[i].t !== opts.lengthDays * DAY) continue;
    const win = { budget: opts.budget, startT: series[i].t, feePct: opts.feePct, endT: series[i + opts.lengthDays].t };
    const lump = simulate(series, lumpSpec, win);
    if (!lump) continue;
    let any = false;
    specs.forEach((spec, k) => {
      const r = spec.kind === "lump" ? lump : simulate(series, spec, win);
      if (!r) return;
      any = true;
      results[k].returns.push(r.returnPct);
      results[k].dds.push(r.maxDrawdown.pct);
      results[k].starts.push(series[i].t);
      if (spec.kind !== "lump") {
        results[k].counted += 1;
        if (r.returnPct > lump.returnPct) results[k].beat += 1;
      }
    });
    if (any) starts += 1;
  }
  if (starts === 0) return null;

  const span = Math.round((series[n - 1].t - series[0].t) / DAY);
  const rows: SensitivityRow[] = specs.map((spec, k) => {
    const rs = results[k];
    const sorted = [...rs.returns].sort((a, b) => a - b);
    const dd = [...rs.dds].sort((a, b) => a - b);
    let best = 0;
    let worst = 0;
    rs.returns.forEach((v, j) => {
      if (v > rs.returns[best]) best = j;
      if (v < rs.returns[worst]) worst = j;
    });
    return {
      spec,
      label: describeStrategy(spec),
      starts: rs.returns.length,
      p10: quantile(sorted, 0.1),
      median: quantile(sorted, 0.5),
      p90: quantile(sorted, 0.9),
      best: { pct: rs.returns[best], startT: rs.starts[best] },
      worst: { pct: rs.returns[worst], startT: rs.starts[worst] },
      profitableShare: sorted.filter((v) => v > 0).length / sorted.length,
      beatLumpShare: spec.kind === "lump" || rs.counted === 0 ? null : rs.beat / rs.counted,
      medianDrawdown: quantile(dd, 0.5),
      worstDrawdown: dd[0],
    };
  });
  return { lengthDays: opts.lengthDays, starts, independent: Math.max(1, Math.floor(span / opts.lengthDays)), rows };
}

/** How far apart to start days: every day for short periods, less often for long ones (neighbours barely differ). */
export function strideFor(lengthDays: number): number {
  return lengthDays <= 45 ? 1 : lengthDays <= 200 ? 3 : 7;
}

// ── Findings in words ──────────────────────────────────────────────────────

const money = (v: number) => `$${Math.round(v).toLocaleString("en-US")}`;
const pct = (f: number) => `${f > 0 ? "+" : f < 0 ? "−" : ""}${Math.abs(f * 100).toFixed(Math.abs(f) >= 0.1 ? 0 : 1)}%`;
/** A share as a whole percent that never rounds to a false "all" or "none": 0.996 is ">99%", 0.003 is "<1%". */
export function share(f: number): string {
  const r = Math.round(f * 100);
  if (r === 100 && f < 1) return ">99%";
  if (r === 0 && f > 0) return "<1%";
  return `${r}%`;
}
const when = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

export type FindingsInput = {
  coinName: string;
  budget: number;
  runs: { label: string; spec: StrategySpec; result: Backtest }[];
  /** Bitcoin bought all at once over the same days, when the coin is not Bitcoin. */
  btcLump: Backtest | null;
  sensitivity: Sensitivity | null;
};

/** Plain, neutral sentences about the results, most useful first. */
export function findings(input: FindingsInput): string[] {
  const { runs, budget } = input;
  const out: string[] = [];
  if (runs.length === 0) return out;
  const byReturn = [...runs].sort((a, b) => b.result.returnPct - a.result.returnPct);

  if (runs.length === 1) {
    const r = runs[0].result;
    out.push(`${runs[0].label} turned ${money(budget)} into ${money(r.finalValue)} (${pct(r.returnPct)}).`);
  } else {
    const hi = byReturn[0];
    const lo = byReturn[byReturn.length - 1];
    out.push(`${hi.label} finished highest at ${pct(hi.result.returnPct)}; ${lo.label} finished lowest at ${pct(lo.result.returnPct)}.`);
  }

  const byDrop = [...runs].sort((a, b) => a.result.maxDrawdown.pct - b.result.maxDrawdown.pct);
  const deepest = byDrop[0];
  if (deepest.result.maxDrawdown.pct < -0.001) {
    const dd = deepest.result.maxDrawdown;
    const days = dd.recoveredT == null ? null : Math.round((dd.recoveredT - dd.troughT) / DAY);
    const recovery = dd.recoveredT == null ? "had not got back to that high by the end" : `took ${days} days from its low to get back to that high`;
    const shallow = byDrop[byDrop.length - 1];
    out.push(
      `The deepest fall from a peak was ${pct(dd.pct)} for ${deepest.label} (peak ${when(dd.peakT)}, low ${when(dd.troughT)}), which ${recovery}.` +
        (runs.length > 1 ? ` The shallowest was ${pct(shallow.result.maxDrawdown.pct)} for ${shallow.label}.` : ""),
    );
  }

  const idle = runs.filter((r) => r.result.cashLeft > budget * 0.05);
  for (const r of idle) {
    out.push(`${r.label} still held ${money(r.result.cashLeft)} in cash at the end (${share(r.result.cashLeft / budget)} of the amount), so ${r.result.cashLeft >= budget * 0.5 ? "most" : "part"} of it was out of the market then, for better or worse.`);
  }

  const longest = [...runs].sort((a, b) => b.result.longestBelowDays - a.result.longestBelowDays)[0];
  if (longest.result.longestBelowDays > 0) {
    out.push(`The longest unbroken stretch below the amount you started with was ${longest.result.longestBelowDays} days (${longest.label}).`);
  }

  if (input.btcLump) out.push(`Bitcoin bought all at once over the same days returned ${pct(input.btcLump.returnPct)}.`);

  const costly = [...runs].sort((a, b) => b.result.feesPaid - a.result.feesPaid)[0];
  if (costly.result.feesPaid >= budget * 0.01) {
    out.push(`${costly.label} paid ${money(costly.result.feesPaid)} in fees (${(costly.result.feesPaid / budget * 100).toFixed(1)}% of the amount).`);
  }

  const s = input.sensitivity;
  if (s) {
    const length = s.lengthDays >= 365 ? `${Math.round((s.lengthDays / 365) * 10) / 10} year${s.lengthDays >= 548 ? "s" : ""}` : `${s.lengthDays} days`;
    const most = [...s.rows].sort((a, b) => b.profitableShare - a.profitableShare)[0];
    out.push(`Starting on other days, for the same ${length}: across ${s.starts.toLocaleString("en-US")} start dates, ${most.label} finished in profit most often (${share(most.profitableShare)}).`);
    for (const row of s.rows) {
      if (row.beatLumpShare != null) out.push(`${row.label} beat buying all at once in ${share(row.beatLumpShare)} of those start dates.`);
    }
    if (s.independent < 10) out.push(`Only ${s.independent} separate periods of this length fit in the history, so treat the start-date results as rough.`);
  }
  return out;
}
