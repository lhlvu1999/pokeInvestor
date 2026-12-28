/**
 * Crypto: reading holdings and watches, and refreshing coin prices from CoinGecko.
 * A plain module (not "use server"): reached from the page, the actions and the cron route.
 */

import { asc, eq, inArray } from "drizzle-orm";
import { db } from "@/db/client";
import {
  cryptoAssets,
  cryptoTransactions,
  cryptoWatches,
  type CryptoAsset,
  type CryptoTransaction,
  type CryptoWatch,
} from "@/db/schema";
import {
  computePosition,
  valuePosition,
  DUST,
  type Position,
  type Valued,
} from "@/lib/calc/crypto";
import { fetchPrices, CoinGeckoError } from "@/lib/coingecko";

export type CryptoHolding = {
  asset: CryptoAsset;
  position: Position;
  valued: Valued;
  transactions: CryptoTransaction[];
};

export type CryptoOverview = {
  /** Coins still held, biggest value first (priced ones before unpriced). */
  holdings: CryptoHolding[];
  /** Coins fully sold, kept for their realized profit. */
  closed: CryptoHolding[];
  watches: { watch: CryptoWatch; asset: CryptoAsset }[];
  totals: {
    valueCents: number;
    costCents: number;
    unrealizedCents: number;
    realizedCents: number;
    /** Held coins with no price yet: their value is missing from the totals. */
    unpriced: number;
  };
  /** Oldest price reading among coins you hold or watch; null if none. */
  oldestPriceAt: Date | null;
};

export async function getCryptoOverview(): Promise<CryptoOverview> {
  const [assets, txs, watches] = await Promise.all([
    db.select().from(cryptoAssets),
    db.select().from(cryptoTransactions).orderBy(asc(cryptoTransactions.occurredOn)),
    db.select().from(cryptoWatches).orderBy(asc(cryptoWatches.addedAt)),
  ]);

  const byAsset = new Map<string, CryptoTransaction[]>();
  for (const t of txs) {
    const list = byAsset.get(t.assetId) ?? [];
    list.push(t);
    byAsset.set(t.assetId, list);
  }

  const holdings: CryptoHolding[] = [];
  const closed: CryptoHolding[] = [];
  for (const asset of assets) {
    const transactions = byAsset.get(asset.id) ?? [];
    if (transactions.length === 0) continue;
    const position = computePosition(transactions);
    const valued = valuePosition(position, asset.priceUsd);
    (position.quantity > DUST ? holdings : closed).push({ asset, position, valued, transactions });
  }
  holdings.sort(
    (a, b) =>
      (b.valued.valueCents ?? -1) - (a.valued.valueCents ?? -1) ||
      a.asset.name.localeCompare(b.asset.name),
  );

  const assetById = new Map(assets.map((a) => [a.id, a]));
  const watchRows = watches.flatMap((w) => {
    const asset = assetById.get(w.assetId);
    return asset ? [{ watch: w, asset }] : [];
  });

  const totals = { valueCents: 0, costCents: 0, unrealizedCents: 0, realizedCents: 0, unpriced: 0 };
  for (const h of [...holdings, ...closed]) totals.realizedCents += h.position.realizedCents;
  for (const h of holdings) {
    if (h.valued.valueCents == null) {
      totals.unpriced += 1;
      continue;
    }
    totals.valueCents += h.valued.valueCents;
    totals.costCents += h.position.costCents;
    totals.unrealizedCents += h.valued.unrealizedCents ?? 0;
  }

  const live = new Set([...holdings.map((h) => h.asset.id), ...watchRows.map((w) => w.asset.id)]);
  let oldest: Date | null = null;
  for (const id of live) {
    const at = assetById.get(id)?.priceAt ?? null;
    if (at == null) return { holdings, closed, watches: watchRows, totals, oldestPriceAt: null };
    if (oldest == null || at < oldest) oldest = at;
  }
  return { holdings, closed, watches: watchRows, totals, oldestPriceAt: oldest };
}

export type CryptoRefresh =
  | { ok: true; asked: number; updated: number; missing: string[] }
  | { ok: false; error: string };

/**
 * Read today's price for every coin you hold or watch (one request) and save it.
 * A coin CoinGecko returns no price for keeps its last price. Never throws.
 */
export async function refreshCryptoPrices(): Promise<CryptoRefresh> {
  try {
    const [held, watched] = await Promise.all([
      db.selectDistinct({ id: cryptoTransactions.assetId }).from(cryptoTransactions),
      db.selectDistinct({ id: cryptoWatches.assetId }).from(cryptoWatches),
    ]);
    const ids = [...new Set([...held, ...watched].map((r) => r.id))];
    if (ids.length === 0) return { ok: true, asked: 0, updated: 0, missing: [] };

    const prices = await fetchPrices(ids);
    const now = new Date();
    for (const [id, p] of prices) {
      await db
        .update(cryptoAssets)
        .set({ priceUsd: p.priceUsd, change24hPct: p.change24hPct, priceAt: now })
        .where(eq(cryptoAssets.id, id));
    }
    const missing = ids.filter((id) => !prices.has(id));
    return { ok: true, asked: ids.length, updated: prices.size, missing };
  } catch (err) {
    const error =
      err instanceof CoinGeckoError ? err.message : "Could not refresh crypto prices.";
    if (!(err instanceof CoinGeckoError)) console.error("[crypto] refresh failed:", err);
    return { ok: false, error };
  }
}

/** Save one coin's first price right after you add it, so it shows a value at once. Best effort. */
export async function primeAssetPrice(id: string): Promise<void> {
  try {
    const p = (await fetchPrices([id])).get(id);
    if (!p) return;
    await db
      .update(cryptoAssets)
      .set({ priceUsd: p.priceUsd, change24hPct: p.change24hPct, priceAt: new Date() })
      .where(eq(cryptoAssets.id, id));
  } catch {
    // The page says "no price yet" and the next refresh fills it.
  }
}

export async function assetsByIds(ids: string[]): Promise<CryptoAsset[]> {
  if (ids.length === 0) return [];
  return db.select().from(cryptoAssets).where(inArray(cryptoAssets.id, ids));
}
