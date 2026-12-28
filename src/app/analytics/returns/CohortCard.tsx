import Link from "next/link";
import { Card } from "@/components/ui";
import {
  GROUPS,
  GROUP_LABELS,
  type CohortRow,
  type Cohorts,
  type Group,
} from "@/lib/calc/cohorts";
import { tone } from "@/lib/calc/format_delta";
import { changeLabel } from "@/lib/calc/set_list";
import { formatCompactAmount } from "@/lib/currency";

const pct = (share: number) => `${Math.round(share * 100)}%`;
const signed = (n: number, currency: string) =>
  `${n >= 0 ? "+" : "−"}${formatCompactAmount(Math.abs(n), currency)}`;

const TITLES: Record<Group, string> = {
  month: "By month bought",
  kind: "By kind of product",
  set: "By set",
};

const BLURBS: Record<Group, string> = {
  month:
    "What the money you put in each month has turned into: what its purchases cost, against what their sold units brought in plus what the rest is worth now. Sold or still held, whichever item it was.",
  kind: "What each kind of product has made in all, sold or still held: what it cost, against what its sold units brought in plus what you still hold is worth now. The kind comes from the item's name (the catalogue's name when it is linked).",
  set: "What each set has made in all, sold or still held: what it cost, against what its sold units brought in plus what you still hold is worth now. Items not linked to the catalogue have no set.",
};

/**
 * What the money put in has turned into so far, grouped by the month it went in, the kind of
 * product or the set: the cost of the purchases against what their sold units brought in plus
 * what the rest is worth today. It says how each group has done, not how good a buyer you were.
 */
export function CohortCard({
  group,
  data,
  skipped,
  currency,
  hrefFor,
}: {
  group: Group;
  data: Cohorts;
  skipped: number;
  currency: string;
  hrefFor: (g: Group) => string;
}) {
  if (data.rows.length === 0) return null;
  return (
    <Card className="overflow-x-auto">
      <div className="p-4 pb-2">
        <h2 className="font-medium">{TITLES[group]}</h2>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          {GROUPS.map((g) => (
            <Link
              key={g}
              href={hrefFor(g)}
              scroll={false}
              aria-current={g === group ? "true" : undefined}
              className={`rounded-full border px-3 py-1 text-xs ${
                g === group
                  ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                  : "border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              }`}
            >
              {GROUP_LABELS[g]}
            </Link>
          ))}
        </div>
        <p className="mt-2 text-xs text-zinc-500 leading-relaxed max-w-prose">
          {BLURBS[group]}
        </p>
      </div>
      <table className="w-full text-xs sm:text-sm">
        <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
          <tr>
            <th className="px-3 sm:px-4 py-2 text-left font-medium">
              {group === "month" ? "Bought" : GROUP_LABELS[group]}
            </th>
            <th className="px-1.5 sm:px-3 py-2 text-right font-medium">
              Put in
            </th>
            <th className="px-3 py-2 text-right font-medium hidden sm:table-cell">
              Sold
            </th>
            <th className="px-3 py-2 text-right font-medium hidden sm:table-cell">
              Still held
            </th>
            <th className="px-1.5 sm:px-3 py-2 text-right font-medium">Gain</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {data.rows.map((r) => (
            <Row key={r.key} r={r} currency={currency} />
          ))}
          <Row r={data.total} currency={currency} total />
        </tbody>
      </table>
      <p className="p-4 pt-3 text-[11px] text-zinc-500 leading-relaxed max-w-prose">
        {group === "month"
          ? "An earlier month has had longer, and a market that rises or falls lifts or sinks every month together, so a gap between months is not simply skill. "
          : "A group that is mostly recent purchases has had little time, and a market that rises or falls lifts or sinks every group together. "}
        Units paid for and not yet received, and items with no market price, are
        counted at what they cost. The gains add up to your total profit.
        {skipped > 0 &&
          ` ${skipped} ${skipped === 1 ? "item is" : "items are"} left out (purchases that would not add up, or no exchange rate).`}
      </p>
    </Card>
  );
}

function Row({
  r,
  currency,
  total = false,
}: {
  r: CohortRow;
  currency: string;
  total?: boolean;
}) {
  return (
    <tr className={total ? "font-medium bg-zinc-50 dark:bg-zinc-900/60" : ""}>
      <td className="px-3 sm:px-4 py-2 min-w-0">
        {r.label}
        <div className="text-[11px] font-normal text-zinc-500">
          {r.units.toLocaleString("en-US")} {r.units === 1 ? "unit" : "units"}
        </div>
      </td>
      <td className="px-1.5 sm:px-3 py-2 text-right tabular-nums">
        {formatCompactAmount(r.invested, currency)}
      </td>
      <td className="px-3 py-2 text-right tabular-nums hidden sm:table-cell">
        {r.soldUnits > 0 ? (
          <>
            {formatCompactAmount(r.proceeds, currency)}
            <div className="text-[11px] font-normal text-zinc-500">
              {pct(r.soldShare)} of units
            </div>
          </>
        ) : (
          <span className="text-zinc-400">none</span>
        )}
      </td>
      <td className="px-3 py-2 text-right tabular-nums hidden sm:table-cell">
        {r.heldUnits > 0 ? (
          <>
            {formatCompactAmount(r.heldValue, currency)}
            <div className="text-[11px] font-normal text-zinc-500">
              {r.heldUnits.toLocaleString("en-US")}{" "}
              {r.heldUnits === 1 ? "unit" : "units"}
              {r.atCostValue > 0 &&
                ` · ${formatCompactAmount(r.atCostValue, currency)} at cost`}
            </div>
          </>
        ) : (
          <span className="text-zinc-400">none</span>
        )}
      </td>
      <td className="px-1.5 sm:px-3 py-2 text-right tabular-nums">
        {r.gainPct != null ? (
          <>
            <span className={tone(r.gainPct)}>{changeLabel(r.gainPct)}</span>
            <div className="text-[11px] font-normal text-zinc-500">
              {signed(r.gain, currency)}
            </div>
          </>
        ) : (
          <>
            <span className="text-zinc-400">—</span>
            <div className="text-[11px] font-normal text-zinc-500">
              {signed(r.gain, currency)}
            </div>
          </>
        )}
      </td>
    </tr>
  );
}
