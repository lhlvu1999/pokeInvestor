"use server";

import { revalidatePath } from "next/cache";
import { inArray } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { items, transactions } from "@/db/schema";
import { planBundlePurchase } from "@/lib/calc/bundle_plan";
import type { ActionResult } from "./items";
import { applyCatalogPrices } from "./tcg_prices";

const inputSchema = z.object({
  lines: z
    .array(
      z.object({
        itemId: z.string().uuid(),
        quantity: z
          .number()
          .int("Quantity must be a whole number")
          .positive("Quantity must be at least 1"),
        /** What one unit is worth, as typed ("2.5k" works); blank = not known. */
        unitValue: z.string().optional().or(z.literal("")),
      }),
    )
    .min(2, "A bundle has at least two products. For one, use New transaction.")
    .max(100, "A bundle can hold up to 100 products."),
  /** What was paid for the goods, without shipping. */
  goods: z.string().min(1, "Enter what you paid"),
  /** Shipping on the whole purchase (optional). */
  shipping: z.string().optional().or(z.literal("")),
  basis: z.enum(["value", "units"]),
  currency: z.string().length(3),
  occurredAt: z.coerce.date(),
  /** False = paid for but still on the way. Defaults to received. */
  received: z.boolean().optional(),
  note: z.string().trim().max(1500).optional().or(z.literal("")),
});

export type CreateBundlePurchaseInput = z.input<typeof inputSchema>;

export type CreateBundlePurchaseResult = {
  count: number;
  totalMinor: number;
  currency: string;
};

/**
 * Record one price paid for several products as one purchase per product, the price divided
 * between them (see calc/bundle_split). The split is worked out here from the amounts, never
 * taken from the page, so what is saved always adds up to what was paid; calc/bundle_plan
 * holds every rule about whether it can be recorded.
 *
 * All or nothing: every product is checked against its own history first, and the inserts
 * run in a single database transaction. The result is ordinary purchases, each editable or
 * deletable from History if the deal changes.
 */
export async function createBundlePurchase(
  input: CreateBundlePurchaseInput,
): Promise<ActionResult<CreateBundlePurchaseResult>> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid" };
  }
  const ids = parsed.data.lines.map((l) => l.itemId);

  const found = await db
    .select({ id: items.id, name: items.name })
    .from(items)
    .where(inArray(items.id, ids));
  const existing = await db
    .select()
    .from(transactions)
    .where(inArray(transactions.itemId, ids));
  const histories = new Map<string, typeof existing>();
  for (const t of existing) {
    const list = histories.get(t.itemId) ?? [];
    list.push(t);
    histories.set(t.itemId, list);
  }

  const plan = planBundlePurchase(parsed.data, {
    names: new Map(found.map((r) => [r.id, r.name])),
    histories,
  });
  if (!plan.ok) return { ok: false, error: plan.error };

  await db.transaction(async (tx) => {
    await tx.insert(transactions).values(plan.buys);
  });

  // A catalogue-linked product with no price yet gets TCGplayer's market price now, so it
  // is valued from its first purchase. Never fails the purchase.
  try {
    await applyCatalogPrices(ids, { onlyIfUnpriced: true });
  } catch (err) {
    console.error("createBundlePurchase: catalogue price failed", err);
  }

  revalidatePath("/");
  revalidatePath("/items");
  revalidatePath("/history");
  for (const id of ids) revalidatePath(`/items/${id}`);

  return {
    ok: true,
    data: {
      count: plan.buys.length,
      totalMinor: plan.totalMinor,
      currency: plan.currency,
    },
  };
}
