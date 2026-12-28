"use server";

/**
 * Check a slab you already own against its PSA certificate, and keep the certificate
 * number on the item. Checking reads from PSA and saves nothing; saving is a separate
 * step, and anything beyond the certificate number (the name, the SNKRDUNK grade) is
 * changed only when it is asked for.
 */

import { revalidatePath } from "next/cache";
import { and, eq, ne } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { items } from "@/db/schema";
import { parseCertNumber } from "@/lib/calc/psa";
import { checkSlab, type CheckResult } from "@/lib/calc/psa_check";
import {
  parsePopulation,
  populationChange,
  populationOf,
  type Population,
} from "@/lib/calc/psa_pop";
import { isSnkrdunkGrade } from "@/lib/calc/snkrdunk";
import { describeHold } from "@/lib/calc/price_guard";
import { formatAmount } from "@/lib/currency";
import { itemMatchKey } from "@/lib/import";
import { renameItem, type ActionResult } from "./items";
import { populationColumns } from "./psa_population";
import { refreshPriceFromSnkrdunk } from "./prices";
import { lookupCertDetails, type CertDetails } from "./psa_lookup";

const idSchema = z.string().uuid();

/** Another item that already carries this certificate number, if any. */
async function certTakenBy(
  certNumber: string,
  exceptItemId: string,
): Promise<{ id: string; name: string } | null> {
  const [other] = await db
    .select({ id: items.id, name: items.name })
    .from(items)
    .where(and(eq(items.psaCert, certNumber), ne(items.id, exceptItemId)))
    .limit(1);
  return other ?? null;
}

export type SlabCheck = {
  details: CertDetails;
  check: CheckResult;
  /** Another item with the same certificate number. One slab should be one item. */
  clash: { id: string; name: string } | null;
};

/** Ask PSA about a certificate and compare its record with the item. Saves nothing. */
export async function checkSlabCert(
  itemId: string,
  certInput: string,
): Promise<ActionResult<SlabCheck>> {
  if (!idSchema.safeParse(itemId).success) return { ok: false, error: "Item not found" };
  const [item] = await db
    .select({
      name: items.name,
      cardNumber: items.cardNumber,
      snkrdunkId: items.snkrdunkId,
      snkrdunkGrade: items.snkrdunkGrade,
    })
    .from(items)
    .where(eq(items.id, itemId))
    .limit(1);
  if (!item) return { ok: false, error: "Item not found" };

  const found = await lookupCertDetails(certInput);
  if (!found.ok) return found;
  const { certNumber, ...details } = found.data;

  return {
    ok: true,
    data: {
      details,
      check: checkSlab(
        {
          name: item.name,
          cardNumber: item.cardNumber,
          snkrdunkGrade: item.snkrdunkId ? item.snkrdunkGrade : null,
        },
        details.cert,
      ),
      clash: await certTakenBy(certNumber, itemId),
    },
  };
}

const saveSchema = z.object({
  itemId: z.string().uuid(),
  certNumber: z.string(),
  /** Rename the item to this (PSA's details in the app's slab form). */
  newName: z.string().trim().min(1).max(200).nullable().optional(),
  /** Move the SNKRDUNK link to this grade (what PSA graded it). */
  snkrdunkGrade: z.string().nullable().optional(),
  /** PSA's population from the check just made (checked before it is stored). */
  population: z.unknown().optional(),
});

export type SaveSlabCertInput = z.input<typeof saveSchema>;

/** A stored population and when it was read (ISO time). */
export type StoredPopulation = Population & { readAt: string };

export type SaveSlabCertResult = {
  certNumber: string;
  /** The population now kept on the item; null when none has been read. */
  population: StoredPopulation | null;
  renamed: boolean;
  regraded: boolean;
  /** Plain-language notes about the optional changes: what happened, or why one was skipped. */
  notes: string[];
};

/**
 * Keep the certificate number on the item. A different certificate already on this item
 * is replaced. Optionally also renames the item and moves its SNKRDUNK link to the
 * grade PSA gave, then re-reads the SNKRDUNK ask at that grade.
 */
