export const dynamic = "force-dynamic";

import Link from "next/link";
import { Card } from "@/components/ui";
import { Money } from "@/components/Money";
import { RangeBar } from "@/components/RangeBar";
import { positionText, timingSummary } from "@/lib/calc/buy_gaps";
import { percentText } from "@/lib/calc/realizable";
import { heldPositions, type HeldPosition } from "@/lib/calc/range_now";
import { getSaleTiming } from "@/lib/server/buy_gaps";
import { getDashboardData } from "@/lib/server/portfolio";
import { getRangesNow } from "@/lib/server/range_now";
import { getDisplayCurrency } from "@/lib/server/settings";
import { Figure } from "../Figure";
import { TimingCard } from "../TimingCard";

/** Rows listed at once; the rest sit behind a "show all". */
const SHOWN = 12;

/**
 * When you sold, looking back: where in its recent range the price stood, and what it did in
 * the weeks after. A description of what happened, not a score and not advice.
 */
export default async function SellingPage() {
  const currency = await getDisplayCurrency();
  const [{ timing, salesTotal }, dash] = await Promise.all([
    getSaleTiming(),
    getDashboardData(currency),
  ]);
  const ranges = await getRangesNow(
    dash.items.flatMap(({ item }) =>
      item.catalogProductId != null ? [item.catalogProductId] : [],
    ),
  );
  const now = new Date();
  const held = heldPositions(
    dash.items.map(({ item }, i) => ({
      itemId: item.id,
      name: item.name,
      imageUrl: item.imageUrl,
      productId: item.catalogProductId,
      quantity: dash.converted[i].quantity,
      hasPrice: dash.converted[i].hasPrice,
      marketValue: dash.converted[i].marketValue,
      unrealized: dash.converted[i].unrealized,
    })),
    ranges,
    now,
  );
  const sold = timingSummary(timing);

  return (
    <div className="flex flex-col gap-5 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Selling</h1>
        <p className="text-xs text-zinc-500 mt-1 max-w-prose leading-relaxed">
          Your sales, looking back: where in its recent range the price stood on
          the day you sold, and what it did over the weeks after. It describes
          what happened. A price that keeps rising is always near the top of its
          range, and one more month of holding would have gone either way, so
          read it as how your usual way of selling compares, not as a score.
        </p>
      </div>

      {timing.length === 0 ? (
        <Card className="p-5 text-sm text-zinc-500 max-w-prose">
          None of your {salesTotal} sale transactions is of a product linked to
          the catalogue with enough price history behind it to place it. Linking
          an item to the catalogue (see Catalogue → Links) gives it one.
        </Card>
      ) : (
        <>
          <p className="text-xs text-zinc-500 -mb-2 max-w-prose">
            {timing.length} of your {salesTotal} sale transactions are of
            products in the catalogue with enough daily prices to place them.
            Gifts, losses and opened packs, and sales for nothing, are left out.
          </p>
          <TimingCard samples={timing} direction="sell" />
        </>
      )}

      {held.rows.length > 0 && (
        <HeldNow
          held={held}
          currency={currency}
          soldTopShare={sold?.highThird ?? null}
          soldMedian={sold?.median ?? null}
        />
      )}

      <p className="text-[11px] text-zinc-500 leading-relaxed max-w-prose">
        Prices are the catalogue&apos;s TCGplayer market price in dollars, so no
        exchange rate is involved. For how far under or over the market price
        your sales came in, see{" "}
        <Link
          href="/analytics/realizable"
          className="underline hover:no-underline"
        >
          Realizable
        </Link>
        ; for the buying side, see{" "}
        <Link href="/analytics/buying" className="underline hover:no-underline">
          Buying
        </Link>
        .
      </p>
    </div>
  );
}

/** What you hold now, with where each product's price stands in its last 90 days. */
function HeldNow({
  held,
  currency,
  soldTopShare,
  soldMedian,
}: {
  held: ReturnType<typeof heldPositions>;
  currency: string;
  soldTopShare: number | null;
  soldMedian: number | null;
}) {
  const first = held.rows.slice(0, SHOWN);
  const rest = held.rows.slice(SHOWN);
  return (
    <Card className="p-5">
      <h2 className="font-medium">What you hold now</h2>
      <p className="text-xs text-zinc-500 mt-0.5 max-w-prose leading-relaxed">
        {held.rows.length} of your {held.held} held items are linked to the
        catalogue with a recent price. Each is placed where its price stands in
        its last 90 days: 0% is the lowest price of those days, 100% the
        highest. Highest first.
      </p>
      <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
        <Figure
          label="In the top third"
          note={`${held.topCount} of ${held.rows.length} items`}
        >
          {held.topShareOfValue == null
            ? "—"
            : percentText(held.topShareOfValue)}{" "}
          <span className="text-sm text-zinc-500 font-normal">
            of the value
          </span>
        </Figure>
        {soldTopShare != null && (
          <Figure
            label="Your sales were"
            note={`${soldMedian != null ? `usually ${positionText(soldMedian)}` : "placed the same way"}`}
          >
            {percentText(soldTopShare)}{" "}
            <span className="text-sm text-zinc-500 font-normal">
              in the top third
            </span>
          </Figure>
        )}
      </div>
      <div className="mt-4 overflow-x-auto">
        <HeldTable rows={first} currency={currency} />
        {rest.length > 0 && (
          <details className="mt-1">
            <summary className="cursor-pointer text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 py-1">
              Show {rest.length} more
            </summary>
            <HeldTable rows={rest} currency={currency} />
          </details>
        )}
      </div>
      <p className="mt-3 text-[11px] text-zinc-500 leading-relaxed max-w-prose">
        This says where prices are, set beside where you have sold before. It is
        not a signal to sell: a price near the top of its range has often been
        rising. Items without a catalogue link, or whose price is more than a
        week old, are not listed. Value is in {currency}.
      </p>
    </Card>
  );
}

function HeldTable({
  rows,
  currency,
}: {
  rows: ReadonlyArray<HeldPosition>;
  currency: string;
}) {
  return (
    <table className="w-full text-xs sm:text-sm">
      <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
        <tr>
          <th className="py-2 pr-3 text-left font-medium">Item</th>
          <th className="px-2 sm:px-3 py-2 text-right font-medium">Value</th>
          <th className="px-2 sm:px-3 py-2 text-right font-medium hidden sm:table-cell">
            Gain
          </th>
          <th className="py-2 pl-3 text-right font-medium">In its range</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
        {rows.map((r) => (
          <tr key={r.itemId}>
            <td className="py-2 pr-3 min-w-0">
              <Link
                href={`/items/${r.itemId}`}
                className="font-medium hover:underline"
              >
                {r.name}
              </Link>
              <div className="text-[11px] text-zinc-500">{r.quantity} held</div>
            </td>
            <td className="px-2 sm:px-3 py-2 text-right tabular-nums">
              <Money amount={r.marketValue} currency={currency} />
            </td>
            <td className="px-2 sm:px-3 py-2 text-right tabular-nums hidden sm:table-cell">
              <Money amount={r.unrealized} currency={currency} signed />
            </td>
            <td className="py-2 pl-3 text-right tabular-nums whitespace-nowrap">
              <span className="inline-flex items-center gap-2 justify-end">
                <RangeBar position={r.position} />
                <span className="w-9 text-right font-medium">
                  {percentText(r.position)}
                </span>
              </span>
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
