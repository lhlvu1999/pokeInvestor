import { ItemLink } from "@/components/ItemDrawer";
import { Card, StatCard } from "@/components/ui";
import { tone } from "@/lib/calc/format_delta";
import { heldFor } from "@/lib/calc/held_lots";
import { changeLabel } from "@/lib/calc/set_list";
import { MIN_SOLD, type UsualWait } from "@/lib/calc/sell_time";
import { OLD_DAYS, type StockAge } from "@/lib/calc/stock_age";
import { formatCompactAmount } from "@/lib/currency";

const pct = (share: number) => `${Math.round(share * 100)}%`;
const plural = (n: number, one: string, many: string) =>
  `${n.toLocaleString("en-US")} ${n === 1 ? one : many}`;
const signed = (n: number, currency: string) =>
  `${n >= 0 ? "+" : "−"}${formatCompactAmount(Math.abs(n), currency)}`;

/**
 * How long you have held what you hold, by when each purchase was made: the average age, the age
 * half the money is older than, how much is over six months old and what that has done. It
 * describes how long the money has been tied up, not what to do about it.
 */
export function StockAgeCard({
  age,
  usual,
  skipped,
  currency,
}: {
  age: StockAge;
  usual: UsualWait | null;
  skipped: number;
  currency: string;
}) {
  const oldLabel = `${Math.round(OLD_DAYS / 30.4)} months`;
  return (
    <Card className="p-4">
      <h2 className="font-medium">How long you have held it</h2>
      <p className="text-xs text-zinc-500 mt-0.5 max-w-prose leading-relaxed">
        The units you hold, by how long ago you bought them, purchase by
        purchase. Cost is what they carry; gain is at today&apos;s market price.
      </p>

      <div className="mt-4 grid grid-cols-2 lg:grid-cols-4 gap-3">
        <StatCard label="Average age" hint="of a unit you hold">
          {heldFor(age.avgDays)}
        </StatCard>
        <StatCard label="Half the money is older than" hint="by what it cost">
          {heldFor(age.medianDays)}
        </StatCard>
        <StatCard
          label={`Held over ${oldLabel}`}
          hint={`${formatCompactAmount(age.old.cost, currency)} · ${plural(age.old.units, "unit", "units")}`}
        >
          {pct(age.old.share)}
        </StatCard>
        <StatCard
          label="Their gain"
          hint={
            age.old.gainPct != null
              ? `${signed(age.old.gain, currency)} on those with a price`
              : "no price to compare with"
          }
        >
          {age.old.gainPct != null ? (
            <span className={tone(age.old.gainPct)}>
              {changeLabel(age.old.gainPct)}
            </span>
          ) : (
            "—"
          )}
        </StatCard>
      </div>

      <div className="mt-4 overflow-x-auto">
        <table className="w-full text-xs sm:text-sm">
          <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
            <tr>
              <th className="py-2 pr-2 text-left font-medium">Bought</th>
              <th className="px-1.5 sm:px-3 py-2 text-right font-medium">
                Units
              </th>
              <th className="px-1.5 sm:px-3 py-2 text-right font-medium">
                Cost
              </th>
              <th className="px-1.5 sm:px-3 py-2 text-right font-medium">
                Gain
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {age.bands.map((b) => (
              <tr key={b.key}>
                <td className="py-2 pr-2 min-w-0">
                  <div className="font-medium">{b.label} ago</div>
                  <div className="text-[11px] text-zinc-500">
                    {plural(b.items, "item", "items")}
                  </div>
                </td>
                <td className="px-1.5 sm:px-3 py-2 text-right tabular-nums">
                  {b.units.toLocaleString("en-US")}
                </td>
                <td className="px-1.5 sm:px-3 py-2 text-right tabular-nums">
                  {formatCompactAmount(b.cost, currency)}
                  <div className="text-[11px] text-zinc-500">
                    {pct(b.share)}
                  </div>
                </td>
                <td className="px-1.5 sm:px-3 py-2 text-right tabular-nums">
                  {b.gainPct != null ? (
                    <>
                      <span className={tone(b.gainPct)}>
                        {changeLabel(b.gainPct)}
                      </span>
                      <div className="text-[11px] text-zinc-500">
                        {signed(b.gain, currency)}
                      </div>
                    </>
                  ) : (
                    <span className="text-zinc-400">—</span>
                  )}
                  {b.unpricedUnits > 0 && b.gainPct != null && (
                    <div className="text-[11px] text-zinc-500">
                      {b.unpricedUnits} unpriced
                    </div>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {age.oldItems.length > 0 && (
        <div className="mt-5">
          <h3 className="text-sm font-medium">
            {`Most money held over ${oldLabel}`}
          </h3>
          <ul className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800">
            {age.oldItems.map((r) => (
              <li key={r.itemId}>
                <ItemLink
                  itemId={r.itemId}
                  className="flex items-baseline justify-between gap-3 py-2 text-sm hover:bg-zinc-50 dark:hover:bg-zinc-800/50"
                >
                  <span className="min-w-0">
                    <span className="block truncate">{r.name}</span>
                    <span className="block text-[11px] text-zinc-500">
                      {plural(r.units, "unit", "units")} · oldest{" "}
                      {heldFor(r.oldestDays)}
                    </span>
                  </span>
                  <span className="shrink-0 text-right tabular-nums">
                    {formatCompactAmount(r.cost, currency)}
                    {r.gainPct != null ? (
                      <span className={`block text-[11px] ${tone(r.gainPct)}`}>
                        {changeLabel(r.gainPct)}
                      </span>
                    ) : (
                      <span className="block text-[11px] text-zinc-400">
                        no price
                      </span>
                    )}
                  </span>
                </ItemLink>
              </li>
            ))}
          </ul>
        </div>
      )}
      {usual && usual.rows.length > 0 && (
        <div className="mt-5">
          <h3 className="text-sm font-medium">
            Against how long you usually take to sell
          </h3>
          <p className="mt-1 text-xs text-zinc-600 dark:text-zinc-300 leading-relaxed max-w-prose">
            {`${plural(usual.longerUnits, "unit", "units")} of the ${usual.comparedUnits.toLocaleString("en-US")} you hold in these kinds (${formatCompactAmount(usual.longerCost, currency)} of cost) have been held longer than three quarters of what you sold of the same kind.`}
          </p>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="py-2 pr-2 text-left font-medium">Kind</th>
                  <th className="px-1.5 sm:px-3 py-2 text-right font-medium">
                    Usually sold after
                  </th>
                  <th className="px-1.5 sm:px-3 py-2 text-right font-medium">
                    Held longer
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {usual.rows.map((r) => (
                  <tr key={r.kind}>
                    <td className="py-2 pr-2 min-w-0">
                      <div className="font-medium">{r.label}</div>
                      <div className="text-[11px] text-zinc-500">
                        {`${plural(r.sales, "sale", "sales")} · ${plural(r.heldUnits, "unit", "units")} held`}
                      </div>
                    </td>
                    <td className="px-1.5 sm:px-3 py-2 text-right tabular-nums">
                      {heldFor(r.medianDays)}
                      <div className="text-[11px] text-zinc-500">
                        3 in 4 within {heldFor(r.threeInFourDays)}
                      </div>
                    </td>
                    <td className="px-1.5 sm:px-3 py-2 text-right tabular-nums">
                      {r.longerUnits > 0 ? (
                        <>
                          {plural(r.longerUnits, "unit", "units")}
                          <div className="text-[11px] text-zinc-500">
                            {formatCompactAmount(r.longerCost, currency)}
                          </div>
                        </>
                      ) : (
                        <span className="text-zinc-400">none</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-2 text-[11px] text-zinc-500 leading-relaxed max-w-prose">
            {`Measured from purchase to sale over the units you sold (normal sales only), for kinds with at least ${MIN_SOLD} sales. A bulk trade of many units counts as one sale. Under first in, first out, the oldest units count as the ones that sold.`}
            {usual.uncomparedUnits > 0 &&
              ` ${plural(usual.uncomparedUnits, "unit", "units")} (${formatCompactAmount(usual.uncomparedCost, currency)}) in other kinds have too few sales to compare.`}{" "}
            It is your own history: something you are keeping on purpose looks
            overdue here whatever it would fetch.
          </p>
        </div>
      )}
      <p className="mt-3 text-[11px] text-zinc-500 leading-relaxed max-w-prose">
        Which purchases are still held follows your cost method (under first in,
        first out the oldest go first). Units still on the way are not counted.
        Gain leaves out items with no market price.
        {skipped > 0 &&
          ` ${plural(skipped, "item", "items")} whose purchases would not add up ${skipped === 1 ? "is" : "are"} left out.`}
      </p>
    </Card>
  );
}
