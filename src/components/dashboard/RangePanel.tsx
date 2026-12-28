import Link from "next/link";
import { ItemLink } from "@/components/ItemDrawer";
import { ItemThumb } from "@/components/ItemThumb";
import { Money } from "@/components/Money";
import { RangeBar } from "@/components/RangeBar";
import { Card } from "@/components/ui";
import { percentText } from "@/lib/calc/realizable";
import { nearTop, type HeldPositions } from "@/lib/calc/range_now";

/** Items listed; the rest are on the Selling page. */
const LISTED = 5;
/**
 * "Near the top of their range": what you hold whose price is at the high end of its last
 * 90 days, beside how often you have sold at that end before. Where prices are, not a signal to
 * sell: a price near the top of its range has often been rising. Hidden when nothing is there.
 */
export function RangePanel({
  held,
  soldTopShare,
  currency,
}: {
  held: HeldPositions;
  /** The share of your past sales made in the top third of their range; null if unknown. */
  soldTopShare: number | null;
  currency: string;
}) {
  const near = nearTop(held.rows);
  if (near.length === 0) return null;
  const shown = near.slice(0, LISTED);

  return (
    <Card className="overflow-hidden">
      <div className="px-4 py-3 border-b border-zinc-200/80 dark:border-zinc-800">
        <h2 className="font-medium text-sm">
          Near the top of their range{" "}
          <span className="text-xs text-zinc-500 font-normal">
            last 90 days · catalogue prices
          </span>
        </h2>
      </div>
      <ul>
        {shown.map((r) => (
          <li key={r.itemId}>
            <ItemLink
              itemId={r.itemId}
              className="flex items-center gap-2.5 px-4 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 transition-colors"
            >
              <ItemThumb imageUrl={r.imageUrl} name={r.name} size={24} />
              <span className="min-w-0 flex-1">
                <span className="block text-sm truncate">{r.name}</span>
                <span className="block text-[10px] text-zinc-500 tabular-nums">
                  {r.quantity} held ·{" "}
                  <Money amount={r.marketValue} currency={currency} />
                </span>
              </span>
              <span className="shrink-0 inline-flex items-center gap-2 tabular-nums">
                <RangeBar position={r.position} />
                <span className="w-9 text-right text-sm font-medium">
                  {percentText(r.position)}
                </span>
              </span>
            </ItemLink>
          </li>
        ))}
      </ul>
      <div className="px-4 py-2.5 border-t border-zinc-200/80 dark:border-zinc-800 text-[11px] text-zinc-500 leading-relaxed">
        {near.length} of {held.rows.length} placed items
        {soldTopShare != null && (
          <>
            ; {percentText(soldTopShare)} of your past sales were made in the
            top third of their range
          </>
        )}
        .{" "}
        <Link
          href="/analytics/selling"
          className="underline hover:no-underline"
        >
          See all
        </Link>
      </div>
    </Card>
  );
}
