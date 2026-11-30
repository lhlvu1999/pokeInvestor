import Link from "next/link";
import { formatAmount } from "@/lib/currency";
import { formatMove, sourceLabel } from "@/lib/calc/price_guard";
import { formatAge } from "@/lib/calc/relative_time";
import type { HeldPriceRow } from "@/lib/server/price_holds";
import { HeldPriceActions } from "./HeldPriceActions";

/**
 * The held prices, one row each: the item, the price that was read, the price it is
 * compared with, and the buttons to decide. `showItem` is off on an item's own page.
 */
export function HeldPriceList({
  rows,
  showItem = true,
  now = new Date(),
}: {
  rows: HeldPriceRow[];
  showItem?: boolean;
  now?: Date;
}) {
  return (
    <div className="flex flex-col gap-3">
      {rows.map((r) => (
        <div
          key={r.id}
          className="rounded-lg border border-amber-300/70 dark:border-amber-800/70 bg-amber-50/60 dark:bg-amber-950/20 p-3 flex flex-col sm:flex-row sm:items-center gap-3 justify-between"
        >
          <div className="min-w-0 flex flex-col gap-0.5">
            {showItem && (
              <Link href={`/items/${r.itemId}`} className="font-medium hover:underline truncate">
                {r.itemName}
              </Link>
            )}
            <div className="text-sm tabular-nums">
              <span className="font-semibold">{formatAmount(r.heldCents, r.currency)}</span>{" "}
              <span className="text-amber-700 dark:text-amber-400 font-medium">
                {formatMove(r.ratio)}
              </span>{" "}
              <span className="text-zinc-500">
                from {formatAmount(r.baselineCents, r.currency)}
              </span>
            </div>
            <div className="text-[11px] text-zinc-500">
              {sourceLabel(r.source)} · first seen {formatAge(r.firstSeenAt, now)} · last seen{" "}
              {formatAge(r.lastSeenAt, now)}
            </div>
          </div>
          <HeldPriceActions holdId={r.id} />
        </div>
      ))}
    </div>
  );
}
