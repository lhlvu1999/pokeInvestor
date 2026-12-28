export const dynamic = "force-dynamic";

import Link from "next/link";
import { MoreMenu } from "@/components/MoreMenu";
import { asc, desc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { items, transactions } from "@/db/schema";
import { ButtonLink, EmptyState } from "@/components/ui";
import { BulkPasteButton, type Existing } from "./BulkPasteButton";
import { HistoryTable, type HistoryRow } from "./HistoryTable";
import { RecentlyDeleted } from "./RecentlyDeleted";
import { listDeletedTransactions } from "@/lib/server/transactions";
import { getPurchaseFunding } from "@/lib/server/capital";
import { getCostMethod, getDisplayCurrency } from "@/lib/server/settings";
import { saleCosts } from "@/lib/calc/holdings";
import { safe } from "@/lib/server/safe";

const MENU_ITEM = "block rounded-md px-3 py-2 hover:bg-zinc-100 dark:hover:bg-zinc-800";

export default async function HistoryPage() {
  const [deleted, funding] = await Promise.all([
    listDeletedTransactions(),
    // Optional: a failure just means no funding labels.
    safe(
      "purchase funding",
      async () => getPurchaseFunding(await getDisplayCurrency()),
      {},
    ),
  ]);
  const rows = await db
    .select({
      id: transactions.id,
      itemId: transactions.itemId,
      itemName: items.name,
      type: transactions.type,
      quantity: transactions.quantity,
      finalValueCents: transactions.finalValueCents,
      currency: transactions.currency,
      occurredAt: transactions.occurredAt,
      note: transactions.note,
      lotId: transactions.lotId,
      exitReason: transactions.exitReason,
      status: transactions.status,
      shippingCents: transactions.shippingCents,
    })
    .from(transactions)
    .innerJoin(items, eq(transactions.itemId, items.id))
    .orderBy(desc(transactions.occurredAt));

  // What each sale's units cost, from the same replay the totals use, so a sale's
  // profit here adds up with the realized profit shown elsewhere. An item whose history
  // cannot be replayed (it should not happen) just shows no profit on its sales.
  const method = await getCostMethod();
  const byItem = new Map<string, typeof rows>();
  for (const r of rows) {
    const list = byItem.get(r.itemId) ?? [];
    list.push(r);
    byItem.set(r.itemId, list);
  }
  const costOf = new Map<string, number>();
  for (const [itemId, list] of byItem) {
    if (!list.some((r) => r.type === "sell")) continue;
    try {
      for (const [id, cost] of saleCosts(list, method)) costOf.set(id, cost);
    } catch (err) {
      console.error(`[history] could not work out sale profits for item ${itemId}:`, err);
    }
  }

  // Convert the Date to plain string for serializable client props.
  const data: HistoryRow[] = rows.map((r) => ({
    id: r.id,
    itemId: r.itemId,
    itemName: r.itemName,
    type: r.type,
    quantity: r.quantity,
    finalValueCents: r.finalValueCents,
    currency: r.currency,
    occurredAt: r.occurredAt.toISOString(),
    note: r.note,
    lotId: r.lotId,
    exitReason: r.exitReason,
    funding: r.type === "buy" ? (funding[r.id] ?? null) : null,
    cost: r.type === "sell" ? (costOf.get(r.id) ?? null) : null,
  }));

  // Distinct item names + their most-recent currency for the bulk-paste
  // preview to match rows against.
  const existingItems = await db
    .select({ id: items.id, name: items.name })
    .from(items)
    .orderBy(asc(items.name));
  const currencyByItem = new Map<string, string>();
  for (const r of rows)
    if (!currencyByItem.has(r.itemId)) currencyByItem.set(r.itemId, r.currency);
  const existing: Existing[] = existingItems.map((it) => ({
    id: it.id,
    name: it.name,
    currency: currencyByItem.get(it.id) ?? null,
  }));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-start gap-x-2 gap-y-3">
        <div className="mr-auto min-w-0">
          <h1 className="text-2xl font-semibold">Buys and sells</h1>
          <p className="text-xs text-zinc-500 mt-1">
            All transactions across all items, newest first.
          </p>
        </div>
        {/* Phones: the main action stays on top, the rest wrap below. */}
        <ButtonLink
          href="/transactions/new"
          className="order-2 sm:order-3 w-full sm:w-auto"
        >
          Add transaction
        </ButtonLink>
        <div className="order-3 sm:order-2 flex gap-2 w-full sm:w-auto">
          <BulkPasteButton existing={existing} />
          <MoreMenu label="More for your buys and sells">
            <Link role="menuitem" href="/import" className={MENU_ITEM}>
              <span className="block text-sm font-medium">Import CSV</span>
              <span className="block text-xs text-zinc-500">Bring in rows from a spreadsheet</span>
            </Link>
            <a role="menuitem" href="/api/export/transactions" className={MENU_ITEM}>
              <span className="block text-sm font-medium">Export CSV</span>
              <span className="block text-xs text-zinc-500">Every buy and sell, for a spreadsheet</span>
            </a>
          </MoreMenu>
        </div>
      </div>

      {data.length === 0 ? (
        <EmptyState
          title="No transactions yet"
          description="Add transactions or import from CSV to start tracking."
          action={
            <ButtonLink href="/transactions/new">Add transaction</ButtonLink>
          }
        />
      ) : (
        <HistoryTable rows={data} />
      )}

      <RecentlyDeleted rows={deleted} />
    </div>
  );
}
