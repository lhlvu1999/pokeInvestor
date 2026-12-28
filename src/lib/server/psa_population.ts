/**
 * The columns that hold a slab's PSA population, for an insert or an update. A plain
 * module (not "use server"): `items.ts` and `psa_check_actions.ts` both use it.
 */

import type { Population } from "@/lib/calc/psa_pop";

export type PopulationColumns = {
  psaPopTotal: number | null;
  psaPopHigher: number | null;
  psaPopAt: Date | null;
};

/** The population and the time it was read, or all three cleared when there is none. */
export function populationColumns(
  p: Population | null,
  now: Date = new Date(),
): PopulationColumns {
  return p
    ? { psaPopTotal: p.total, psaPopHigher: p.higher, psaPopAt: now }
    : { psaPopTotal: null, psaPopHigher: null, psaPopAt: null };
}
