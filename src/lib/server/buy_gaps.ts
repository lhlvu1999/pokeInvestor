/**
 * Your purchases set against the prices the app had for the same products when you bought:
 * the raw material for `calc/buy_gaps.ts`. Plain module, read-only. The buying side of
 * `sale_gaps.ts`, and it follows the same rules:
 *
 *  - a price the app stored (eBay, SNKRDUNK, TCGplayer, PriceCharting) in the
 *    `STORED_PRICE_MAX_DAYS` before the purchase, in the purchase's own currency;
 *  - TCGplayer's catalogue price on that day, for items linked to the catalogue that
 *    have no stored TCGplayer price from then. It is in dollars, so the purchase's day
 *    needs an exchange rate. Only rates ALREADY STORED are used (this page must not
 *    call out); what is missing is reported so a person can load it.
 *
 * The timing figures need no exchange rate: they compare the catalogue's price on the day
 * with its own range over the 90 days before, all in dollars.
 *
 * A purchase's cost is what it came to in all, shipping included, over its quantity: the
 * figure the cost basis uses. Purchases for nothing (gifts) say nothing about a price.
 */

import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { convertOn, dayKey } from "@/lib/calc/fx_history";
import {
  AFTER_DAYS,
  CATALOGUE_PRICE_MAX_DAYS,
  MIN_RANGE_READINGS,
  RANGE_DAYS,
  STORED_PRICE_MAX_DAYS,
  type BuySample,
  type TimingSample,
} from "@/lib/calc/buy_gaps";
import { bulkReleaseDates } from "@/lib/calc/set_list";
import { BUNDLE_NOTE_PREFIX } from "@/lib/calc/bundle_split";
import { loadStoredDayRates } from "./fx_history";

export type BuyGapData = {
  samples: BuySample[];
  timing: TimingSample[];
  /** All purchases that cost something, compared or not. */
  buysTotal: number;
  /**
   * Purchases that can be compared with TCGplayer's catalogue price once the exchange
   * rate for their day is stored: how many, and which days.
   */
  needsRates: { buys: number; days: string[] };
};

type StoredRow = {
  buy_id: string;
  item_id: string;
  item_name: string;
  bought_at: Date | string;
  quantity: number | string;
  final_cents: number | string;
  currency: string;
  source: string;
  price_cents: number | string;
};

type CatalogueRow = {
  buy_id: string;
  item_id: string;
  item_name: string;
  bought_at: Date | string;
  quantity: number | string;
  final_cents: number | string;
  currency: string;
  market_cents: number | string;
};

type TimingRow = {
  tx_id: string;
  item_id: string;
  item_name: string;
  traded_at: Date | string;
  quantity: number | string;
  at_buy: number | string;
  lo: number | string;
  hi: number | string;
  n: number | string;
  later: number | string | null;
  rel: string | null;
};

/**
 * The calendar day of a trade in UTC. The catalogue's prices are for whole days (stored as a midnight
 * with no time zone), so the windows around a trade are counted in days from this: a price "at most
 * 7 days old" is one from up to seven calendar days before, whatever the hour of the trade, and the
 * answer does not depend on the database session's time zone.
 */
const TRADE_DAY = sql`(t.occurred_at AT TIME ZONE 'UTC')::date`;

/**
 * Purchases split out of one price paid for several products (see Split a bundle) are left out of
 * the comparisons with the market price: what each product "cost" is an allocation of the one price,
 * not a price you paid for it, so a split by units in particular puts a cheap pack and a dear slab
 * at the same cost. They still count for the timing figures, which do not use what was paid.
 */
const NOT_BUNDLE = sql`(t.note IS NULL OR t.note NOT LIKE ${BUNDLE_NOTE_PREFIX + "%"})`;

const PAID_BUY = sql`t.type = 'buy' AND t.final_value_cents > 0 AND t.quantity > 0`;

const unit = (finalCents: number | string, quantity: number | string) =>
  Number(finalCents) / Number(quantity);

/**
 * With `itemId`, only that item's purchases are compared, and the timing figures (which the
 * report needs and one item's page does not) are left out. `timing: false` leaves them out too.
 */
