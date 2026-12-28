/**
 * Loads the Compare page: headline figures for 2 to 5 coins in one request, a year of daily prices
 * for each (one request per coin) and for Bitcoin, then the figures worked out per coin. A plain
 * module (not "use server"). If CoinGecko rate-limits partway, the coins that loaded are still
 * shown and the page says which are missing.
 */

import { CoinGeckoError, fetchCoinsByIds, rateLimitAdvice } from "@/lib/coingecko";
import type { CoinDetail } from "@/lib/calc/coingecko";
import { changeOver, type DailyPoint } from "@/lib/calc/crypto_analysis";
import { correlationMatrix } from "@/lib/calc/crypto_compare";
import { researchMetrics, type ResearchMetrics } from "@/lib/calc/crypto_research";
import { getCryptoOverview } from "./crypto";
import { loadDailyYear, staleNote, type SavedHistory } from "./crypto_history";

export type CompareCoin = {
  detail: CoinDetail;
  metrics: ResearchMetrics;
  series: DailyPoint[] | null;
  /** Change over 90 days from the price history (null without enough history). */
  change90: number | null;
  /** You hold or watch it. */
  mine: boolean;
};

export type Compare =
  | { ok: false; error: string }
  | {
      ok: true;
      coins: CompareCoin[];
      /** Pairwise correlation of daily moves over 90 days, in the order of `coins`. */
      matrix: (number | null)[][];
      /** Ids asked for that CoinGecko did not return. */
      unknown: string[];
      notes: string[];
    };

export async function loadCompare(ids: string[]): Promise<Compare> {
  let details: CoinDetail[];
  try {
    details = await fetchCoinsByIds(ids);
  } catch (err) {
    return { ok: false, error: err instanceof CoinGeckoError ? err.message : "Could not load those coins." };
  }
  const known = new Set(details.map((d) => d.id));
  const unknown = ids.filter((id) => !known.has(id));
  if (details.length === 0) return { ok: false, error: "CoinGecko has none of those coins." };

  const notes: string[] = [];
  const series = new Map<string, DailyPoint[]>();
  const loaded: SavedHistory[] = [];
  let limited = false;
  for (const id of [...details.map((d) => d.id), "bitcoin"]) {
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
  const btc = series.get("bitcoin") ?? null;

  let mineIds = new Set<string>();
  try {
    const o = await getCryptoOverview();
    mineIds = new Set([...o.holdings.map((h) => h.asset.id), ...o.watches.map((w) => w.asset.id)]);
  } catch {
    // Optional: only used for a small "yours" tag.
  }

  const coins: CompareCoin[] = details.map((detail) => {
    const s = series.get(detail.id) ?? null;
    return {
      detail,
      series: s,
      metrics: researchMetrics(detail, s, btc),
      change90: s ? changeOver(s, 90) : null,
      mine: mineIds.has(detail.id),
    };
  });

  // The matrix covers coins that have history; the others get empty rows and columns.
  const withHistory = coins.filter((c) => c.series);
  const small = correlationMatrix(withHistory.map((c) => ({ id: c.detail.id, points: c.series as DailyPoint[] })), 90);
  const at = new Map(withHistory.map((c, i) => [c.detail.id, i]));
  const matrix = coins.map((a, i) =>
    coins.map((b, j) => {
      if (i === j) return 1;
      const x = at.get(a.detail.id);
      const y = at.get(b.detail.id);
      return x == null || y == null ? null : small[x][y];
    }),
  );
  return { ok: true, coins, matrix, unknown, notes };
}
