export const dynamic = "force-dynamic";

import Link from "next/link";
import { asc, desc, isNotNull } from "drizzle-orm";
import { db } from "@/db/client";
import { items, marketPrices, transactions } from "@/db/schema";
import { ButtonLink, Card, EmptyState } from "@/components/ui";
import { NewTransactionForm } from "./NewTransactionForm";
import { loadItemSetNames } from "@/lib/server/catalog_item_sets";
import { getCostMethod } from "@/lib/server/settings";
import { DEFAULT_TRANSACTION_CURRENCY } from "@/lib/currency";
import { computeHoldings, openLots } from "@/lib/calc/holdings";
import { lastBuyPerUnit } from "@/lib/calc/entry_hints";
import { isExitReason } from "@/lib/calc/exit_reason";
import { positionsByItem } from "@/lib/calc/range_now";
import { getRangesNow } from "@/lib/server/range_now";
import { safe } from "@/lib/server/safe";

export default async function NewTransactionPage({
  searchParams,
}: {
  searchParams: Promise<{ itemId?: string; type?: string; exit?: string }>;
}) {
  const sp = await searchParams;
  // ?exit=gifted|lost|opened opens the form as a non-sale exit.
  const defaultExit = isExitReason(sp.exit) ? sp.exit : "sold";
  const defaultType: "buy" | "sell" =
    sp.type === "sell" || defaultExit !== "sold" ? "sell" : "buy";
  const allItems = await db
    .select({ id: items.id, name: items.name, imageUrl: items.imageUrl })
    .from(items)
    .orderBy(asc(items.name));

  // Build per-item currency + held quantity so the form can show held count
  // and lock currency once an item already has transactions.
  const txRows = await db.select().from(transactions);
  const itemCurrency: Record<string, string> = {};
  const txByItem = new Map<string, typeof txRows>();
  for (const r of txRows) {
    itemCurrency[r.itemId] = r.currency;
    const list = txByItem.get(r.itemId) ?? [];
    list.push(r);
    txByItem.set(r.itemId, list);
  }
  const costMethod = await getCostMethod();
  const itemHeld: Record<string, number> = {};
  const itemLastBuy: Record<string, number> = {};
  // What each held item's units cost, oldest first: a sale is tried against it.
  const itemLots: Record<
    string,
    { qty: number; cost: number; lotId: string | null }[]
  > = {};
  // When each held item was last touched (ms): a sale dated earlier than that draws on
  // different units, so the form cannot preview its profit from today's inventory.
  const itemLastTxAt: Record<string, number> = {};
  for (const [itemId, list] of txByItem) {
    try {
      itemHeld[itemId] = computeHoldings(list, costMethod).quantity;
      if (itemHeld[itemId] > 0) {
        itemLots[itemId] = openLots(list, costMethod);
        itemLastTxAt[itemId] = Math.max(
          ...list.map((t) => t.occurredAt.getTime()),
        );
      }
    } catch {
      itemHeld[itemId] = 0;
    }
    const last = lastBuyPerUnit(list);
    if (last != null) itemLastBuy[itemId] = last;
  }

  // Newest market price per item, so the form can offer it as the cost.
  // Only its currency matters for display; prices are stored in the item's
  // transaction currency.
  const latestPrices = await db
    .selectDistinctOn([marketPrices.itemId], {
      itemId: marketPrices.itemId,
      priceCents: marketPrices.priceCents,
      currency: marketPrices.currency,
    })
    .from(marketPrices)
    .orderBy(marketPrices.itemId, desc(marketPrices.fetchedAt));
  const itemMarket: Record<string, { priceMinor: number; currency: string }> =
    {};
  for (const p of latestPrices) {
    itemMarket[p.itemId] = { priceMinor: p.priceCents, currency: p.currency };
  }

  const itemSet = await loadItemSetNames();
  // Where each catalogue-linked item's price stands in its last 90 days, to say beside the price
  // you are typing. Optional: a failure just leaves the line out.
  const itemRange = await safe(
    "item price ranges",
    async () => {
      const links = await db
        .select({ itemId: items.id, productId: items.catalogProductId })
        .from(items)
        .where(isNotNull(items.catalogProductId));
      const ranges = await getRangesNow(
        links.flatMap((l) => (l.productId != null ? [l.productId] : [])),
      );
      return positionsByItem(links, ranges, new Date());
    },
    {} as Record<string, number>,
  );

  return (
    <div className="flex flex-col gap-6 max-w-xl">
      <h1 className="text-2xl font-semibold">New transaction</h1>

      {allItems.length === 0 ? (
        <EmptyState
          title="No items yet"
          description="Create an item before logging transactions."
          action={
            <ButtonLink
              href={`/items/new?returnTo=${encodeURIComponent(
                `/transactions/new?type=${defaultType}`,
              )}`}
            >
              New item
            </ButtonLink>
          }
        />
      ) : (
        <Card className="p-5">
          <NewTransactionForm
            items={allItems}
            itemCurrency={itemCurrency}
            itemHeld={itemHeld}
            itemMarket={itemMarket}
            itemLastBuy={itemLastBuy}
            itemLots={itemLots}
            itemLastTxAt={itemLastTxAt}
            costMethod={costMethod}
            itemSet={itemSet}
            itemRange={itemRange}
            defaultItemId={sp.itemId ?? null}
            defaultType={defaultType}
            defaultExit={defaultExit}
            defaultCurrency={DEFAULT_TRANSACTION_CURRENCY}
          />
          <p className="text-xs text-zinc-500 mt-4">
            Final value is the total amount for the whole transaction — already
            including shipping/fees for buys, or net of fees for sells.
          </p>
        </Card>
      )}
      {allItems.length > 0 && !sp.itemId && defaultType === "buy" && (
        <p className="text-sm text-zinc-500">
          Paid one price for several products?{" "}
          <Link
            href="/transactions/bundle"
            className="underline hover:no-underline text-zinc-700 dark:text-zinc-300"
          >
            Split a bundle across them
          </Link>
          .
        </p>
      )}
    </div>
  );
}
