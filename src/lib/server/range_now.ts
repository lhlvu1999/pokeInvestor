/**
 * Where catalogue products' prices stand today against their last 90 days: the latest price,
 * and the lowest and highest of the range. Read-only, in dollars. See `calc/range_now.ts`.
 */

import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { RANGE_DAYS } from "@/lib/calc/buy_gaps";
import type { RangeNow } from "@/lib/calc/range_now";

type Row = {
  product_id: number | string;
  at_now: number | string;
  last_day: string;
  lo: number | string;
  hi: number | string;
  n: number | string;
};

export async function getRangesNow(
  productIds: ReadonlyArray<number>,
): Promise<Map<number, RangeNow>> {
  const ids = [...new Set(productIds)].filter((n) => Number.isInteger(n));
  const out = new Map<number, RangeNow>();
  if (ids.length === 0) return out;
  const rows = Array.from(
    await db.execute<Row>(sql`
      SELECT p.product_id AS product_id,
             (array_agg(p.market_cents ORDER BY p.day DESC))[1] AS at_now,
             to_char(max(p.day)::date, 'YYYY-MM-DD') AS last_day,
             min(p.market_cents) AS lo,
             max(p.market_cents) AS hi,
             count(*) AS n
      FROM catalog_prices p
      WHERE p.product_id IN (${sql.join(
        ids.map((id) => sql`${id}`),
        sql`, `,
      )})
        AND p.market_cents IS NOT NULL
        AND p.day > (now() AT TIME ZONE 'UTC') - make_interval(days => ${RANGE_DAYS})
      GROUP BY p.product_id
    `),
  );
  for (const r of rows) {
    const productId = Number(r.product_id);
    out.set(productId, {
      productId,
      atNow: Number(r.at_now),
      low: Number(r.lo),
      high: Number(r.hi),
      readings: Number(r.n),
      lastDay: r.last_day,
    });
  }
  return out;
}
