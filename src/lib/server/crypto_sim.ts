/**
 * Everything the Simulator page shows for one set of settings: the coin's saved daily history (and
 * Bitcoin's, for comparison), a replay of each chosen way of buying, and how every horizon has turned
 * out. A plain module (not "use server").
 */

import { BinanceError } from "@/lib/binance";
import { savedAgo } from "@/lib/calc/crypto_history";
import { HORIZONS, horizonOutcomes, startFor, type Outcomes, type SimParams } from "@/lib/calc/crypto_sim";
import { describeStrategy, simulate, type Backtest, type StrategySpec, type Trade } from "@/lib/calc/crypto_strategies";
import { findings, startSensitivity, strideFor, type Sensitivity } from "@/lib/calc/crypto_sim_analysis";
import type { DailyPoint } from "@/lib/calc/crypto_analysis";
import { getCryptoOverview } from "./crypto";
import { loadLongHistory, type LongHistory } from "./crypto_long_history";

/** Look-backs shown under "how each horizon has gone". */
export const OUTCOME_HORIZONS = [
  { label: "30 days", days: 30 },
  { label: "6 months", days: 182 },
  { label: "1 year", days: 365 },
  { label: "4 years", days: 1461 },
] as const;

export type StrategyRun = { spec: StrategySpec; label: string; result: Backtest | null };

/**
 * One way of buying, as the Explorer draws it: the day-by-day columns, thinned to a size a chart can use, and every
 * trade. Plain numbers only, so it can be sent to the browser.
 */
export type ExplorerRun = {
  id: string;
  label: string;
  budget: number;
  t: number[];
  price: number[];
  coins: number[];
  cash: number[];
  coinValue: number[];
  value: number[];
  putIn: number[];
  saleCash: number[];
  worth: number[];
  costBasis: number[];
  trades: Trade[];
};

const MAX_POINTS = 450;

function toExplorer(x: StrategyRun & { result: Backtest }): ExplorerRun {
  const pts = x.result.points;
  const idx: number[] = [];
  if (pts.length <= MAX_POINTS) for (let i = 0; i < pts.length; i++) idx.push(i);
  else for (let i = 0; i < MAX_POINTS; i++) idx.push(Math.round((i * (pts.length - 1)) / (MAX_POINTS - 1)));
  const col = (f: (p: (typeof pts)[number]) => number) => idx.map((i) => f(pts[i]));
  return {
    id: x.spec.kind,
    label: x.label,
    budget: x.result.budget,
    t: col((p) => p.t),
    price: col((p) => p.price),
    coins: col((p) => p.coins),
    cash: col((p) => p.cash),
    coinValue: col((p) => p.coinValue),
    value: col((p) => p.value),
    putIn: col((p) => p.putIn),
    saleCash: col((p) => p.saleCash),
    worth: col((p) => p.worth),
    costBasis: col((p) => p.costBasis),
    trades: x.result.trades,
  };
}

/** Every chosen way of buying, replayed on one coin. */
export type SimCoinRun = { coin: string; runs: StrategyRun[] };

export type SimResult =
  | { ok: false; error: string; kind: BinanceError["kind"] | "other" }
  | {
      ok: true;
      params: SimParams;
      firstDay: string;
      lastDay: string;
      days: number;
      /** The look-back was longer than the coin's history, so it starts at the first day. */
      clamped: boolean;
      coin: SimCoinRun;
      /** Bitcoin run over the same period, unless the coin is Bitcoin. */
      btc: SimCoinRun | null;
      outcomes: { label: string; days: number; result: Outcomes | null }[];
      notes: string[];
      /** Plain-language results, most useful first. */
      findings: string[];
      /** How each way of buying does from many different start days (null when the look-back is "since the first day"). */
      sensitivity: Sensitivity | null;
      explorer: ExplorerRun[];
      /** Where the history comes from and how fresh it is. */
      data: { firstDay: string; lastDay: string; days: number; refreshed: string | null; source: LongHistory["source"] };
      /** What you hold now, for the scenario sandbox (null if you hold nothing or it cannot be read). */
      portfolioUsd: number | null;
    };

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

