/**
 * The one way an automated price (eBay, TCGplayer, SNKRDUNK, PriceCharting) gets
 * stored. Each reading is compared with the last price from the same source; an
 * outlier is held in `price_holds` instead of being written to `market_prices`.
 * The rules are in `calc/price_guard.ts`.
 *
 * A plain module, not "use server": it is called by the refresh flows, and must not
 * be reachable from a browser.
 */

import { and, desc, eq, inArray, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { marketPrices, priceHolds, type PriceSource } from "@/db/schema";
import {
  GUARDED_SOURCES,
  isGuardedSource,
  planWrites,
  writeKey,
  type Baseline,
  type PendingHold,
  type WriteOutcome,
} from "@/lib/calc/price_guard";

export type PriceWrite = {
  itemId: string;
  priceCents: number;
  currency: string;
  source: PriceSource;
  /** Defaults to now. */
  fetchedAt?: Date;
};

/** What happened to a price that was held rather than stored. */
export type HeldPrice = {
  heldCents: number;
  baselineCents: number;
  /** New price over the old one: 2 = doubled. */
  ratio: number;
};

/**
 * Store the given prices, holding any that are outliers. Returns one outcome per
 * input, in order. Typed-in sources (`manual`, `snkrdunk_sold`) are always stored.
 */
export async function writeCheckedPrices(
  writes: PriceWrite[],
): Promise<WriteOutcome[]> {
  if (writes.length === 0) return [];
  const now = new Date();
  const readings = writes.map((w) => ({
    itemId: w.itemId,
    source: w.source as string,
    cents: w.priceCents,
    currency: w.currency,
    at: w.fetchedAt ?? now,
  }));

  const guarded = readings.filter((r) => isGuardedSource(r.source));
  const baselines = new Map<string, Baseline>();
  const pendings = new Map<string, PendingHold>();

  if (guarded.length > 0) {
    const itemIds = [...new Set(guarded.map((r) => r.itemId))];
    const sources = GUARDED_SOURCES as unknown as PriceSource[];

    // The last stored price per item and source.
    const last = await db
      .selectDistinctOn([marketPrices.itemId, marketPrices.source], {
        itemId: marketPrices.itemId,
        source: marketPrices.source,
        cents: marketPrices.priceCents,
        currency: marketPrices.currency,
        at: marketPrices.fetchedAt,
      })
      .from(marketPrices)
      .where(
        and(
          inArray(marketPrices.itemId, itemIds),
          inArray(marketPrices.source, sources),
        ),
      )
      .orderBy(
        marketPrices.itemId,
        marketPrices.source,
        desc(marketPrices.fetchedAt),
      );
    for (const r of last) {
      baselines.set(writeKey(r.itemId, r.source), {
        cents: r.cents,
        currency: r.currency,
        at: new Date(r.at),
      });
    }

    const open = await db
      .select()
      .from(priceHolds)
      .where(
        and(
          inArray(priceHolds.itemId, itemIds),
          eq(priceHolds.status, "pending"),
        ),
      );
    for (const h of open) {
      pendings.set(writeKey(h.itemId, h.source), {
        id: h.id,
        cents: h.priceCents,
        currency: h.currency,
        firstSeenAt: new Date(h.firstSeenAt),
      });
    }
  }

  const plan = planWrites(readings, baselines, pendings);

  await db.transaction(async (tx) => {
    if (plan.accept.length > 0) {
      await tx.insert(marketPrices).values(
        plan.accept.map((r) => ({
          itemId: r.itemId,
          priceCents: r.cents,
          currency: r.currency,
          source: r.source as PriceSource,
          fetchedAt: r.at,
        })),
      );
    }
    for (const h of plan.holds) {
      await tx
        .insert(priceHolds)
        .values({
          itemId: h.itemId,
          source: h.source as PriceSource,
          priceCents: h.cents,
          currency: h.currency,
          baselineCents: h.baselineCents,
          firstSeenAt: h.firstSeenAt,
          lastSeenAt: h.lastSeenAt,
        })
        .onConflictDoUpdate({
          target: [priceHolds.itemId, priceHolds.source],
          targetWhere: sql`${priceHolds.status} = 'pending'`,
          set: {
            priceCents: h.cents,
            currency: h.currency,
            baselineCents: h.baselineCents,
            firstSeenAt: h.firstSeenAt,
            lastSeenAt: h.lastSeenAt,
          },
        });
    }
    for (const r of plan.resolves) {
      await tx
        .update(priceHolds)
        .set({ status: r.status, resolvedAt: now })
        .where(and(eq(priceHolds.id, r.id), eq(priceHolds.status, "pending")));
    }
  });

  return plan.outcomes;
}

/** Store one price (see `writeCheckedPrices`); `held` is set when it was held back. */
export async function writeCheckedPrice(
  write: PriceWrite,
): Promise<{ saved: true; held: null } | { saved: false; held: HeldPrice }> {
  const [outcome] = await writeCheckedPrices([write]);
  if (outcome.status === "held") {
    return {
      saved: false,
      held: {
        heldCents: outcome.heldCents,
        baselineCents: outcome.baselineCents,
        ratio: outcome.ratio,
      },
    };
  }
  return { saved: true, held: null };
}
