/** Shared by the crypto actions: make sure a coin has a row before something points at it. */

import { db } from "@/db/client";
import { cryptoAssets } from "@/db/schema";

/** Insert the coin if it is new; true when it was just created. */
export async function ensureAsset(c: { coinId: string; symbol: string; name: string }): Promise<boolean> {
  const rows = await db
    .insert(cryptoAssets)
    .values({ id: c.coinId, symbol: c.symbol.toUpperCase(), name: c.name })
    .onConflictDoNothing()
    .returning({ id: cryptoAssets.id });
  return rows.length > 0;
}
