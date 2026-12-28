import { Card } from "@/components/ui";
import { Money } from "@/components/Money";
import { heldFor, type LotRow, type LotsView } from "@/lib/calc/held_lots";
import type { CostMethod } from "@/lib/calc/holdings";

/** Batches listed at once; the rest sit behind a "show all". */
const SHOWN = 8;

const dateLabel = (d: Date) =>
  d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });

function LotTable({
  rows,
  currency,
  withGain,
}: {
  rows: ReadonlyArray<LotRow>;
  currency: string;
  withGain: boolean;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-[13px] sm:text-sm">
        <thead className="text-[11px] uppercase tracking-wide text-zinc-500">
          <tr>
            <th className="text-left font-medium py-1.5 pr-3">Bought</th>
            <th className="text-right font-medium py-1.5 px-2">Held</th>
            <th className="text-right font-medium py-1.5 px-2">Cost each</th>
            {withGain && (
              <th className="text-right font-medium py-1.5 pl-3">Gain now</th>
            )}
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200/70 dark:divide-zinc-800">
          {rows.map((r, i) => (
            <tr key={`${r.boughtAt.getTime()}-${i}`}>
              <td className="py-2 pr-3 align-top">
                <div className="whitespace-nowrap">{dateLabel(r.boughtAt)}</div>
                <div className="text-[11px] text-zinc-500">
                  {heldFor(r.ageDays)}
                </div>
                {r.sellsNext && (
                  <span className="mt-1 inline-block whitespace-nowrap rounded-full border border-zinc-300 dark:border-zinc-700 px-1.5 py-px text-[10px] text-zinc-600 dark:text-zinc-300">
                    sells first
                  </span>
                )}
              </td>
              <td className="py-2 px-2 text-right tabular-nums align-top">
                {r.qty}
              </td>
              <td className="py-2 px-2 text-right tabular-nums align-top whitespace-nowrap">
                <Money amount={r.costEach} currency={currency} />
              </td>
              {withGain && (
                <td className="py-2 pl-2 text-right tabular-nums align-top whitespace-nowrap">
                  <Money amount={r.gain} currency={currency} signed />
                  {r.gainPct != null && (
                    <div
                      className={`text-[11px] ${
                        r.gainPct > 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : r.gainPct < 0
                            ? "text-rose-600 dark:text-rose-400"
                            : "text-zinc-500"
                      }`}
                    >
                      {r.gainPct > 0 ? "+" : r.gainPct < 0 ? "−" : ""}
                      {Math.abs(r.gainPct * 100).toFixed(1)}%
                    </div>
                  )}
                </td>
              )}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/**
 * The units held, purchase by purchase. Shown only when there is more than one batch: with one,
 * the item's summary already says it all. Each batch's gain is its units at the market price
 * less what they carry, so the batch gains add up to the item's unrealized profit to within
 * rounding (the summary multiplies a rounded average cost; these use each batch's exact cost).
 */
export function HeldLotsCard({
  view,
  currency,
  method,
}: {
  view: LotsView;
  currency: string;
  method: CostMethod;
}) {
  if (view.rows.length < 2) return null;
  const withGain = view.rows.some((r) => r.gain != null);
  const first = view.rows.slice(0, SHOWN);
  const rest = view.rows.slice(SHOWN);
  const avgCost = Math.round(
    view.rows.reduce((s, r) => s + r.costTotal, 0) / view.units,
  );

  return (
    <Card className="p-4">
      <h2 className="font-medium">Units you hold</h2>
      <p className="text-xs text-zinc-500 mt-0.5">
        {view.units} units from {view.purchases} purchases · held{" "}
        {heldFor(Math.round(view.avgAgeDays))} on average, the oldest{" "}
        {heldFor(view.oldestDays)}
      </p>
      <div className="mt-2">
        <LotTable rows={first} currency={currency} withGain={withGain} />
        {rest.length > 0 && (
          <details className="mt-1">
            <summary className="cursor-pointer text-xs text-zinc-500 hover:text-zinc-800 dark:hover:text-zinc-200 py-1">
              Show {rest.length} more purchase{rest.length === 1 ? "" : "s"}
            </summary>
            <LotTable rows={rest} currency={currency} withGain={withGain} />
          </details>
        )}
      </div>
      <p className="text-[11px] text-zinc-500 mt-2 leading-relaxed max-w-prose">
        {method === "fifo" ? (
          <>
            A sale takes the oldest units first, so its profit is worked out
            from the earliest batch above, not from the average.
          </>
        ) : (
          <>
            Your sales use the average cost (
            <Money amount={avgCost} currency={currency} /> each), whichever
            batch the units came from. Change this in Settings.
          </>
        )}
      </p>
    </Card>
  );
}
