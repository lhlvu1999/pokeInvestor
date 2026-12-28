/**
 * Daily coin prices kept in the database. A page asks here, not CoinGecko: saved prices that are
 * recent enough are used as they are; older ones are refreshed (a few requests a minute at most);
 * and when CoinGecko cannot be asked, whatever was saved is shown, marked as older, instead of an
 * empty chart. A plain module (not "use server").
 */

import { and, asc, eq, gte, lt, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { cryptoHistoryMeta, cryptoPriceHistory, cryptoTransactions, cryptoWatches } from "@/db/schema";
import type { DailyPoint } from "@/lib/calc/crypto_analysis";
import { fromRows, isFresh, keepFrom, RefreshBudget, savedAgo, toRows } from "@/lib/calc/crypto_history";
import { CoinGeckoError, fetchDailyYear, hasApiKey } from "@/lib/coingecko";

const budget = new RefreshBudget();

export type SavedHistory = {
  points: DailyPoint[];
  /** "saved": fresh enough, nothing asked. "network": just read from CoinGecko. "stale": CoinGecko could not be asked, older saved prices shown. */
  source: "saved" | "network" | "stale";
  fetchedAt: Date | null;
};

async function readSaved(id: string, now: number) {
  const [rows, meta] = await Promise.all([
    db
      .select({ day: cryptoPriceHistory.day, price: cryptoPriceHistory.priceUsd })
      .from(cryptoPriceHistory)
      .where(and(eq(cryptoPriceHistory.coinId, id), gte(cryptoPriceHistory.day, keepFrom(now))))
      .orderBy(asc(cryptoPriceHistory.day)),
    db.select().from(cryptoHistoryMeta).where(eq(cryptoHistoryMeta.coinId, id)).limit(1),
  ]);
  return { rows, fetchedAt: meta[0]?.fetchedAt ?? null };
}

async function save(id: string, points: DailyPoint[], now: number): Promise<void> {
  const rows = toRows(points).filter((r) => r.day >= keepFrom(now));
  if (rows.length === 0) return;
  await db
    .insert(cryptoPriceHistory)
    .values(rows.map((r) => ({ coinId: id, day: r.day, priceUsd: r.price })))
    .onConflictDoUpdate({
      target: [cryptoPriceHistory.coinId, cryptoPriceHistory.day],
      set: { priceUsd: sql`excluded.price_usd` },
    });
  await db.delete(cryptoPriceHistory).where(and(eq(cryptoPriceHistory.coinId, id), lt(cryptoPriceHistory.day, keepFrom(now))));
  await db
    .insert(cryptoHistoryMeta)
    .values({ coinId: id, fetchedAt: new Date(now) })
    .onConflictDoUpdate({ target: cryptoHistoryMeta.coinId, set: { fetchedAt: new Date(now) } });
}

/**
 * A year of daily prices for one coin. Throws only when there is nothing saved and CoinGecko
 * cannot be asked. `ignoreBudget` is for the scheduled warm-up, which paces itself.
 */
export async function loadDailyYear(id: string, opts: { now?: number; ignoreBudget?: boolean } = {}): Promise<SavedHistory> {
  const now = opts.now ?? Date.now();
  let saved: Awaited<ReturnType<typeof readSaved>>;
  try {
    saved = await readSaved(id, now);
  } catch (err) {
    // The saved-prices tables are not there yet (database not synced): ask CoinGecko directly, as before.
    console.error("[crypto] saved prices unavailable, asking CoinGecko directly:", err);
    return { points: fromRows(toRows(await fetchDailyYear(id))), source: "network", fetchedAt: new Date(now) };
  }
  const { rows, fetchedAt } = saved;
  const have = rows.length >= 2;

  if (have && isFresh(fetchedAt, now)) return { points: fromRows(rows), source: "saved", fetchedAt };
  // Out of allowance for this minute: show what is saved rather than add to a rate limit.
  if (have && !opts.ignoreBudget && !budget.take(now)) return { points: fromRows(rows), source: "stale", fetchedAt };
  if (!have) budget.take(now);

  try {
    const fresh = await fetchDailyYear(id);
    // Saving is a convenience: a failure here must not hide prices we already have in hand.
    await save(id, fresh, now).catch((err) => console.error("[crypto] could not save daily prices:", err));
    return { points: fromRows(toRows(fresh)), source: "network", fetchedAt: new Date(now) };
  } catch (err) {
    if (have) return { points: fromRows(rows), source: "stale", fetchedAt };
    throw err;
  }
}

/** A note for the page when any of these histories is older than half a day, else null. */
export function staleNote(list: ReadonlyArray<SavedHistory>, now = Date.now()): string | null {
  const old = list.filter((h) => h.source === "stale" && h.fetchedAt && now - h.fetchedAt.getTime() > 12 * 3_600_000);
  if (old.length === 0) return null;
  const oldest = old.reduce((a, b) => ((a.fetchedAt as Date) < (b.fetchedAt as Date) ? a : b));
  return `Some price history is from ${savedAgo(oldest.fetchedAt as Date, now)}, because CoinGecko was busy. It refreshes by itself.`;
}

export type WarmResult = { fresh: number; refreshed: number; failed: number; stoppedEarly: boolean };

/**
 * Bring the saved prices of every coin you hold or watch (and Bitcoin, used for comparisons) up to
 * date, one request at a time and spaced out to stay inside CoinGecko's limit. Runs from the daily
 * schedule so pages open on saved prices. Never throws.
 */
export async function warmCryptoHistory(opts: { budgetMs?: number } = {}): Promise<WarmResult> {
  const out: WarmResult = { fresh: 0, refreshed: 0, failed: 0, stoppedEarly: false };
  const started = Date.now();
  const limit = opts.budgetMs ?? 150_000;
  // About 4 a minute without a key, much faster with one.
  const spacing = hasApiKey() ? 800 : 15_000;
  try {
    const [held, watched] = await Promise.all([
      db.selectDistinct({ id: cryptoTransactions.assetId }).from(cryptoTransactions),
      db.selectDistinct({ id: cryptoWatches.assetId }).from(cryptoWatches),
    ]);
    const ids = [...new Set([...held, ...watched].map((r) => r.id).concat("bitcoin"))].slice(0, 20);
    for (const id of ids) {
      if (Date.now() - started > limit) {
        out.stoppedEarly = true;
        break;
      }
      try {
        const h = await loadDailyYear(id, { ignoreBudget: true });
        if (h.source === "network") {
          out.refreshed += 1;
          await new Promise((r) => setTimeout(r, spacing));
        } else if (h.source === "stale") out.failed += 1;
        else out.fresh += 1;
      } catch (err) {
        out.failed += 1;
        if (err instanceof CoinGeckoError && err.httpStatus === 429) {
          out.stoppedEarly = true;
          break;
        }
      }
    }
  } catch (err) {
    console.error("[crypto] history warm-up failed:", err);
  }
  return out;
}
