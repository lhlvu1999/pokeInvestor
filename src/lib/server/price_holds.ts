/**
 * Reading the prices held for review (see `calc/price_guard.ts`). Plain module; the
 * approve / reject actions are in `price_hold_actions.ts`.
 */

import { and, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { items, priceHolds, type PriceSource } from "@/db/schema";

export type HeldPriceRow = {
  id: string;
  itemId: string;
  itemName: string;
  source: PriceSource;
  currency: string;
  heldCents: number;
  /** The last stored price from this source, which the held one is judged against. */
  baselineCents: number;
  /** Held price over the last price: 2 = doubled, 0.5 = halved. */
  ratio: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
};

const columns = {
  id: priceHolds.id,
  itemId: priceHolds.itemId,
  itemName: items.name,
  source: priceHolds.source,
  currency: priceHolds.currency,
  heldCents: priceHolds.priceCents,
  baselineCents: priceHolds.baselineCents,
  firstSeenAt: priceHolds.firstSeenAt,
  lastSeenAt: priceHolds.lastSeenAt,
};

function toRow(r: {
  id: string;
  itemId: string;
  itemName: string;
  source: PriceSource;
  currency: string;
  heldCents: number;
  baselineCents: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
}): HeldPriceRow {
  return {
    ...r,
    ratio: r.baselineCents > 0 ? r.heldCents / r.baselineCents : 0,
    firstSeenAt: new Date(r.firstSeenAt),
    lastSeenAt: new Date(r.lastSeenAt),
  };
}

/** Every price waiting for a decision, newest first. */
export async function listPendingHolds(): Promise<HeldPriceRow[]> {
  const rows = await db
    .select(columns)
    .from(priceHolds)
    .innerJoin(items, eq(items.id, priceHolds.itemId))
    .where(eq(priceHolds.status, "pending"))
    .orderBy(desc(priceHolds.lastSeenAt));
  return rows.map(toRow);
}

/** The prices waiting for a decision for one item. */
export async function listPendingHoldsForItem(itemId: string): Promise<HeldPriceRow[]> {
  const rows = await db
    .select(columns)
    .from(priceHolds)
    .innerJoin(items, eq(items.id, priceHolds.itemId))
    .where(and(eq(priceHolds.itemId, itemId), eq(priceHolds.status, "pending")))
    .orderBy(desc(priceHolds.lastSeenAt));
  return rows.map(toRow);
}

/** How many prices are waiting, and the names of the items, for the dashboard. */
export async function pendingHoldSummary(): Promise<{ count: number; names: string[] }> {
  const rows = await listPendingHolds();
  const names = [...new Set(rows.map((r) => r.itemName))];
  return { count: rows.length, names };
}
