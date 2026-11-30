export const dynamic = "force-dynamic";

import Link from "next/link";
import { listPendingHolds } from "@/lib/server/price_holds";
import { HeldPriceList } from "@/components/HeldPriceList";
import { EmptyState } from "@/components/ui";
import { CONFIRM_RATIO, HOLD_RATIO } from "@/lib/calc/price_guard";

/**
 * Prices read by eBay, TCGplayer, SNKRDUNK or PriceCharting that changed so much from
 * the last price from the same source that they were not used. Each waits here until
 * you decide, or until the next refresh agrees with it (a real move) or goes back to
 * the old price (a blip).
 */
export default async function HeldPricesPage() {
  const rows = await listPendingHolds();
  const up = Math.round((HOLD_RATIO - 1) * 100);
  const down = Math.round((1 - 1 / HOLD_RATIO) * 100);
  const agree = Math.round((CONFIRM_RATIO - 1) * 100);
  return (
    <div className="flex flex-col gap-5 max-w-4xl">
      <div>
        <Link href="/items" className="text-sm text-zinc-500 hover:underline">
          ← Items
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">Prices held for review</h1>
        <p className="text-xs text-zinc-500 mt-1 max-w-prose leading-relaxed">
          A price that jumps up {up}% or more, or falls {down}% or more, from the last price
          from the same source is not used straight away: one bad read could swing your whole
          portfolio value. It waits here. If the next refresh gives the same price (within{" "}
          {agree}%) it is saved by itself; if it goes back to the old price, the held one is
          dropped. Or decide now: <strong>Use this price</strong> saves it,{" "}
          <strong>Ignore it</strong> keeps the old one. Prices you type in are never held.
        </p>
      </div>
      {rows.length === 0 ? (
        <EmptyState
          title="Nothing is waiting"
          description="Every automated price so far was close to the last one, or has been settled."
        />
      ) : (
        <HeldPriceList rows={rows} />
      )}
    </div>
  );
}
