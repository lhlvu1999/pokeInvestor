"use server";

import { revalidatePath } from "next/cache";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { marketPrices, priceHolds } from "@/db/schema";
import type { ActionResult } from "./items";

const idSchema = z.string().uuid();

function refreshPages(itemId: string) {
  revalidatePath("/");
  revalidatePath("/items");
  revalidatePath("/items/held-prices");
  revalidatePath(`/items/${itemId}`);
}

/**
 * Accept a held price: it is stored as the item's price from now on (as of now, so it
 * is the newest price and takes effect straight away).
 */
export async function approveHeldPrice(
  holdId: string,
): Promise<ActionResult<{ itemId: string }>> {
  const id = idSchema.safeParse(holdId);
  if (!id.success) return { ok: false, error: "Unknown held price." };

  const result = await db.transaction(async (tx) => {
    const [hold] = await tx
      .update(priceHolds)
      .set({ status: "approved", resolvedAt: new Date() })
      .where(and(eq(priceHolds.id, id.data), eq(priceHolds.status, "pending")))
      .returning();
    if (!hold) return null;
    await tx.insert(marketPrices).values({
      itemId: hold.itemId,
      priceCents: hold.priceCents,
      currency: hold.currency,
      source: hold.source,
    });
    return hold.itemId;
  });
  if (!result) return { ok: false, error: "That price was already settled." };
  refreshPages(result);
  return { ok: true, data: { itemId: result } };
}

/** Throw a held price away. The item keeps its current price. */
export async function rejectHeldPrice(
  holdId: string,
): Promise<ActionResult<{ itemId: string }>> {
  const id = idSchema.safeParse(holdId);
  if (!id.success) return { ok: false, error: "Unknown held price." };

  const [hold] = await db
    .update(priceHolds)
    .set({ status: "rejected", resolvedAt: new Date() })
    .where(and(eq(priceHolds.id, id.data), eq(priceHolds.status, "pending")))
    .returning();
  if (!hold) return { ok: false, error: "That price was already settled." };
  refreshPages(hold.itemId);
  return { ok: true, data: { itemId: hold.itemId } };
}