function run(coin: string, series: DailyPoint[], params: SimParams, startT: number): SimCoinRun {
  const opts = { budget: params.budget, startT, feePct: params.feePct };
  return {
    coin,
    runs: params.strategies.map((spec) => ({ spec, label: describeStrategy(spec), result: simulate(series, spec, opts) })),
  };
}

export async function runSimulation(params: SimParams, now = Date.now()): Promise<SimResult> {
  let history: LongHistory;
  try {
    history = await loadLongHistory(params.coin, now);
  } catch (err) {
    if (err instanceof BinanceError) return { ok: false, error: err.message, kind: err.kind };
    console.error("[crypto] simulator history failed:", err);
    return { ok: false, error: "Could not load that coin's history.", kind: "other" };
  }
  const series = history.points;
  const days = HORIZONS.find((h) => h.key === params.horizon)?.days ?? null;
  const start = startFor(series, days);
  if (!start) return { ok: false, error: "There is not enough history for that coin yet.", kind: "other" };

  const notes: string[] = [];
  if (history.source === "stale" && history.fetchedAt) {
    notes.push(`The latest prices are from ${savedAgo(history.fetchedAt, now)}, because Binance could not be reached. Older days are unaffected.`);
  }

  let btcSeries: DailyPoint[] | null = params.coin === "bitcoin" ? series : null;
  if (!btcSeries && params.compareBtc) {
    try {
      btcSeries = (await loadLongHistory("bitcoin", now)).points;
    } catch {
      notes.push("Bitcoin's history could not be loaded, so the Bitcoin comparison is left out.");
    }
  }

  const coinRun = run(params.coin, series, params, start.startT);
  const wantBtc = params.compareBtc && params.coin !== "bitcoin";
  const btcRun = btcSeries && wantBtc ? run("bitcoin", btcSeries, params, start.startT) : null;
  if (btcSeries && wantBtc && btcSeries[0].t > start.startT) {
    notes.push("Bitcoin's history starts later than this period, so the comparison starts later too.");
  }

  const ok = coinRun.runs.filter((x): x is StrategyRun & { result: Backtest } => x.result != null);
  const lengthDays = HORIZONS.find((h) => h.key === params.horizon)?.days ?? null;
  const sensitivity =
    lengthDays != null && ok.length > 0
      ? startSensitivity(series, ok.map((x) => x.spec), { budget: params.budget, feePct: params.feePct, lengthDays, stride: strideFor(lengthDays) })
      : null;
  const btcLump = btcSeries && wantBtc ? simulate(btcSeries, { kind: "lump" }, { budget: params.budget, startT: start.startT, feePct: params.feePct }) : null;

  let portfolioUsd: number | null = null;
  try {
    const o = await getCryptoOverview();
    portfolioUsd = o.totals.valueCents > 0 ? o.totals.valueCents / 100 : null;
  } catch {
    portfolioUsd = null;
  }

  return {
    ok: true,
    params,
    firstDay: isoDay(series[0].t),
    lastDay: isoDay(series[series.length - 1].t),
    days: series.length,
    clamped: start.clamped,
    coin: coinRun,
    btc: btcRun,
    outcomes: OUTCOME_HORIZONS.map((h) => ({ label: h.label, days: h.days, result: horizonOutcomes(series, h.days) })),
    notes,
    findings: findings({ coinName: params.coin, budget: params.budget, runs: ok.map((x) => ({ label: x.label, spec: x.spec, result: x.result })), btcLump, sensitivity }),
    sensitivity,
    explorer: ok.map(toExplorer),
    data: { firstDay: isoDay(series[0].t), lastDay: isoDay(series[series.length - 1].t), days: series.length, refreshed: history.fetchedAt ? savedAgo(history.fetchedAt, now) : null, source: history.source },
    portfolioUsd,
  };
}
