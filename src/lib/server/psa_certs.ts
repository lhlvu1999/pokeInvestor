/**
 * The list behind the "Check slabs against PSA" screen: every graded-looking item with
 * its PSA certificate number, if one is saved. A pure read (no "use server"); the
 * actions that check and save are in `psa_check_actions.ts`.
 */

import { looksGraded } from "@/lib/calc/price_estimate";
import { populationAge } from "@/lib/calc/psa_pop";
import { listItemsWithValuations } from "@/lib/server/items";

export type CertRow = {
  itemId: string;
  name: string;
  /** Units you hold right now. */
  held: number;
  cardNumber: string | null;
  /** The saved PSA certificate number, if any. */
  psaCert: string | null;
  /** The SNKRDUNK grade bucket the slab is linked at, if it is linked. */
  snkrdunkGrade: string | null;
  /** PSA's population kept on the item, and when it was read (ISO time). */
  population: { total: number; higher: number | null; age: string } | null;
};

/** Every slab (and anything that already has a certificate), held ones first, then by name. */
export async function getCertCheckList(): Promise<CertRow[]> {
  const all = await listItemsWithValuations();
  const now = new Date();
  return all
    .filter(({ item }) => item.psaCert != null || looksGraded(item.name, item.tags))
    .map(({ item, valuation }) => ({
      itemId: item.id,
      name: item.name,
      held: valuation.quantity,
      cardNumber: item.cardNumber,
      psaCert: item.psaCert,
      snkrdunkGrade: item.snkrdunkId ? item.snkrdunkGrade : null,
      population:
        item.psaCert != null && item.psaPopTotal != null
          ? {
              total: item.psaPopTotal,
              higher: item.psaPopHigher,
              age: populationAge(item.psaPopAt, now),
            }
          : null,
    }))
    .sort(
      (a, b) =>
        Number(b.held > 0) - Number(a.held > 0) || a.name.localeCompare(b.name),
    );
}