export async function getBuyGaps(opts?: {
  itemId?: string;
  /** False to skip the timing figures when only the comparisons are wanted. */
  timing?: boolean;
}): Promise<BuyGapData> {
  const only = opts?.itemId ? sql`AND t.item_id = ${opts.itemId}::uuid` : sql``;
  const [{ total }] = await db.execute<{ total: number | string }>(
    sql`SELECT count(*) AS total FROM transactions t WHERE ${PAID_BUY} ${only}`,
  );

  const stored = Array.from(
    await db.execute<StoredRow>(sql`
      SELECT t.id::text AS buy_id, t.item_id::text AS item_id, i.name AS item_name,
             t.occurred_at AS bought_at, t.quantity AS quantity, t.final_value_cents AS final_cents,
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
      WHERE ${PAID_BUY} ${only} AND ${NOT_BUNDLE}
    `),
  );

  const catalogue = Array.from(
    await db.execute<CatalogueRow>(sql`
      SELECT t.id::text AS buy_id, t.item_id::text AS item_id, i.name AS item_name,
             t.occurred_at AS bought_at, t.quantity AS quantity, t.final_value_cents AS final_cents,
             t.currency AS currency, c.market_cents AS market_cents
      FROM transactions t
      JOIN items i ON i.id = t.item_id
      JOIN LATERAL (
        SELECT x.market_cents
        FROM catalog_prices x
        WHERE x.product_id = i.catalog_product_id
          AND x.market_cents IS NOT NULL
          AND x.day::date <= ${TRADE_DAY}
          AND x.day::date >= ${TRADE_DAY} - ${CATALOGUE_PRICE_MAX_DAYS}::int
        ORDER BY x.day DESC
        LIMIT 1
      ) c ON true
      WHERE ${PAID_BUY} ${only} AND ${NOT_BUNDLE}
        AND i.catalog_product_id IS NOT NULL
        AND NOT EXISTS (
          SELECT 1 FROM market_prices x
          WHERE x.item_id = t.item_id AND x.source = 'tcgplayer' AND x.currency = t.currency
            AND x.fetched_at <= t.occurred_at
            AND x.fetched_at >= t.occurred_at - make_interval(days => ${STORED_PRICE_MAX_DAYS})
        )
    `),
  );

  const samples: BuySample[] = stored.map((r) => ({
    buyId: r.buy_id,
    itemId: r.item_id,
    itemName: r.item_name,
    source: r.source,
    boughtOn: new Date(r.bought_at),
    quantity: Number(r.quantity),
    currency: r.currency,
    paidUnit: unit(r.final_cents, r.quantity),
    marketUnit: Number(r.price_cents),
    via: "stored",
  }));

  // The catalogue's price is in dollars; the purchase is in its own currency, at the rate
  // of the purchase's day. Only rates already stored are used.
  const days = catalogue.map((r) => dayKey(new Date(r.bought_at)));
  const rates = await loadStoredDayRates(days);
  const missing = new Set<string>();
  let missingBuys = 0;
  for (const r of catalogue) {
    const boughtOn = new Date(r.bought_at);
    const day = dayKey(boughtOn);
    const converted = convertOn(
      Number(r.market_cents),
      "USD",
      r.currency,
      day,
      rates,
    );
    if (converted == null) {
      missing.add(day);
      missingBuys += 1;
      continue;
    }
    samples.push({
      buyId: r.buy_id,
      itemId: r.item_id,
      itemName: r.item_name,
      source: "tcgplayer",
      boughtOn,
      quantity: Number(r.quantity),
      currency: r.currency,
      paidUnit: unit(r.final_cents, r.quantity),
      marketUnit: converted,
      via: "catalogue",
    });
  }

  return {
    samples,
    timing:
      opts?.itemId || opts?.timing === false ? [] : await getTradeTiming("buy"),
    buysTotal: Number(total),
    needsRates: { buys: missingBuys, days: [...missing].sort() },
  };
}

