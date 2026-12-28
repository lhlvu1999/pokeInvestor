/**
 * PSA population kept on a slab (pure: no network, no database).
 *
 * PSA's record of a certificate says how many copies of that card it has graded at the
 * same grade (`TotalPopulation`) and how many at a higher grade (`PopulationHigher`).
 * The cert lookup used to show this once and forget it. It is kept on the item with the
 * time it was read, because the count only grows: it is a fact about the slab you can
 * come back to, with its age beside it, and a re-read can say how much it has moved.
 *
 * A population is a description of how common a slab is, not a price signal, and the
 * wording here stays on the facts.
 */

import { formatAge } from "./relative_time";
import type { PsaCert } from "./psa";

export type Population = {
  /** Copies PSA has graded at this grade. */
  total: number;
  /** Copies PSA has graded at a higher grade; null when PSA did not say. */
  higher: number | null;
};

/** Counts are plain non-negative whole numbers; anything else is not a population. */
const MAX_COUNT = 10_000_000;

function isCount(v: unknown): v is number {
  return (
    typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= MAX_COUNT
  );
}

/** The population in a cert lookup, or null when PSA gave no total. */
export function populationOf(
  cert: Pick<PsaCert, "totalPopulation" | "populationHigher">,
): Population | null {
  if (!isCount(cert.totalPopulation)) return null;
  return {
    total: cert.totalPopulation,
    higher: isCount(cert.populationHigher) ? cert.populationHigher : null,
  };
}

/**
 * A population that came back from a browser, checked before it is stored: an object
 * with a whole-number total and a whole-number or null `higher`. Null for anything else.
 */
export function parsePopulation(v: unknown): Population | null {
  if (typeof v !== "object" || v === null || Array.isArray(v)) return null;
  const { total, higher } = v as Record<string, unknown>;
  if (!isCount(total)) return null;
  if (higher == null) return { total, higher: null };
  return isCount(higher) ? { total, higher } : null;
}

/** "4,212 graded at this grade, none higher" / "…, 38 higher" / just the total. */
export function populationText(p: Population): string {
  const total = `${p.total.toLocaleString("en-US")} graded at this grade`;
  if (p.higher == null) return total;
  return p.higher === 0
    ? `${total}, none higher`
    : `${total}, ${p.higher.toLocaleString("en-US")} higher`;
}

/**
 * How the count moved since it was last read: "up 112 since the last read",
 * "unchanged since the last read", or null when there was nothing to compare with.
 * (PSA can also correct a count downwards, so "down" is possible.)
 */
export function populationChange(
  before: number | null,
  after: number,
): string | null {
  if (before == null) return null;
  const d = after - before;
  if (d === 0) return "unchanged since the last read";
  return `${d > 0 ? "up" : "down"} ${Math.abs(d).toLocaleString("en-US")} since the last read`;
}

/** "read 12d ago", or "" when it was never read. */
export function populationAge(readAt: Date | null, now: Date): string {
  return readAt ? `read ${formatAge(readAt, now)}` : "";
}
