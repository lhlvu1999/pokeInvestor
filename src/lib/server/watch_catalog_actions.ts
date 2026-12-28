"use server";

/**
 * Follow a sealed product from the catalogue on a watchlist entry that already exists,
 * or stop following it. The price is TCGplayer's market price in US dollars, kept daily
 * by the catalogue sync, so nothing is fetched here.
 */

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { watchlistItems, type WatchlistItem } from "@/db/schema";
import { parseAmountLoose } from "@/lib/currency";
import { ASK_CURRENCY } from "@/lib/calc/watch_ask";
import type { ActionResult } from "./items";
import { findCatalogDuplicate, findSealedProduct } from "./watch_catalog";

const followSchema = z.object({
  entryId: z.string().uuid(),
  productId: z.number().int().positive(),
  /** US dollars, shorthand allowed ("120", "1.5k"). Blank removes the target. */
  targetBuyPrice: z.string().trim(),
});

export type FollowInput = z.input<typeof followSchema>;

export async function followInCatalogue(
  input: FollowInput,
): Promise<ActionResult<WatchlistItem>> {
  const parsed = followSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Pick a sealed product." };
  const { entryId, productId, targetBuyPrice } = parsed.data;

  const [entry] = await db
    .select()
    .from(watchlistItems)
    .where(eq(watchlistItems.id, entryId))
    .limit(1);
  if (!entry) return { ok: false, error: "Not found" };
  if (entry.hitAt) return { ok: false, error: "This entry is already marked as bought." };
  if (entry.snkrdunkId) {
    return {
      ok: false,
      error: "This entry follows a SNKRDUNK card. Stop that first: an entry follows one price.",
    };
  }
  if (!(await findSealedProduct(productId))) {
    return { ok: false, error: "That is not a sealed product in the catalogue." };
  }
  const dup = await findCatalogDuplicate(productId, entryId);
  if (dup) return { ok: false, error: `Already watching this product: "${dup}".` };

  let targetCents: number | null = null;
  if (targetBuyPrice !== "") {
    try {
      targetCents = parseAmountLoose(targetBuyPrice, ASK_CURRENCY);
    } catch (err) {
      return { ok: false, error: err instanceof Error ? err.message : "Invalid target price" };
    }
    if (targetCents <= 0) return { ok: false, error: "Target price must be positive." };
  }

  const targetChanged =
    entry.currency !== ASK_CURRENCY || entry.targetBuyPriceCents !== targetCents;
  const [updated] = await db
    .update(watchlistItems)
    .set({
      catalogProductId: productId,
      currency: ASK_CURRENCY,
      targetBuyPriceCents: targetCents,
      // A new target, or a different product, alerts afresh.
      ...(targetChanged || entry.catalogProductId !== productId
        ? { targetAlertedAt: null }
        : {}),
      ...(entry.catalogProductId !== productId ? { stageAlertedAt: null } : {}),
    })
    .where(eq(watchlistItems.id, entryId))
    .returning();
  revalidatePath("/watchlist");
  revalidatePath("/");
  return { ok: true, data: updated };
}

/** Stop following the catalogue product. The target stays as you set it (in US dollars). */
export async function stopFollowingInCatalogue(
  entryId: string,
): Promise<ActionResult<WatchlistItem>> {
  if (!z.string().uuid().safeParse(entryId).success) return { ok: false, error: "Not found" };
  const [updated] = await db
    .update(watchlistItems)
    .set({ catalogProductId: null, targetAlertedAt: null })
    .where(eq(watchlistItems.id, entryId))
    .returning();
  if (!updated) return { ok: false, error: "Not found" };
  revalidatePath("/watchlist");
  revalidatePath("/");
  return { ok: true, data: updated };
}