export async function saveSlabCert(
  input: SaveSlabCertInput,
): Promise<ActionResult<SaveSlabCertResult>> {
  const parsed = saveSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Nothing to save." };
  const { itemId, newName, snkrdunkGrade } = parsed.data;
  const population = parsePopulation(parsed.data.population);
  const certNumber = parseCertNumber(parsed.data.certNumber);
  if (!certNumber) {
    return {
      ok: false,
      error: "Enter the certificate number printed on the PSA label (7 to 9 digits).",
    };
  }

  const [item] = await db
    .select({
      id: items.id,
      name: items.name,
      snkrdunkId: items.snkrdunkId,
      psaCert: items.psaCert,
      popTotal: items.psaPopTotal,
      popHigher: items.psaPopHigher,
      popAt: items.psaPopAt,
    })
    .from(items)
    .where(eq(items.id, itemId))
    .limit(1);
  if (!item) return { ok: false, error: "Item not found" };

  const clash = await certTakenBy(certNumber, itemId);
  if (clash) {
    return {
      ok: false,
      error: `Certificate ${certNumber} is already on "${clash.name}". One slab should be one item.`,
    };
  }

  // A population describes one certificate. The one just read replaces what was kept; a
  // different certificate with none read leaves the old slab's count behind, so it is cleared.
  const now = new Date();
  const popColumns = population
    ? populationColumns(population, now)
    : item.psaCert !== certNumber
      ? populationColumns(null)
      : {};
  await db
    .update(items)
    .set({ psaCert: certNumber, ...popColumns })
    .where(eq(items.id, itemId));
  const kept: StoredPopulation | null = population
    ? { ...population, readAt: now.toISOString() }
    : item.psaCert === certNumber && item.popTotal != null && item.popAt
      ? {
          total: item.popTotal,
          higher: item.popHigher,
          readAt: item.popAt.toISOString(),
        }
      : null;

  const notes: string[] = [];
  let renamed = false;
  let regraded = false;

  if (newName && newName !== item.name) {
    // A rename into another item's name would merge the two, which is not what a
    // name fix means. So it is done only when the name is free.
    const others = await db
      .select({ name: items.name })
      .from(items)
      .where(ne(items.id, itemId));
    const key = itemMatchKey(newName);
    if (others.some((o) => itemMatchKey(o.name) === key)) {
      notes.push(`Not renamed: another item is already called "${newName}".`);
    } else {
      const res = await renameItem({ id: itemId, newName });
      if (res.ok) {
        renamed = true;
        notes.push(`Renamed to "${newName}".`);
      } else {
        notes.push(`Not renamed: ${res.error}`);
      }
    }
  }

  if (snkrdunkGrade) {
    if (!isSnkrdunkGrade(snkrdunkGrade)) {
      notes.push("SNKRDUNK grade not changed: unknown grade.");
    } else if (!item.snkrdunkId) {
      notes.push("SNKRDUNK grade not changed: the slab is not linked to SNKRDUNK.");
    } else {
      await db
        .update(items)
        .set({ snkrdunkGrade })
        .where(eq(items.id, itemId));
      regraded = true;
      // Price it at the new grade now, instead of leaving the old grade's price standing.
      const priced = await refreshPriceFromSnkrdunk(itemId);
      if (!priced.ok) {
        notes.push(`SNKRDUNK grade changed. Its price could not be read yet: ${priced.error}`);
      } else if (priced.data.held) {
        notes.push(
          `SNKRDUNK grade changed. ${describeHold("snkrdunk", priced.data.currency, priced.data.held)} Approve it under Held prices once you have looked.`,
        );
      } else if (!priced.data.saved) {
        // Valued at a typed sale: the ask was read but not stored, so the price did not change.
        notes.push(
          `SNKRDUNK grade changed, but this slab is valued at the SNKRDUNK sale you entered (at its old grade), so its price did not change. Update the sale on its page, or switch it back to the lowest ask (now ${formatAmount(priced.data.priceCents, priced.data.currency)}).`,
        );
      } else {
        notes.push(
          `SNKRDUNK grade changed; it is now priced at ${formatAmount(priced.data.priceCents, priced.data.currency)}.`,
        );
      }
    }
  }

  revalidatePath("/items");
  revalidatePath("/items/psa-certs");
  revalidatePath(`/items/${itemId}`);
  revalidatePath("/");
  return {
    ok: true,
    data: { certNumber, population: kept, renamed, regraded, notes },
  };
}

/** Forget the certificate number saved on an item. */
export async function clearSlabCert(itemId: string): Promise<ActionResult<null>> {
  if (!idSchema.safeParse(itemId).success) return { ok: false, error: "Item not found" };
  await db
    .update(items)
    .set({ psaCert: null, ...populationColumns(null) })
    .where(eq(items.id, itemId));
  revalidatePath("/items/psa-certs");
  revalidatePath(`/items/${itemId}`);
  return { ok: true, data: null };
}

export type PopulationRefresh = {
  population: StoredPopulation;
  /** How the count moved since the last read, when there was one. */
  change: string | null;
};

/**
 * Read PSA's population again for the certificate saved on an item and keep it. One PSA
 * lookup, made only when asked for (the free plan allows 100 a day).
 */
export async function refreshSlabPopulation(
  itemId: string,
): Promise<ActionResult<PopulationRefresh>> {
  if (!idSchema.safeParse(itemId).success) return { ok: false, error: "Item not found" };
  const [item] = await db
    .select({ psaCert: items.psaCert, popTotal: items.psaPopTotal })
    .from(items)
    .where(eq(items.id, itemId))
    .limit(1);
  if (!item) return { ok: false, error: "Item not found" };
  if (!item.psaCert) {
    return { ok: false, error: "No PSA certificate is saved on this item." };
  }

  const found = await lookupCertDetails(item.psaCert);
  if (!found.ok) return found;
  const population = populationOf(found.data.cert);
  if (!population) {
    return { ok: false, error: "PSA gave no population for this certificate." };
  }

  const now = new Date();
  await db
    .update(items)
    .set(populationColumns(population, now))
    .where(eq(items.id, itemId));
  revalidatePath("/items/psa-certs");
  revalidatePath(`/items/${itemId}`);
  return {
    ok: true,
    data: {
      population: { ...population, readAt: now.toISOString() },
      change: populationChange(item.popTotal, population.total),
    },
  };
}
