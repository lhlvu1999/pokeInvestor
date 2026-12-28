export const dynamic = "force-dynamic";

import { ButtonLink, EmptyState } from "@/components/ui";
import { positionsByItem } from "@/lib/calc/range_now";
import { getDashboardData } from "@/lib/server/portfolio";
import { getRangesNow } from "@/lib/server/range_now";
import { safe } from "@/lib/server/safe";
import { listPriceRefreshTargets } from "@/lib/server/prices";
import { pendingHoldSummary } from "@/lib/server/price_holds";
import { getDisplayCurrency } from "@/lib/server/settings";
import { BulkPriceRefresh } from "./BulkPriceRefresh";
import { ItemsTable } from "./ItemsTable";

export default async function ItemsPage() {
  const displayCurrency = await getDisplayCurrency();
  const { items, converted } = await getDashboardData(displayCurrency);
  // Held items only — no point spending eBay quota on fully-sold positions.
  const refreshTargets = await listPriceRefreshTargets(true);
  const held = await pendingHoldSummary().catch(() => ({
    count: 0,
    names: [] as string[],
  }));
  const now = new Date();
  // Where each held item's price stands in its last 90 days, for the items linked to the catalogue.
  // Optional: if it fails the column just stays empty.
  const positions = await safe(
    "items price ranges",
    async () => {
      const links = items
        .filter(({ valuation }) => valuation.quantity > 0)
        .map(({ item }) => ({
          itemId: item.id,
          productId:
            item.catalogProductId != null
              ? Number(item.catalogProductId)
              : null,
        }));
      const ranges = await getRangesNow(
        links.flatMap((l) => (l.productId != null ? [l.productId] : [])),
      );
      return positionsByItem(links, ranges, now);
    },
    {} as Record<string, number>,
  );

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-x-2 gap-y-3">
        <h1 className="text-2xl font-semibold mr-auto">Items</h1>
        {/* Phones: title + New item on one row, the secondary actions below. */}
        <ButtonLink href="/items/new" className="order-2 sm:order-3">
          New item
        </ButtonLink>
        <div className="order-3 sm:order-2 flex gap-2 w-full sm:w-auto">
          <a
            href="/api/export/transactions"
            className="inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md px-4 h-10 text-sm font-medium border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
          >
            Export CSV
          </a>
          <ButtonLink href="/catalog/links" variant="secondary">
            Link to catalogue
          </ButtonLink>
          <ButtonLink href="/items/snkrdunk" variant="secondary">
            Link slabs to SNKRDUNK
          </ButtonLink>
          <ButtonLink href="/items/psa-certs" variant="secondary">
            Check slabs against PSA
          </ButtonLink>
          {held.count > 0 && (
            <ButtonLink href="/items/held-prices" variant="secondary">
              Held prices ({held.count})
            </ButtonLink>
          )}
          <ButtonLink href="/stock-count" variant="secondary">
            Count stock
          </ButtonLink>
          <BulkPriceRefresh
            targets={refreshTargets.eligible}
            onCooldown={refreshTargets.onCooldown}
            tcg={refreshTargets.tcg}
            snkrdunk={refreshTargets.snkrdunk}
          />
        </div>
      </div>

      {items.length === 0 ? (
        <EmptyState
          title="No items yet"
          description="Add an item before logging transactions."
          action={<ButtonLink href="/items/new">New item</ButtonLink>}
        />
      ) : (
        <ItemsTable
          items={items}
          converted={converted}
          displayCurrency={displayCurrency}
          nowMs={now.getTime()}
          positions={positions}
        />
      )}
    </div>
  );
}
