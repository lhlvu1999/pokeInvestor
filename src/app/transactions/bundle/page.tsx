export const dynamic = "force-dynamic";

import { Card, EmptyState, ButtonLink } from "@/components/ui";
import { DEFAULT_TRANSACTION_CURRENCY } from "@/lib/currency";
import { listItemsWithValuations } from "@/lib/server/items";
import { loadItemSetNames } from "@/lib/server/catalog_item_sets";
import { BundleForm, type BundleOption } from "./BundleForm";

/**
 * One price paid for several products (a collection, a lot): name the products and what you
 * paid, and the price is divided between them, each saved as its own purchase.
 */
export default async function BundlePurchasePage() {
  const [rows, itemSet] = await Promise.all([
    listItemsWithValuations(),
    loadItemSetNames(),
  ]);

  const options: BundleOption[] = rows.map(
    ({ item, valuation, latestPrice }) => ({
      id: item.id,
      name: item.name,
      imageUrl: item.imageUrl,
      // "" = no purchases yet, so any currency will do.
      currency: valuation.currency,
      held: valuation.quantity,
      market:
        latestPrice && latestPrice.priceCents > 0
          ? {
              priceMinor: latestPrice.priceCents,
              currency: latestPrice.currency,
            }
          : null,
      setName: itemSet[item.id] ?? null,
    }),
  );

  return (
    <div className="flex flex-col gap-6 max-w-2xl">
      <div>
        <h1 className="text-2xl font-semibold">Bought a bundle</h1>
        <p className="text-sm text-zinc-500 mt-1 max-w-prose">
          Paid one price for several products? Add them and what you paid, and
          the price is divided between them, each saved as its own purchase so
          every product has its own cost.
        </p>
      </div>

      {options.length === 0 ? (
        <EmptyState
          title="No items yet"
          description="Create an item before logging transactions."
          action={<ButtonLink href="/items/new">New item</ButtonLink>}
        />
      ) : (
        <Card className="p-5">
          <BundleForm
            items={options}
            defaultCurrency={DEFAULT_TRANSACTION_CURRENCY}
          />
        </Card>
      )}
    </div>
  );
}
