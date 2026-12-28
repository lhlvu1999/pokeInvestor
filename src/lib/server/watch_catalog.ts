/**
 * Following a sealed product from the catalogue on the watchlist: the checks both ways
 * in (adding an entry, and linking an existing one) share. A plain module, not "use
 * server"; the actions are in `watchlist.ts` and `watch_catalog_actions.ts`.
 */

import { and, eq, gt, inArray, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { catalogPrices, catalogProducts, watchlistItems } from "@/db/schema";
import type { SparkPoint } from "@/lib/calc/sparkline";

/** The sealed product with this catalogue id, or null (cards are not followed here). */
export async function findSealedProduct(
  productId: number,
): Promise<{ productId: number; name: string } | null> {
  if (!Number.isInteger(productId) || productId <= 0) return null;
  const [p] = await db
    .select({
      productId: catalogProducts.productId,
      name: catalogProducts.name,
    })
    .from(catalogProducts)
    .where(
      and(
        eq(catalogProducts.productId, productId),
        eq(catalogProducts.kind, "sealed"),
      ),
    )
    .limit(1);
  return p ?? null;
}

/**
 * Which of these catalogue products an active watchlist entry already follows (a plain
 * read, for pages that show a "Watch" button or "Watching" in its place).
 */
export async function watchedProducts(
  productIds: ReadonlyArray<number>,
): Promise<Set<number>> {
  const ids = productIds.filter((id) => Number.isInteger(id) && id > 0);
  if (ids.length === 0) return new Set();
  const rows = await db
    .select({ productId: watchlistItems.catalogProductId })
    .from(watchlistItems)
    .where(
      and(
        isNull(watchlistItems.hitAt),
        inArray(watchlistItems.catalogProductId, ids),
      ),
    );
  return new Set(
    rows.flatMap((r) => (r.productId == null ? [] : [Number(r.productId)])),
  );
}

/** The name of another active entry already following this product, if any. */
export async function findCatalogDuplicate(
  productId: number,
  exceptEntryId: string | null,
): Promise<string | null> {
  const rows = await db
    .select({ id: watchlistItems.id, name: watchlistItems.name })
    .from(watchlistItems)
    .where(
      and(
        isNull(watchlistItems.hitAt),
        eq(watchlistItems.catalogProductId, productId),
        exceptEntryId ? ne(watchlistItems.id, exceptEntryId) : undefined,
      ),
    );
  return rows[0]?.name ?? null;
}

/**
 * The last `days` days of TCGplayer market prices (US cents) for each product, oldest
 * first. Taken from the newest day the catalogue has, so a catalogue that has not
 * updated for a few days still shows its latest stretch.
 */
export async function getCatalogHistories(
  productIds: ReadonlyArray<number>,
  days = 90,
): Promise<Map<number, SparkPoint[]>> {
  const out = new Map<number, SparkPoint[]>();
  const ids = [...new Set(productIds)];
  if (ids.length === 0) return out;
  const rows = await db
    .select({
      productId: catalogPrices.productId,
      day: sql<string>`to_char(${catalogPrices.day}, 'YYYY-MM-DD')`,
      cents: catalogPrices.marketCents,
    })
    .from(catalogPrices)
    .where(
      and(
        inArray(catalogPrices.productId, ids),
        gt(catalogPrices.marketCents, 0),
        sql`${catalogPrices.day} >= (SELECT max(day) FROM catalog_prices) - make_interval(days => ${days})`,
      ),
    )
    .orderBy(catalogPrices.productId, catalogPrices.day);
  for (const r of rows) {
    if (r.cents == null) continue;
    const list = out.get(r.productId) ?? [];
    list.push({ day: r.day, cents: r.cents });
    out.set(r.productId, list);
  }
  return out;
}
