/**
 * Years of daily closes for the simulator, saved in the database. The first request for a coin reads
 * its whole history from Binance (a few requests); after that only the newest days are topped up, at
 * most every 6 hours. If Binance cannot be reached, saved prices are used and marked as older. A plain
 * module (not "use server").
 */

import { asc, eq, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { cryptoLongHistory, cryptoLongMeta } from "@/db/schema";
import { mergeDaily, pairFor } from "@/lib/calc/binance";
import type { DailyPoint } from "@/lib/calc/crypto_analysis";
import { fromRows, isFresh, toRows } from "@/lib/calc/crypto_history";
import { BinanceError, fetchFullHistory, fetchRecent } from "@/lib/binance";

const FRESH_MS = 6 * 3_600_000;
const DAY = 86_400_000;
/** Insert this many rows per statement (3 values each, far under the driver's limit). */
const CHUNK = 1000;

export type LongHistory = {
  points: DailyPoint[];
  source: "saved" | "network" | "stale";
  fetchedAt: Date | null;
};

async function readSaved(id: string) {
  const [rows, meta] = await Promise.all([
    db
      .select({ day: cryptoLongHistory.day, price: cryptoLongHistory.priceUsd })
      .from(cryptoLongHistory)
      .where(eq(cryptoLongHistory.coinId, id))
      .orderBy(asc(cryptoLongHistory.day)),
    db.select().from(cryptoLongMeta).where(eq(cryptoLongMeta.coinId, id)).limit(1),
  ]);
  return { points: fromRows(rows), fetchedAt: meta[0]?.fetchedAt ?? null };
}

async function save(id: string, points: DailyPoint[], now: number): Promise<void> {
  const rows = toRows(points);
  for (let i = 0; i < rows.length; i += CHUNK) {
    await db
      .insert(cryptoLongHistory)
      .values(rows.slice(i, i + CHUNK).map((r) => ({ coinId: id, day: r.day, priceUsd: r.price })))
      .onConflictDoUpdate({
        target: [cryptoLongHistory.coinId, cryptoLongHistory.day],
        set: { priceUsd: sql`excluded.price_usd` },
      });
  }
  await db
    .insert(cryptoLongMeta)
    .values({ coinId: id, fetchedAt: new Date(now) })
    .onConflictDoUpdate({ target: cryptoLongMeta.coinId, set: { fetchedAt: new Date(now) } });
}

/** Daily closes from the coin's first day. Throws a BinanceError when the coin is unsupported or nothing is saved and Binance cannot be reached. */
export async function loadLongHistory(id: string, now = Date.now()): Promise<LongHistory> {
  if (!pairFor(id)) throw new BinanceError("That coin is not in the simulator's list.", "unsupported");

  let saved: Awaited<ReturnType<typeof readSaved>>;
  try {
    saved = await readSaved(id);
  } catch (err) {
    // Tables not there yet (database not synced): read straight from Binance, as every time before.
    console.error("[crypto] saved long history unavailable, asking Binance directly:", err);
    return { points: await fetchFullHistory(id), source: "network", fetchedAt: new Date(now) };
  }

  const have = saved.points.length >= 30;
  if (have && isFresh(saved.fetchedAt, now, FRESH_MS)) return { ...saved, source: "saved" };

  try {
    if (have) {
      const lastT = saved.points[saved.points.length - 1].t;
      const gapDays = Math.ceil((now - lastT) / DAY) + 2;
      if (gapDays <= 900) {
        const recent = await fetchRecent(id, gapDays);
        const merged = mergeDaily(saved.points, recent);
        await save(id, recent, now).catch((e) => console.error("[crypto] could not save recent closes:", e));
        return { points: merged, source: "network", fetchedAt: new Date(now) };
      }
    }
    const full = await fetchFullHistory(id);
    await save(id, full, now).catch((e) => console.error("[crypto] could not save long history:", e));
    return { points: full, source: "network", fetchedAt: new Date(now) };
  } catch (err) {
    if (have) return { ...saved, source: "stale" };
    throw err;
  }
}
