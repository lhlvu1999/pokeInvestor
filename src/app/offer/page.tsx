export const dynamic = "force-dynamic";

import { Card } from "@/components/ui";
import { getCurrencyMeta } from "@/lib/currency";
import { listItemsWithValuations } from "@/lib/server/items";
import { getDisplayCurrency } from "@/lib/server/settings";
import { getSaleGaps } from "@/lib/server/sale_gaps";
import { safe } from "@/lib/server/safe";
import { usualSaleRatio } from "@/lib/calc/offer_hint";
import { heldPositions } from "@/lib/calc/range_now";
import { getRangesNow } from "@/lib/server/range_now";
import { OfferBuilder, type OfferRow } from "./OfferBuilder";

/**
 * Offer sheet: pick held items, price them at a percentage of market, and
 * hand the buyer a clean list. Only items that are in stock AND have a
 * market price can be offered — without a price there is nothing to take a
 * percentage of — and the page says how many were left out and why.
 */
export default async function OfferPage() {
  const [all, displayCurrency, usual] = await Promise.all([
    listItemsWithValuations(),
    getDisplayCurrency(),
    // Optional: without it the sheet simply has no hint about your usual percentage.
    safe(
      "usual sale percentage",
      async () => usualSaleRatio((await getSaleGaps()).samples),
      null,
    ),
  ]);

  const now = new Date();
  const rows: OfferRow[] = [];
  let unpriced = 0;
  let otherCurrency = 0;
  for (const { item, valuation, latestPrice } of all) {
    if (valuation.quantity <= 0) continue;
    if (!latestPrice || latestPrice.priceCents <= 0) {
      unpriced += 1;
      continue;
    }
    // One sheet is one currency. Amounts are not converted here: the sale
    // is recorded in the item's own currency, so a converted price would
    // not match what ends up in the books.
    if (valuation.currency !== displayCurrency) {
      otherCurrency += 1;
      continue;
    }
    rows.push({
      id: item.id,
      name: item.name,
      imageUrl: item.imageUrl,
      held: valuation.quantity,
      marketUnit: latestPrice.priceCents,
      priceAt: latestPrice.fetchedAt.getTime(),
      avgCost: valuation.avgCostCents,
      position: null,
    });
  }
  rows.sort((a, b) => b.marketUnit * b.held - a.marketUnit * a.held);

  // Where each offered product's price stands in its last 90 days (private: never on the buyer's
  // sheet). Optional, so a failure just leaves the rows without a position.
  const productOf = new Map(
    all.map(({ item }) => [item.id, item.catalogProductId] as const),
  );
  const positions = await safe(
    "offer price ranges",
    async () => {
      const ranges = await getRangesNow(
        rows.flatMap((r) => {
          const id = productOf.get(r.id);
          return id != null ? [id] : [];
        }),
      );
      return new Map(
        heldPositions(
          rows.map((r) => ({
            itemId: r.id,
            name: r.name,
            imageUrl: r.imageUrl,
            productId: productOf.get(r.id) ?? null,
            quantity: r.held,
            // Every row on the sheet has a market price: the ones without are left off it.
            hasPrice: true,
            marketValue: r.marketUnit * r.held,
            unrealized: 0,
          })),
          ranges,
          now,
        ).rows.map((h) => [h.itemId, h.position] as const),
      );
    },
    new Map<string, number>(),
  );
  for (const r of rows) r.position = positions.get(r.id) ?? null;

  return (
    <div className="flex flex-col gap-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Make an offer</h1>
        <p className="text-xs text-zinc-500 mt-0.5">
          Pick what you want to sell, set a percentage of market, and send the
          buyer a clean list. Your cost and profit stay private.
        </p>
      </div>

      {rows.length === 0 ? (
        <Card className="p-6 text-sm text-zinc-500">
          Nothing to offer yet. An item needs to be in stock and have a market
          price — use <strong>Update prices</strong> on the Items page.
        </Card>
      ) : (
        <OfferBuilder
          rows={rows}
          currency={displayCurrency}
          exponent={getCurrencyMeta(displayCurrency).exponent}
          now={now.getTime()}
          usual={usual}
          unpricedCount={unpriced}
          otherCurrencyCount={otherCurrency}
        />
      )}
    </div>
  );
}
