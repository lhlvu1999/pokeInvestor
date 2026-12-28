/**
 * How fast you have been selling, against what you hold: the raw material for
 * `calc/sell_pace.ts`. Plain module, read-only.
 *
 * It counts normal sales only (not units given away, lost or opened, nor sales for nothing), the
 * same as the buying and selling reports, and sorts each sale into a kind of product the way the
 * Exposure page sorts the stock, so the two line up.
 */

import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import type { Holding } from "@/lib/calc/exposure";
import { productKind } from "@/lib/calc/product_kind";
import {
  sellPace,
  type PaceKind,
  type PaceSale,
  type SellPace,
} from "@/lib/calc/sell_pace";
import { NORMAL_SALE } from "./buy_gaps";

type SaleRow = {
  item_id: string;
  quantity: number | string;
  occurred_at: Date | string;
  product_name: string | null;
};

type FirstRow = { first: Date | string | null };

export async function getSellPace(
  holdings: ReadonlyArray<Holding>,
  now = new Date(),
): Promise<SellPace> {
  const [saleRows, firstRows] = await Promise.all([
    db.execute<SaleRow>(sql`
      SELECT t.item_id::text AS item_id, t.quantity, t.occurred_at, c.name AS product_name
        FROM transactions t
        JOIN items i ON i.id = t.item_id
        LEFT JOIN catalog_products c ON c.product_id = i.catalog_product_id
       WHERE ${NORMAL_SALE}
    `),
    db.execute<FirstRow>(
      sql`SELECT min(occurred_at) AS first FROM transactions`,
    ),
  ]);

  const sales: PaceSale[] = Array.from(saleRows).map((r) => ({
    itemId: r.item_id,
    product: (r.product_name
      ? productKind(r.product_name)
      : "unlinked") as PaceKind,
    units: Number(r.quantity),
    at: new Date(r.occurred_at),
  }));
  const firstRaw = Array.from(firstRows)[0]?.first ?? null;

  return sellPace(
    holdings.map((h) => ({
      itemId: h.itemId,
      name: h.name,
      product: h.product,
      units: h.units,
      value: h.value,
    })),
    sales,
    now,
    firstRaw ? new Date(firstRaw) : null,
  );
}
