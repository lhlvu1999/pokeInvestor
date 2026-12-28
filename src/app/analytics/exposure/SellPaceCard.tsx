import { ItemLink } from "@/components/ItemDrawer";
import { Card, StatCard } from "@/components/ui";
import {
  monthsText,
  perMonthText,
  windowText,
  type SellPace,
} from "@/lib/calc/sell_pace";
import { formatCompactAmount } from "@/lib/currency";

const pct = (share: number) => `${Math.round(share * 100)}%`;
const units = (n: number) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? "unit" : "units"}`;
const items = (n: number) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? "item" : "items"}`;

/**
 * How fast you have been selling against what you hold: the units sold over the last six months,
 * how long today's stock would take at that pace, and how much of it is in products that have not
 * sold at all in that time. It describes your own selling, not the market.
 */
export function SellPaceCard({
  pace,
  currency,
}: {
  pace: SellPace;
  currency: string;
}) {
  const when = windowText(pace.window.days);
  const { active, idle } = pace;
  return (
    <Card className="p-4">
      <h2 className="font-medium">How fast it has been selling</h2>
      <p className="text-xs text-zinc-500 mt-0.5 max-w-prose leading-relaxed">
        What you sold in the {when}, against what you hold now. It counts what
        you chose to sell, not how fast the market would take it.
      </p>

      <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard
          label={`Sold, ${when}`}
          hint={
            pace.perMonth != null
              ? `about ${perMonthText(pace.perMonth)} a month`
              : "nothing sold"
          }
        >
          {units(pace.soldUnits)}
        </StatCard>
        <StatCard
          label="To clear at that pace"
          hint={`${units(pace.unitsHeld)} held`}
        >
          {pace.monthsToClear != null ? monthsText(pace.monthsToClear) : "—"}
        </StatCard>
        <StatCard
          label="Held, sold lately"
          hint={`${units(active.units)} in ${items(active.items)}`}
        >
          {pct(active.share)}
        </StatCard>
        <StatCard
          label={`Held, none sold`}
          hint={`${units(idle.units)} in ${items(idle.items)}`}
        >
          {pct(idle.share)}
        </StatCard>
      </div>
      <p className="mt-2 text-[11px] text-zinc-500 leading-relaxed max-w-prose">
        The two shares are of the stock&apos;s value: how much sits in products
        you sold some of in the {when}, and how much in products you sold none
        of.
      </p>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-xs sm:text-sm">
          <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
            <tr>
              <th className="py-2 pr-2 text-left font-medium">Kind</th>
              <th className="px-1.5 sm:px-3 py-2 text-right font-medium">
                You hold
              </th>
              <th className="px-1.5 sm:px-3 py-2 text-right font-medium">
                Sold
              </th>
              <th className="px-1.5 sm:px-3 py-2 text-right font-medium">
                At that pace
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {pace.byKind.map((k) => (
              <tr key={k.product}>
                <td className="py-2 pr-2 min-w-0">
                  <div className="font-medium">{k.label}</div>
                  <div className="text-[11px] text-zinc-500">
                    {items(k.items)}
                  </div>
                </td>
                <td className="px-1.5 sm:px-3 py-2 text-right tabular-nums">
                  {units(k.units)}
                  <div className="text-[11px] text-zinc-500">
                    {formatCompactAmount(k.value, currency)} · {pct(k.share)}
                  </div>
                </td>
                <td className="px-1.5 sm:px-3 py-2 text-right tabular-nums">
                  {k.soldUnits > 0 ? (
                    units(k.soldUnits)
                  ) : (
                    <span className="text-zinc-400">none</span>
                  )}
                </td>
                <td className="px-1.5 sm:px-3 py-2 text-right tabular-nums">
                  {k.monthsToClear != null ? (
                    monthsText(k.monthsToClear)
                  ) : (
                    <span className="text-zinc-400">—</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {pace.idleTop.length > 0 && (
        <div className="mt-5">
          <h3 className="text-sm font-medium">
            {`Biggest holdings with no sale in the ${when}`}
          </h3>
          <ul className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800">
            {pace.idleTop.map((r) => (
              <li key={r.itemId}>
                <ItemLink
                  itemId={r.itemId}
                  className="flex items-baseline justify-between gap-3 py-2 text-sm hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
                >
                  <span className="min-w-0">
                    <span className="block truncate">{r.name}</span>
                    <span className="block text-[11px] text-zinc-500">
                      {r.lastSoldDaysAgo == null
                        ? "never sold"
                        : `last sold ${r.lastSoldDaysAgo} days ago`}
                    </span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    {formatCompactAmount(r.value, currency)}
                    <span className="block text-[11px] text-zinc-500">
                      {units(r.units)}
                    </span>
                  </span>
                </ItemLink>
              </li>
            ))}
          </ul>
        </div>
      )}
      <p className="mt-3 text-[11px] text-zinc-500 leading-relaxed max-w-prose">
        Units, so a case counts the same as a pin. Sales that were gifts, losses
        or opened product, and sales for nothing, are not counted. A history
        shorter than six months is measured over its own days.
      </p>
    </Card>
  );
}
