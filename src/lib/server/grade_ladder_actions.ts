"use server";

/**
 * Read a linked slab's SNKRDUNK page and lay out the lowest ask at every grade the page
 * lists, so the slab's own grade can be seen next to its neighbours. One page, through the
 * same polite one-at-a-time queue as every other SNKRDUNK request, read only when asked
 * for. Nothing is stored and no valuation changes.
 */

import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { items } from "@/db/schema";
import {
  buildLadder,
  ladderNotes,
  type LadderNote,
  type LadderRow,
} from "@/lib/calc/grade_ladder";
import { parseGradePrices, parseProductTitle } from "@/lib/calc/snkrdunk";
import { SnkrdunkError, fetchProductPage } from "@/lib/snkrdunk";
import type { ActionResult } from "./items";

const idSchema = z.string().uuid();

export type GradeLadder = {
  /** The card title the page prints, when it prints one. */
  title: string | null;
  rows: LadderRow[];
  notes: LadderNote[];
};

export async function readGradeLadder(
  itemId: string,
): Promise<ActionResult<GradeLadder>> {
  if (!idSchema.safeParse(itemId).success) {
    return { ok: false, error: "Item not found" };
  }
  const [item] = await db
    .select({
      snkrdunkId: items.snkrdunkId,
      snkrdunkGrade: items.snkrdunkGrade,
    })
    .from(items)
    .where(eq(items.id, itemId))
    .limit(1);
  if (!item) return { ok: false, error: "Item not found" };
  if (!item.snkrdunkId) {
    return { ok: false, error: "This item is not linked to SNKRDUNK." };
  }

  let html: string;
  try {
    html = await fetchProductPage(item.snkrdunkId);
  } catch (err) {
    if (err instanceof SnkrdunkError) return { ok: false, error: err.message };
    throw err;
  }
  const prices = parseGradePrices(html);
  if (prices.size === 0) {
    return {
      ok: false,
      error:
        "Could not find any prices on the SNKRDUNK page (its layout may have changed).",
    };
  }
  const rows = buildLadder(prices, item.snkrdunkGrade);
  return {
    ok: true,
    data: { title: parseProductTitle(html), rows, notes: ladderNotes(rows) },
  };
}
