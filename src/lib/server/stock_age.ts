/**
 * How long you have held what you hold: the raw material for `calc/stock_age.ts`. Plain module,
 * read-only.
 *
 * Each held item's units are replayed purchase by purchase under your cost method, and the
 * costs scaled so they add up to the item's cost as the rest of the app shows it in the display
 * currency (so the figures here match the dashboard whatever the currency of the purchases).
 */

import { db } from "@/db/client";
import { transactions, type Transaction } from "@/db/schema";
import type { Holding } from "@/lib/calc/exposure";
import { purchaseFlows } from "@/lib/calc/holdings";
import {
  ageDays,
  stockAge,
  type AgeLot,
  type StockAge,
} from "@/lib/calc/stock_age";
import {
  usualWait,
  waitDays,
  type HeldAge,
  type SoldWait,
  type UsualWait,
} from "@/lib/calc/sell_time";
import { loadItemKinds } from "./item_kinds";
import { getCostMethod } from "./settings";

export type StockAgeData = {
  age: StockAge | null;
  /** What you hold against how long units of its kind usually took to sell; null with no stock. */
  usual: UsualWait | null;
  /** Held items whose purchases would not replay, so they are not counted here. */
  skipped: number;
};

export async function getStockAge(
  holdings: ReadonlyArray<Holding>,
  now = new Date(),
): Promise<StockAgeData> {
  const held = new Map(
    holdings.filter((h) => h.units > 0).map((h) => [h.itemId, h]),
  );
  if (held.size === 0) return { age: null, usual: null, skipped: 0 };

  const [method, all, kinds] = await Promise.all([
    getCostMethod(),
    db.select().from(transactions),
    loadItemKinds(),
  ]);
  const byItem = new Map<string, Transaction[]>();
  for (const tx of all) {
    const list = byItem.get(tx.itemId) ?? [];
    list.push(tx);
    byItem.set(tx.itemId, list);
  }

  const lots: AgeLot[] = [];
  const heldAges: HeldAge[] = [];
  const waits: SoldWait[] = [];
  let skipped = 0;
  for (const [itemId, txs] of byItem) {
    const h = held.get(itemId);
    let flows;
    try {
      flows = purchaseFlows(txs, method);
    } catch {
      if (h) skipped += 1;
      continue;
    }
    const kind = kinds.get(itemId) ?? "other";
    // How long units of this item took to sell, from every normal sale of it.
    for (const p of flows.sold) {
      if (p.normal)
        waits.push({ kind, qty: p.qty, days: waitDays(p.boughtAt, p.soldAt) });
    }
    if (!h) continue;
    const carried = flows.held.reduce((a, u) => a + u.cost, 0);
    const scale = carried > 0 ? h.cost / carried : 0;
    const unitValue = h.atCost ? null : h.value / h.units;
    for (const u of flows.held) {
      lots.push({
        itemId,
        name: h.name,
        qty: u.qty,
        cost: u.cost * scale,
        boughtAt: u.boughtAt,
        unitValue,
      });
      heldAges.push({
        kind,
        qty: u.qty,
        cost: u.cost * scale,
        days: ageDays(u.boughtAt, now),
      });
    }
  }
  return {
    age: stockAge(lots, now),
    usual: usualWait(waits, heldAges),
    skipped,
  };
}
