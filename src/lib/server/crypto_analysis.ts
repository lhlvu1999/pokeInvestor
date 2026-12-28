/**
 * Loads everything the Analysis page shows: your holdings and trades, plus a year of daily
 * prices for each coin and for Bitcoin, then hands them to the pure maths in
 * `calc/crypto_analysis.ts`. A plain module (not "use server").
 *
 * Price history costs one CoinGecko request per coin (kept for five minutes), so at most
 * `MAX_COINS` coins are analysed, biggest holdings first. If CoinGecko rate-limits partway,
 * the page still shows everything that does not need the missing history, and says so.
 */

import { CoinGeckoError, rateLimitAdvice } from "@/lib/coingecko";
import type { CryptoTx } from "@/lib/calc/crypto";
import {
  allocation,
  averageTiming,
  performance,
  risk,
  tradeTiming,
  valueOverTime,
  versusBitcoin,
  type Allocation,
  type DailyPoint,
  type Performance,
  type Risk,
  type TimingPoint,
  type ValueOverTime,
  type VsBitcoin,
} from "@/lib/calc/crypto_analysis";
import { getCryptoOverview, type CryptoHolding } from "./crypto";
import { loadDailyYear, staleNote, type SavedHistory } from "./crypto_history";

export const MAX_COINS = 12;
const BTC = "bitcoin";

export type CoinAnalysis = {
  id: string;
  symbol: string;
  name: string;
  held: boolean;
  risk: Risk | null;
  vsBtc: VsBitcoin[] | null;
  timing: TimingPoint[];
  /** False when this coin's price history could not be loaded. */
  hasHistory: boolean;
};

export type Analysis = {
  empty: boolean;
  allocation: Allocation;
  performance: Performance;
  value: ValueOverTime;
  coins: CoinAnalysis[];
  timing: ReturnType<typeof averageTiming>;
  /** Plain-language notes about anything left out (rate limit, too many coins, no price). */
  notes: string[];
};

const toTxs = (h: CryptoHolding): CryptoTx[] =>
  h.transactions.map((t) => ({
    type: t.type,
    quantity: t.quantity,
    totalCents: t.totalCents,
    occurredOn: t.occurredOn,
  }));

/** One year of daily prices per coin id, one request each. Stops quietly at a rate limit and says so in `notes`. */
async function fetchSeries(ids: string[]): Promise<{ series: Map<string, DailyPoint[]>; notes: string[] }> {
  const series = new Map<string, DailyPoint[]>();
  const notes: string[] = [];
  const loaded: SavedHistory[] = [];
  let limited = false;
  for (const id of ids) {
    if (series.has(id) || limited) continue;
    try {
      const h = await loadDailyYear(id);
      loaded.push(h);
      series.set(id, h.points);
    } catch (err) {
      if (err instanceof CoinGeckoError && err.httpStatus === 429) {
        limited = true;
        notes.push(`Some price history is missing. ${rateLimitAdvice()}`);
      } else {
        notes.push(`Could not load price history for ${id}.`);
      }
    }
  }
  const stale = staleNote(loaded);
  if (stale) notes.push(stale);
  return { series, notes };
}

/** What the dashboard-style chart takes: value and cost in US cents, one point per day. */
export type ChartSeriesPoint = {
  date: Date;
  costBasis: number;
  marketValue: number | null;
  itemsHeld: number;
  itemsWithPrice: number;
  /** Money put in less money taken out so far, in US cents: lets the chart tell deposits from gains. */
  netIn: number;
};

/** Your crypto portfolio's value against its cost, day by day, for the portfolio chart. */
export async function loadValueSeries(now = Date.now()): Promise<{ points: ChartSeriesPoint[]; notes: string[] }> {
  const o = await getCryptoOverview();
  const wanted = [...o.holdings, ...o.closed].slice(0, MAX_COINS);
  if (wanted.length === 0) return { points: [], notes: [] };
  const { series, notes } = await fetchSeries(wanted.map((h) => h.asset.id));
  const txs = new Map(wanted.map((h) => [h.asset.id, toTxs(h)]));
  const v = valueOverTime(txs, series, now);
  if (v.missing.length > 0) notes.push(`Left out of the chart (no price history): ${v.missing.join(", ")}.`);
  if (v.clipped) notes.push("Your first trade is older than a year, so the chart starts where the price history does.");
  return {
    points: v.points.map((p) => ({
      date: new Date(p.t),
      costBasis: Math.round(p.cost * 100),
      marketValue: Math.round(p.value * 100),
      itemsHeld: p.held,
      itemsWithPrice: p.held,
      netIn: Math.round(p.netIn * 100),
    })),
    notes,
  };
}

export async function loadAnalysis(now = Date.now()): Promise<Analysis> {
  const o = await getCryptoOverview();
  const all = [...o.holdings, ...o.closed];
  const notes: string[] = [];

  const input = all.map((h) => ({ id: h.asset.id, symbol: h.asset.symbol, name: h.asset.name, position: h.position, valued: h.valued }));
  const alloc = allocation(
    o.holdings.map((h) => ({ id: h.asset.id, symbol: h.asset.symbol, name: h.asset.name, valueCents: h.valued.valueCents })),
  );
  const perf = performance(input);
  if (o.totals.unpriced > 0) {
    notes.push(`${o.totals.unpriced} coin(s) you hold have no price yet, so they are left out of value and allocation. Use "Update prices" on the Portfolio tab.`);
  }

  // Holdings first (biggest value first), then fully sold coins, capped.
  const wanted = all.slice(0, MAX_COINS);
  if (all.length > MAX_COINS) {
    notes.push(`Only the first ${MAX_COINS} of your ${all.length} coins are analysed over time (one price-history request each).`);
  }

  const fetched = await fetchSeries([...wanted.map((h) => h.asset.id), BTC]);
  const series = fetched.series;
  notes.push(...fetched.notes);

  const btc = series.get(BTC) ?? null;
  const txsByCoin = new Map(wanted.map((h) => [h.asset.id, toTxs(h)]));
  const value = valueOverTime(txsByCoin, series, now);
  if (value.missing.length > 0) {
    notes.push(`Value over time leaves out ${value.missing.join(", ")} (no price history).`);
  }
  if (value.clipped) {
    notes.push("Your first trade is older than a year, so the chart starts where the price history does.");
  }

  const coins: CoinAnalysis[] = wanted.map((h) => {
    const s = series.get(h.asset.id) ?? null;
    return {
      id: h.asset.id,
      symbol: h.asset.symbol,
      name: h.asset.name,
      held: h.position.quantity > 0,
      hasHistory: s != null,
      risk: s ? risk(s) : null,
      vsBtc: s && btc && h.asset.id !== BTC ? versusBitcoin(s, btc) : null,
      timing: s ? tradeTiming(txsByCoin.get(h.asset.id)!, s) : [],
    };
  });

  return {
    empty: all.length === 0,
    allocation: alloc,
    performance: perf,
    value,
    coins,
    timing: averageTiming(coins.flatMap((c) => c.timing)),
    notes,
  };
}
