/**
 * The kind of product each item is (booster box, Elite Trainer Box, case…), for every item, held or
 * not. Plain module, read-only.
 *
 * The kind comes from the catalogue's name for the product when the item is linked, else from the
 * item's own name, so an item that was never linked still lands in its kind (the same rule the
 * returns by kind use).
 */

import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { items } from "@/db/schema";
import { productKind, type ProductKind } from "@/lib/calc/product_kind";

export async function loadItemKinds(): Promise<Map<string, ProductKind>> {
  const all = await db
    .select({
      id: items.id,
      name: items.name,
      catalogProductId: items.catalogProductId,
    })
    .from(items);
  const linked = [
    ...new Set(
      all
        .map((i) => i.catalogProductId)
        .filter((id): id is number => id != null),
    ),
  ].map(Number);
  const names = new Map<number, string>();
  if (linked.length > 0) {
    const rows = await db.execute<{ product_id: string; name: string }>(sql`
      SELECT product_id::text AS product_id, name
        FROM catalog_products
       WHERE product_id IN (
         SELECT jsonb_array_elements_text(${JSON.stringify(linked)}::jsonb)::bigint)
    `);
    for (const r of rows) names.set(Number(r.product_id), r.name);
  }
  const out = new Map<string, ProductKind>();
  for (const i of all) {
    const catalogueName =
      i.catalogProductId != null ? names.get(Number(i.catalogProductId)) : null;
    out.set(i.id, productKind(catalogueName ?? i.name));
  }
  return out;
}
