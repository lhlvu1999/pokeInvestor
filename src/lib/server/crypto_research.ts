/**
 * Loads one coin's research page: its details, a year of daily prices, Bitcoin's prices for
 * comparison, and your own position in it. A plain module (not "use server").
 *
 * The details come first; if they cannot be loaded there is nothing to show and the error is
 * returned. The price history is optional: without it the page still shows size, supply and
 * extremes, and says the trend and risk figures are missing.
 */

import { CoinGeckoError, fetchCoinDetail } from "@/lib/coingecko";
import type { CoinDetail } from "@/lib/calc/coingecko";
import type { DailyPoint } from "@/lib/calc/crypto_analysis";
import { researchMetrics, type ResearchMetrics } from "@/lib/calc/crypto_research";
import { getCryptoOverview, type CryptoHolding } from "./crypto";
import { loadDailyYear, staleNote } from "./crypto_history";

export type Research =
  | { ok: false; error: string; /** True when trying again later may work (not for an unknown coin). */ retryable: boolean }
  | {
      ok: true;
      detail: CoinDetail;
      metrics: ResearchMetrics;
      /** True when the daily price history could not be loaded. */
      noHistory: boolean;
      /** Set when the history shown is older saved prices (CoinGecko was busy). */
      historyNote: string | null;
      /** Your holding in this coin, if you have logged trades in it. */
      mine: CryptoHolding | null;
      /** Your price watches on it. */
      watches: { direction: string; targetUsd: number }[];
    };

export async function loadResearch(id: string): Promise<Research> {
  let detail: CoinDetail;
  try {
    detail = await fetchCoinDetail(id);
  } catch (err) {
    if (err instanceof CoinGeckoError && err.httpStatus === 404) {
      return { ok: false, error: "CoinGecko has no coin with that id.", retryable: false };
    }
    return { ok: false, error: err instanceof CoinGeckoError ? err.message : "Could not load that coin.", retryable: true };
  }

  let series: DailyPoint[] | null = null;
  let btc: DailyPoint[] | null = null;
  let historyNote: string | null = null;
  try {
    const own = await loadDailyYear(id);
    series = own.points;
    const b = id === "bitcoin" ? own : await loadDailyYear("bitcoin");
    btc = b.points;
    historyNote = staleNote([own, b]);
  } catch {
    // Keep whatever loaded; the page says what is missing.
  }

  const o = await getCryptoOverview();
  const mine = [...o.holdings, ...o.closed].find((h) => h.asset.id === id) ?? null;
  return {
    ok: true,
    detail,
    metrics: researchMetrics(detail, series, btc),
    noHistory: series == null,
    historyNote,
    mine,
    watches: o.watches.filter((w) => w.asset.id === id).map((w) => ({ direction: w.watch.direction, targetUsd: w.watch.targetUsd })),
  };
}
