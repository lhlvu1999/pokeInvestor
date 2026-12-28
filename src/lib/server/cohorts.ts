/**
 * What each month's buying, each kind of product and each set have turned into: the raw material
 * for `calc/cohorts.ts`. Plain module, read-only.
 *
 * Each item's units are followed from purchase to today under your cost method, in the item's own
 * currency, then moved to the display currency at the rate the rest of the app uses for the item
 * (so the totals match the dashboard's).
 */

import { sql } from "drizzle-orm";
import { db } from "@/db/client";
import { transactions, type Transaction } from "@/db/schema";
import {
  cohorts,
  returnsBy,
  type Cohorts,
  type GroupedFlows,
  type ItemFlows,
} from "@/lib/calc/cohorts";
import { purchaseFlows } from "@/lib/calc/holdings";
import { PRODUCT_KIND_LABELS, productKind } from "@/lib/calc/product_kind";
import type { CurrencyCode } from "@/lib/currency";
import { getDashboardData } from "./portfolio";
import { getCostMethod } from "./settings";

export type ReturnTables = {
  /** By the month the money was put in. */
  month: Cohorts;
  /** By kind of product, as the Exposure page splits the stock. */
  kind: Cohorts;
  /** By the catalogue set the item belongs to. */
  set: Cohorts;
  /** Items left out: their purchases would not replay, or there is no exchange rate for them. */
  skipped: number;
};

type MetaRow = {
  product_id: string;
  name: string;
  set_id: string;
  set_name: string;
};

const UNLINKED = "Not linked to the catalogue";

/**
 * The factor that moves an item's money from its own currency to the display currency, read off
 * whichever of its amounts the dashboard has converted; null when none can say.
 */
function fxScale(
  c: {
    totalBoughtCents: number;
    totalSoldCents: number;
    marketValueCents: number;
  },
  conv: { totalSpent: number; totalReceived: number; marketValue: number },
): number | null {
  if (c.totalBoughtCents > 0 && conv.totalSpent > 0)
    return conv.totalSpent / c.totalBoughtCents;
  if (c.totalSoldCents > 0 && conv.totalReceived > 0)
    return conv.totalReceived / c.totalSoldCents;
  if (c.marketValueCents > 0 && conv.marketValue > 0)
    return conv.marketValue / c.marketValueCents;
  return null;
}

export async function getReturnTables(
  displayCurrency: CurrencyCode,
): Promise<ReturnTables> {
  const [dash, method, all] = await Promise.all([
    getDashboardData(displayCurrency),
    getCostMethod(),
    db.select().from(transactions),
  ]);
  const byItem = new Map<string, Transaction[]>();
  for (const tx of all) {
    const list = byItem.get(tx.itemId) ?? [];
    list.push(tx);
    byItem.set(tx.itemId, list);
  }

  const linked = [
    ...new Set(
      dash.items
        .map(({ item }) => item.catalogProductId)
        .filter((id): id is number => id != null)
        .map(Number),
    ),
  ];
  const metas = new Map<number, MetaRow>();
  if (linked.length > 0) {
    const rows = await db.execute<MetaRow>(sql`
      SELECT c.product_id::text AS product_id, c.name,
             s.group_id::text AS set_id, s.name AS set_name
        FROM catalog_products c JOIN catalog_sets s ON s.group_id = c.group_id
       WHERE c.product_id IN (
         SELECT jsonb_array_elements_text(${JSON.stringify(linked)}::jsonb)::bigint)
    `);
    for (const r of rows) metas.set(Number(r.product_id), r);
  }

  const items: ItemFlows[] = [];
  const byKind: GroupedFlows[] = [];
  const bySet: GroupedFlows[] = [];
  let skipped = 0;
  dash.items.forEach(({ item, valuation }, i) => {
    const txs = byItem.get(item.id) ?? [];
    if (txs.length === 0) return;
    const conv = dash.converted[i];
    const own = (valuation.currency || displayCurrency) === displayCurrency;
    const scale = own ? 1 : fxScale(valuation, conv);
    if (scale == null) {
      skipped += 1;
      return;
    }
    let f;
    try {
      f = purchaseFlows(txs, method);
    } catch {
      skipped += 1;
      return;
    }
    const priced = conv.hasPrice && conv.quantity > 0;
    const unit = priced ? conv.marketValue / conv.quantity : 0;
    const flows: ItemFlows = {
      bought: f.bought.map((b) => ({ ...b, amount: b.amount * scale })),
      sold: f.sold.map((s) => ({ ...s, proceeds: s.proceeds * scale })),
      held: f.held.map((h) => ({
        boughtAt: h.boughtAt,
        qty: h.qty,
        value: priced ? h.qty * unit : h.cost * scale,
        atCost: !priced,
      })),
      onTheWay: f.onTheWay.map((w) => ({ ...w, cost: w.cost * scale })),
    };
    items.push(flows);
    const meta =
      item.catalogProductId != null
        ? (metas.get(Number(item.catalogProductId)) ?? null)
        : null;
    // The kind comes from the catalogue's name for the product when the item is linked, else from
    // the item's own name, so a sold-out item that was never linked still lands in its kind.
    const kind = productKind(meta?.name ?? item.name);
    byKind.push({
      ...flows,
      key: kind,
      label: PRODUCT_KIND_LABELS[kind],
    });
    bySet.push({
      ...flows,
      key: meta?.set_id ?? "unlinked",
      label: meta?.set_name ?? UNLINKED,
    });
  });
  return {
    month: cohorts(items),
    kind: returnsBy(byKind),
    set: returnsBy(bySet),
    skipped,
  };
}
