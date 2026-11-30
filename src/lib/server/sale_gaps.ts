/**
 * Your sales set against the prices the app had for the same items shortly before:
 * the raw material for `calc/realizable.ts`. Plain module, read-only.
 *
 * Two kinds of reference price, both per source:
 *  - a price the app stored (eBay, SNKRDUNK, TCGplayer, PriceCharting) in the
 *    `STORED_PRICE_MAX_DAYS` before the sale, in the sale's own currency;
 *  - TCGplayer's catalogue price on that day (for items linked to the catalogue
 *    that have no stored TCGplayer price from then). It is in dollars, so the sale's
 *    day needs an exchange rate. Only rates ALREADY STORED are used: the dashboard
 *    must not call out, and a ledger in one currency never does (see
 *    `server/fx_history.ts`). What is missing is reported so a person can load it.
 *
 * Only normal sales count: gifted, lost and opened items (`exit_reason`) were not
 * sold, and a sale for nothing says nothing about a price.
 */

import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { convertOn, dayKey } from "@/lib/calc/fx_history";
import {
  CATALOGUE_PRICE_MAX_DAYS,
  STORED_PRICE_MAX_DAYS,
  type SaleSample,
} from "@/lib/calc/realizable";
import { loadStoredDayRates } from "./fx_history";

export type SaleGapData = {
  samples: SaleSample[];
  /** All normal sales, compared or not. */
  salesTotal: number;
  /**
   * Sales that can be compared with TCGplayer's catalogue price once the exchange
   * rate for their day is stored: how many, and which days.
   */
  needsRates: { sales: number; days: string[] };
};

type StoredRow = {
  sale_id: string;
  item_id: string;
  item_name: string;
  sold_at: Date | string;
  quantity: number | string;
  final_cents: number | string;
  currency: string;
  source: string;
  price_cents: number | string;
};

type CatalogueRow = {
  sale_id: string;
  item_id: string;
  item_name: string;
  sold_at: Date | string;
  quantity: number | string;
  final_cents: number | string;
  currency: string;
  market_cents: number | string;
};

const NORMAL_SALE = sql`t.type = 'sell' AND t.exit_reason IS NULL AND t.final_value_cents > 0 AND t.quantity > 0`;

const unit = (finalCents: number | string, quantity: number | string) =>
  Number(finalCents) / Number(quantity);

export async function getSaleGaps(): Promise<SaleGapData> {
  const [{ total }] = await db.execute<{ total: number | string }>(
    sql`SELECT count(*) AS total FROM transactions t WHERE ${NORMAL_SALE}`,
  );

  const stored = Array.from(
    await db.execute<StoredRow>(sql`
      SELECT t.id::text AS sale_id, t.item_id::text AS item_id, i.name AS item_name,
             t.occurred_at AS sold_at, t.quantity AS quantity, t.final_value_cents AS final_cents,
             t.currency AS currency, m.source::text AS source, m.price_cents AS price_cents
      FROM transactions t
      JOIN items i ON i.id = t.item_id
      JOIN LATERAL (
        SELECT DISTINCT ON (x.source) x.source, x.price_cents
        FROM market_prices x
        WHERE x.item_id = t.item_id
          AND x.currency = t.currency
          AND x.fetched_at <= t.occurred_at
          AND x.fetched_at >= t.occurred_at - make_interval(days => ${STORED_PRICE_MAX_DAYS})
          AND x.source IN ('ebay', 'snkrdunk', 'tcgplayer', 'pricecharting')
        ORDER BY x.source, x.fetched_at DESC
      ) m ON true
      WHERE ${NORMAL_SALE}
    `),
  );

  const catalogue = Array.from(
    await db.execute<CatalogueRow>(sql`
      SELECT t.id::text AS sale_id, t.item_id::text AS item_id, i.name AS item_name,
             t.occurred_at AS sold_at, t.quantity AS quantity, t.final_value_cents AS final_cents,
             t.currency AS currency, c.market_cents AS market_cents
      FROM transactions t
      JOIN items i ON i.id = t.item_id
      JOIN LATERAL (
        SELECT x.market_cents
        FROM catalog_prices x
        WHERE x.product_id = i.catalog_product_id
          AND x.market_cents IS NOT NULL
          AND x.day <= t.occurred_at
          AND x.day >= t.occurred_at - make_interval(days => ${CATALOGUE_PRICE_MAX_DAYS})
        ORDER BY x.day DESC
        LIMIT 1
      ) c ON true
      WHERE ${NORMAL_SALE}
        AND i.catalog_product_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM market_prices x
          WHERE x.item_id = t.item_id AND x.source = 'tcgplayer' AND x.currency = t.currency
            AND x.fetched_at <= t.occurred_at
            AND x.fetched_at >= t.occurred_at - make_interval(days => ${STORED_PRICE_MAX_DAYS})
        )
    `),
  );

  const samples: SaleSample[] = stored.map((r) => ({
    saleId: r.sale_id,
    itemId: r.item_id,
    itemName: r.item_name,
    source: r.source,
    soldOn: new Date(r.sold_at),
    quantity: Number(r.quantity),
    currency: r.currency,
    realizedUnit: unit(r.final_cents, r.quantity),
    marketUnit: Number(r.price_cents),
    via: "stored",
  }));

  // The catalogue's price is in dollars; the sale is in its own currency, at the rate
  // of the sale's day. Only rates already stored are used.
  const days = catalogue.map((r) => dayKey(new Date(r.sold_at)));
  const rates = await loadStoredDayRates(days);
  const missing = new Set<string>();
  let missingSales = 0;
  for (const r of catalogue) {
    const soldOn = new Date(r.sold_at);
    const day = dayKey(soldOn);
    const usdPerUnit = Number(r.market_cents);
    const converted = convertOn(usdPerUnit, "USD", r.currency, day, rates);
    if (converted == null) {
      missing.add(day);
      missingSales += 1;
      continue;
    }
    samples.push({
      saleId: r.sale_id,
      itemId: r.item_id,
      itemName: r.item_name,
      source: "tcgplayer",
      soldOn,
      quantity: Number(r.quantity),
      currency: r.currency,
      realizedUnit: unit(r.final_cents, r.quantity),
      marketUnit: converted,
      via: "catalogue",
    });
  }

  return {
    samples,
    salesTotal: Number(total),
    needsRates: { sales: missingSales, days: [...missing].sort() },
  };
}
