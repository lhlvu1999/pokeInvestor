"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { items, transactions } from "@/db/schema";
import { isSupportedCurrency } from "@/lib/currency";
import { checkRows, type RowCheck } from "@/lib/calc/import_dupes";
import { itemMatchKey } from "@/lib/import";
import type { ActionResult } from "./items";

const transactionSchema = z.object({
  type: z.enum(["buy", "sell"]),
  quantity: z.number().int().positive(),
  amountMinor: z.number().int().nonnegative(),
  occurredAt: z.coerce.date(),
});

const rowSchema = z.object({
  itemDisplayName: z.string().min(1).max(200),
  transactions: z.array(transactionSchema).min(1).max(2),
  /**
   * The import row (lot) these transactions belong to. Left out, the row gets a lot of its own, as
   * its purchase and sale share one. Set, a sale added later joins the purchase already there; null
   * when that purchase was typed in and so has no lot (a sale then draws on any stock, oldest first).
   */
  lotId: z.string().uuid().nullable().optional(),
});

const importInputSchema = z.object({
  currency: z.string().length(3),
  rows: z.array(rowSchema).min(1).max(2000),
});

export type ImportInput = z.input<typeof importInputSchema>;

export type ImportResult = {
  itemsCreated: number;
  itemsReused: number;
  transactionsInserted: number;
};

/**
 * Atomically import many parsed rows. Items are matched case-insensitively
 * against existing items (and against earlier rows in the same import).
 * The whole import runs inside a single DB transaction.
 */
export async function importParsedRows(
  input: ImportInput,
): Promise<ActionResult<ImportResult>> {
  const parsed = importInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }
  const currency = parsed.data.currency.toUpperCase();
  if (!isSupportedCurrency(currency)) {
    return { ok: false, error: `Unsupported currency: ${currency}` };
  }

  let itemsCreated = 0;
  let itemsReused = 0;
  let transactionsInserted = 0;

  await db.transaction(async (tx) => {
    // Load all existing items, indexed by case-insensitive key.
    const existing = await tx.select().from(items);
    const idByKey = new Map<string, string>();
    for (const it of existing) {
      idByKey.set(itemMatchKey(it.name), it.id);
    }

    // Walk the rows; create-on-miss, then enqueue transactions.
    const txRowsToInsert: {
      itemId: string;
      type: "buy" | "sell";
      quantity: number;
      finalValueCents: number;
      currency: string;
      occurredAt: Date;
      lotId: string | null;
    }[] = [];

    for (const row of parsed.data.rows) {
      const key = itemMatchKey(row.itemDisplayName);
      let itemId = idByKey.get(key);
      if (!itemId) {
        const [created] = await tx
          .insert(items)
          .values({ name: row.itemDisplayName })
          .returning({ id: items.id });
        itemId = created.id;
        idByKey.set(key, itemId);
        itemsCreated += 1;
      } else {
        itemsReused += 1;
      }
      // One lot per source row — buy + (optional) sell share this id so
      // realized profit pairs them exactly, matching the spreadsheet.
      const lotId = row.lotId === undefined ? randomUUID() : row.lotId;
      for (const t of row.transactions) {
        txRowsToInsert.push({
          itemId,
          type: t.type,
          quantity: t.quantity,
          finalValueCents: t.amountMinor,
          currency,
          occurredAt: t.occurredAt,
          lotId,
        });
      }
    }

    if (txRowsToInsert.length > 0) {
      // Batch-insert in chunks to avoid huge single statements.
      const CHUNK = 500;
      for (let i = 0; i < txRowsToInsert.length; i += CHUNK) {
        const chunk = txRowsToInsert.slice(i, i + CHUNK);
        await tx.insert(transactions).values(chunk);
        transactionsInserted += chunk.length;
      }
    }
  });

  revalidatePath("/", "layout");
  return {
    ok: true,
    data: { itemsCreated, itemsReused, transactionsInserted },
  };
}

/**
 * For each row of an import, how it sits against your history (see `calc/import_dupes`): new, a
 * repeat, or partly there. So the preview can leave out what would be entered a second time.
 * Read-only; only transactions in the import's currency are compared.
 */
export async function findImportDuplicates(
  input: ImportInput,
): Promise<ActionResult<RowCheck[]>> {
  const parsed = importInputSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Invalid input",
    };
  }
  const currency = parsed.data.currency.toUpperCase();
  const existing = await db
    .select({
      itemName: items.name,
      type: transactions.type,
      quantity: transactions.quantity,
      amountMinor: transactions.finalValueCents,
      occurredAt: transactions.occurredAt,
      lotId: transactions.lotId,
    })
    .from(transactions)
    .innerJoin(items, eq(transactions.itemId, items.id))
    .where(eq(transactions.currency, currency));
  return {
    ok: true,
    data: checkRows(
      parsed.data.rows.map((r) => ({
        itemName: r.itemDisplayName,
        transactions: r.transactions,
      })),
      existing,
    ),
  };
}
