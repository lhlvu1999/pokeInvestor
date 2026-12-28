import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { readAuthConfig } from "@/lib/calc/auth";
import { daysSinceBackup } from "@/lib/calc/backup";
import { isSealedCandidate } from "@/lib/calc/catalog_match";
import {
  buyGapsBySource,
  extremes,
  headlineGap,
  purchaseCount,
} from "@/lib/calc/buy_gaps";
import { buildChecklist, type ChecklistItem } from "@/lib/calc/checklist";
import { readCronConfig } from "@/lib/calc/cron_auth";
import { isSlabName } from "@/lib/calc/slab";
import { getLastBackupAt } from "./backup";
import { getBuyGaps } from "./buy_gaps";
import { getDataIssues } from "./data_checks";
import { getSaleGaps } from "./sale_gaps";

type Held = {
  name: string;
  tags: string[] | null;
  image_url: string;
  catalog_product_id: string | number | null;
  catalog_link_skipped: boolean;
  catalog_link_source: string | null;
  raw_card_product_id: string | number | null;
  raw_card_skipped: boolean;
};

/** Everything on the setup checklist, worked out from the database and the settings. Read-only. */
export async function getChecklist(now = new Date()): Promise<ChecklistItem[]> {
  const [heldRows, soldOutRows, priceRow, lastBackup, issues, compared] =
    await Promise.all([
      db.execute<Held>(sql`
      SELECT i.name, i.tags, COALESCE(i.image_url, '') AS image_url, i.catalog_product_id,
             i.catalog_link_skipped, i.catalog_link_source, i.raw_card_product_id, i.raw_card_skipped
        FROM items i
       WHERE COALESCE((SELECT sum(CASE WHEN t.type = 'buy' AND t.status = 'received' THEN t.quantity
                                       WHEN t.type = 'sell' THEN -t.quantity ELSE 0 END)
                         FROM transactions t WHERE t.item_id = i.id), 0) > 0`),
      // Items traded in the past with nothing held now and no catalogue link.
      db.execute<{ name: string; tags: string[] | null }>(sql`
      SELECT i.name, i.tags
        FROM items i
       WHERE i.catalog_product_id IS NULL AND NOT i.catalog_link_skipped
         AND EXISTS (SELECT 1 FROM transactions t WHERE t.item_id = i.id)
         AND COALESCE((SELECT sum(CASE WHEN t.type = 'buy' AND t.status = 'received' THEN t.quantity
                                       WHEN t.type = 'sell' THEN -t.quantity ELSE 0 END)
                         FROM transactions t WHERE t.item_id = i.id), 0) <= 0`),
      db.execute<{ last: Date | null }>(
        sql`SELECT max(fetched_at) AS last FROM market_prices`,
      ),
      getLastBackupAt(),
      getDataIssues(now),
      // Optional: if either lookup fails the checklist just does not raise the item.
      Promise.all([getBuyGaps({ timing: false }), getSaleGaps()])
        .then(([b, s]) => {
          // Purchases priced far from the market price on the day, among those that could be
          // compared (the report's own list, so the two always agree).
          const lead = headlineGap(buyGapsBySource(b.samples));
          const far = lead
            ? purchaseCount(extremes(b.samples, lead.source).suspect)
            : 0;
          return {
            ratesWaiting: {
              purchases: b.needsRates.buys,
              sales: s.needsRates.sales,
            },
            far,
          };
        })
        .catch(() => ({
          ratesWaiting: { purchases: 0, sales: 0 },
          far: 0,
        })),
    ]);
  const held = Array.from(heldRows);
  const lastPrice = Array.from(priceRow)[0]?.last ?? null;

  let unlinkedHeld = 0;
  let unmatchedSlabs = 0;
  for (const h of held) {
    const tags = h.tags ?? [];
    if (isSlabName(h.name, tags)) {
      if (h.raw_card_product_id == null && !h.raw_card_skipped)
        unmatchedSlabs += 1;
    } else if (
      isSealedCandidate({ name: h.name, tags }) &&
      h.catalog_product_id == null &&
      !h.catalog_link_skipped &&
      h.catalog_link_source == null
    ) {
      unlinkedHeld += 1;
    }
  }

  const unlinkedSoldOut = Array.from(soldOutRows).filter(
    (r) =>
      !isSlabName(r.name, r.tags ?? []) &&
      isSealedCandidate({ name: r.name, tags: r.tags ?? [] }),
  ).length;

  return buildChecklist({
    unlinkedSoldOut,
    backupDays: daysSinceBackup(lastBackup, now),
    freeSales: issues.filter((f) => f.kind === "free_sale").length,
    unlinkedHeld,
    unmatchedSlabs,
    noPicture: held.filter((h) => h.image_url === "").length,
    heldItems: held.length,
    ratesWaiting: compared.ratesWaiting,
    farPurchases: compared.far,
    priceAgeHours: lastPrice
      ? (now.getTime() - new Date(lastPrice).getTime()) / 3_600_000
      : null,
    config: {
      login: readAuthConfig(process.env).mode,
      ebay: Boolean(process.env.EBAY_APP_ID && process.env.EBAY_CERT_ID),
      cron: readCronConfig(process.env).mode,
    },
  });
}
