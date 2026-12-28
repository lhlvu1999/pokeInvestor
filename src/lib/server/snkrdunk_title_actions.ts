"use server";

import { revalidatePath } from "next/cache";
import { inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { items } from "@/db/schema";
import { parseProductTitle } from "@/lib/calc/snkrdunk";
import { SnkrdunkError, fetchProductPage } from "@/lib/snkrdunk";
import type { ActionResult } from "./items";

const idsSchema = z.array(z.string().uuid()).min(1).max(10);

export type TitleOutcome = {
  itemId: string;
  status: "read" | "no_title" | "error";
  /** The title that was read (and kept), for status "read". */
  title?: string;
  message?: string;
};

/**
 * Read the card title of a few linked slabs from their SNKRDUNK pages, so the links can
 * be checked. One page each, through the same polite one-at-a-time queue as every other
 * SNKRDUNK request. Nothing about a price is read or stored. A refusal from the site
 * (rate limit, block) stops the batch.
 */
export async function readSnkrdunkTitles(
  itemIds: string[],
): Promise<ActionResult<{ outcomes: TitleOutcome[]; stop: boolean }>> {
  const parsed = idsSchema.safeParse(itemIds);
  if (!parsed.success) return { ok: false, error: "Nothing to read." };

  const rows = await db
    .select({ id: items.id, snkrdunkId: items.snkrdunkId })
    .from(items)
    .where(inArray(items.id, parsed.data));
  const byId = new Map(rows.map((r) => [r.id, r.snkrdunkId]));

  const outcomes: TitleOutcome[] = [];
  let stop = false;
  for (const itemId of parsed.data) {
    const cardId = byId.get(itemId);
    if (!cardId) {
      outcomes.push({ itemId, status: "error", message: "Not linked to SNKRDUNK." });
      continue;
    }
    try {
      const title = parseProductTitle(await fetchProductPage(cardId));
      if (!title) {
        outcomes.push({ itemId, status: "no_title" });
        continue;
      }
      await db
        .update(items)
        .set({ snkrdunkTitle: title })
        .where(inArray(items.id, [itemId]));
      outcomes.push({ itemId, status: "read", title });
    } catch (err) {
      const message = err instanceof SnkrdunkError ? err.message : "SNKRDUNK fetch failed";
      outcomes.push({ itemId, status: "error", message });
      // A refusal won't fix itself mid-run.
      if (err instanceof SnkrdunkError && (err.httpStatus === 403 || err.httpStatus === 429)) {
        stop = true;
        break;
      }
    }
  }
  revalidatePath("/items/snkrdunk");
  return { ok: true, data: { outcomes, stop } };
}
