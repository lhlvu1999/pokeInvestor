/**
 * Prices that have sat unrefreshed (pure: no network, no database).
 *
 * The dashboard already warns when the NEWEST price anywhere is old, which means the
 * refresh stopped. It says nothing about the case where the refresh runs every day and
 * a few items are simply never updated (an eBay estimate too uncertain to keep, a search
 * that finds nothing). Those items keep their last price, which is counted at full value
 * in every total, and nothing on screen says how old it is. This finds them.
 */

/** A price this old, or older, is flagged on its item and listed on the dashboard. */
export const STALE_ITEM_DAYS = 7;
const DAY_MS = 86_400_000;

/** Whole days since the price was taken; never negative. */
export function priceAgeDays(priceAt: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - priceAt.getTime()) / DAY_MS));
}

/** Whether a price taken at `priceAt` counts as old. A missing price is not "old": it is unpriced. */
export function isStalePrice(priceAt: Date | null | undefined, now: Date): boolean {
  return priceAt != null && priceAgeDays(priceAt, now) >= STALE_ITEM_DAYS;
}

/** "9 days old", "3 weeks old", "3 months old": how an age reads beside a price. */
export function staleAgeText(ageDays: number): string {
  if (ageDays < 14) return `${ageDays} days old`;
  if (ageDays < 60) return `${Math.floor(ageDays / 7)} weeks old`;
  return `${Math.floor(ageDays / 30)} months old`;
}

/** Just the number and unit, for a narrow table cell: "9d", "3w", "3mo". */
export function staleAgeShort(ageDays: number): string {
  if (ageDays < 14) return `${ageDays}d`;
  if (ageDays < 60) return `${Math.floor(ageDays / 7)}w`;
  return `${Math.floor(ageDays / 30)}mo`;
}

export type PricedHolding = {
  itemId: string;
  name: string;
  /** Units held now. */
  held: number;
  /** When the latest price was taken; null when the item has none. */
  priceAt: Date | null;
  /** What those units are worth at that price, in the display currency. */
  value: number;
  /**
   * The price is a sale you typed in and chose to value the slab at (see
   * `isValuedAtSale`). It is not refreshed on purpose, so its age is not a problem.
   */
  valuedAtSale?: boolean;
};

export type StaleHolding = PricedHolding & { ageDays: number };

/**
 * The held items whose latest price is old, the oldest first (ties: the most value at
 * stake first). Items not held, items with no price at all, and slabs deliberately valued
 * at a typed sale are not included.
 */
export function staleHoldings(
  rows: ReadonlyArray<PricedHolding>,
  now: Date,
): StaleHolding[] {
  return rows
    .filter(
      (r) => r.held > 0 && !r.valuedAtSale && isStalePrice(r.priceAt, now),
    )
    .map((r) => ({ ...r, ageDays: priceAgeDays(r.priceAt as Date, now) }))
    .sort((a, b) => b.ageDays - a.ageDays || b.value - a.value);
}