/** A sale that is a sale: not gifted, lost or opened, and for something. */
export const NORMAL_SALE = sql`t.type = 'sell' AND t.exit_reason IS NULL AND t.final_value_cents > 0 AND t.quantity > 0`;

/**
 * For each purchase (or each normal sale) of an item linked to the catalogue: the catalogue's
 * price that day, its lowest and highest in the `RANGE_DAYS` before, and its price
 * `AFTER_DAYS` later when that is already known. All in dollars, so no exchange rate. Trades
 * on a thin range (fewer than `MIN_RANGE_READINGS` daily prices) or a stale one are left out.
 */
export async function getTradeTiming(
  type: "buy" | "sell",
): Promise<TimingSample[]> {
  const which = type === "buy" ? PAID_BUY : NORMAL_SALE;
  const rows = Array.from(
    await db.execute<TimingRow>(sql`
      SELECT t.id::text AS tx_id, t.item_id::text AS item_id, i.name AS item_name,
             t.occurred_at AS traded_at, t.quantity AS quantity,
             r.at_buy AS at_buy, r.lo AS lo, r.hi AS hi, r.n AS n,
             l.later_cents AS later,
             to_char(s.published_on::date, 'YYYY-MM-DD') AS rel
      FROM transactions t
      JOIN items i ON i.id = t.item_id
      LEFT JOIN catalog_products cp ON cp.product_id = i.catalog_product_id
      LEFT JOIN catalog_sets s ON s.group_id = cp.group_id
      JOIN LATERAL (
        SELECT (array_agg(x.market_cents ORDER BY x.day DESC))[1] AS at_buy,
               max(x.day) AS last_day,
               min(x.market_cents) AS lo,
               max(x.market_cents) AS hi,
               count(*) AS n
        FROM catalog_prices x
        WHERE x.product_id = i.catalog_product_id
          AND x.market_cents IS NOT NULL
          AND x.day::date <= ${TRADE_DAY}
          AND x.day::date > ${TRADE_DAY} - ${RANGE_DAYS}::int
      ) r ON r.n >= ${MIN_RANGE_READINGS}
         AND r.last_day::date >= ${TRADE_DAY} - ${CATALOGUE_PRICE_MAX_DAYS}::int
      LEFT JOIN LATERAL (
        SELECT x.market_cents AS later_cents
        FROM catalog_prices x
        WHERE x.product_id = i.catalog_product_id
          AND x.market_cents IS NOT NULL
          AND x.day::date >= ${TRADE_DAY} + ${AFTER_DAYS}::int
          AND x.day::date <= ${TRADE_DAY} + ${AFTER_DAYS + CATALOGUE_PRICE_MAX_DAYS}::int
        ORDER BY x.day ASC
        LIMIT 1
      ) l ON true
      WHERE ${which} AND i.catalog_product_id IS NOT NULL
    `),
  );

  // A release date shared by many sets is a placeholder, not a release.
  const bulk = bulkReleaseDates(
    (
      await db.execute<{ d: string | null }>(
        sql`SELECT to_char(published_on::date, 'YYYY-MM-DD') AS d FROM catalog_sets`,
      )
    ).map((r) => r.d),
  );

  return rows.map((r) => ({
    txId: r.tx_id,
    itemId: r.item_id,
    itemName: r.item_name,
    tradedOn: new Date(r.traded_at),
    quantity: Number(r.quantity),
    atBuy: Number(r.at_buy),
    low: Number(r.lo),
    high: Number(r.hi),
    readings: Number(r.n),
    releasedOn: r.rel && !bulk.has(r.rel) ? r.rel : null,
    later: r.later == null ? null : Number(r.later),
  }));
}

/** The timing of your normal sales (see `getTradeTiming`), with how many sales there are in all. */
export async function getSaleTiming(): Promise<{
  timing: TimingSample[];
  salesTotal: number;
}> {
  const [{ total }] = await db.execute<{ total: number | string }>(
    sql`SELECT count(*) AS total FROM transactions t WHERE ${NORMAL_SALE}`,
  );
  return { timing: await getTradeTiming("sell"), salesTotal: Number(total) };
}
