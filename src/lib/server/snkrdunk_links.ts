/**
 * Loader for the "Link slabs to SNKRDUNK" screen. A pure read (no "use server");
 * the actions that save a link and price from it are `setSnkrdunkLink` and
 * `refreshPriceFromSnkrdunk` in `prices.ts`.
 */

import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { marketPrices } from "@/db/schema";
import { guessSnkrdunkGrade, type SnkrdunkGradeKey } from "@/lib/calc/snkrdunk";
import { looksGraded } from "@/lib/calc/price_estimate";
import { listItemsWithValuations } from "@/lib/server/items";

export type SnkrdunkLinkRow = {
  itemId: string;
  name: string;
  /** Units you hold right now. */
  held: number;
  /** The item's newest price, whoever it came from. */
  priceCents: number | null;
  priceCurrency: string | null;
  priceSource: string | null;
  /** The SNKRDUNK product and grade it is linked to now, if any. */
  linkedId: string | null;
  linkedGrade: string | null;
  /** The grade the name says it is, to pre-select. Null when it doesn't say. */
  guessedGrade: SnkrdunkGradeKey | null;
};

/** Every graded-looking item (slabs), held ones first, then by name. */
export async function getSnkrdunkLinkList(): Promise<SnkrdunkLinkRow[]> {
  const all = await listItemsWithValuations();
  return all
    .filter(({ item }) => looksGraded(item.name, item.tags))
    .map(({ item, valuation, latestPrice }) => ({
      itemId: item.id,
      name: item.name,
      held: valuation.quantity,
      priceCents: latestPrice?.priceCents ?? null,
      priceCurrency: latestPrice?.currency ?? null,
      priceSource: latestPrice?.source ?? null,
      linkedId: item.snkrdunkId,
      linkedGrade: item.snkrdunkGrade,
      guessedGrade: guessSnkrdunkGrade(item.name, item.tags),
    }))
    .sort(
      (a, b) =>
        Number(b.held > 0) - Number(a.held > 0) || a.name.localeCompare(b.name),
    );
}

/** The newest lowest-ask price stored for an item (not its sale-based prices). */
export async function getLastSnkrdunkAsk(
  itemId: string,
): Promise<{ cents: number; currency: string; at: string } | null> {
  const [row] = await db
    .select({
      cents: marketPrices.priceCents,
      currency: marketPrices.currency,
      at: marketPrices.fetchedAt,
    })
    .from(marketPrices)
    .where(and(eq(marketPrices.itemId, itemId), eq(marketPrices.source, "snkrdunk")))
    .orderBy(desc(marketPrices.fetchedAt))
    .limit(1);
  return row ? { cents: row.cents, currency: row.currency, at: row.at.toISOString() } : null;
}
