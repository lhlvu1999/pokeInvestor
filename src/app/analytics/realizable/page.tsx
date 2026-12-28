export const dynamic = "force-dynamic";

import Link from "next/link";
import { Card } from "@/components/ui";
import { Money } from "@/components/Money";
import { formatAmount } from "@/lib/currency";
import {
  CATALOGUE_PRICE_MAX_DAYS,
  MIN_SALES,
  STORED_PRICE_MAX_DAYS,
  belowText,
  discountOf,
  gapsBySource,
  percentText,
  ratioOf,
  realizableValue,
  sourceName,
  type SourceGap,
  type SourceValue,
} from "@/lib/calc/realizable";
import { getDashboardData } from "@/lib/server/portfolio";
import { getDisplayCurrency } from "@/lib/server/settings";
import { getSaleGaps } from "@/lib/server/sale_gaps";
import { LoadRatesButton } from "@/components/LoadRatesButton";
import { loadRatesForSaleGaps } from "@/lib/server/sale_gap_actions";

const day = (d: Date) =>
  d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });

/**
 * What your stock would probably bring in, beside what the prices say. Prices are
 * mostly asking prices; your own earlier sales show how far below them you usually
 * got. A description of how past sales went, not a forecast.
 */
export default async function RealizablePage() {
  const currency = await getDisplayCurrency();
  const [{ items, converted }, gapData] = await Promise.all([
    getDashboardData(currency),
    getSaleGaps(),
  ]);
  const gaps = gapsBySource(gapData.samples);
  const result = realizableValue(
    items.map((it, i) => ({
      marketValue: converted[i].marketValue,
      source: it.latestPrice?.source ?? null,
    })),
    gaps,
  );
  const discount = discountOf(result);
  const gapOf = (source: string) => gaps.find((g) => g.source === source);
  const compared = new Set(gapData.samples.map((s) => s.saleId)).size;
  const recent = [...gapData.samples]
    .sort((a, b) => b.soldOn.getTime() - a.soldOn.getTime())
    .slice(0, 30);

  return (
    <div className="flex flex-col gap-5 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Realizable value</h1>
        <p className="text-xs text-zinc-500 mt-1 max-w-prose leading-relaxed">
          Your market value is built from the lowest <strong>asking</strong> prices (eBay,
          SNKRDUNK) and TCGplayer&apos;s market price. Asks are what sellers hope for; what you
          actually received was usually less. For each sale you made, what you got per unit is
          compared with the price the app had for that item shortly before, from each source.
          The middle of those ratios is the usual gap, and applying it to what you hold gives a
          more careful figure. It describes how your past sales went; it is not a forecast.
        </p>
      </div>

      {result.market <= 0 ? (
        <Card className="p-6 text-sm text-zinc-500">
          You don&apos;t hold anything with a market price yet.
        </Card>
      ) : (
        <Card className="p-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Figure label="Market value" note="at the prices above">
              <Money amount={result.market} currency={currency} />
            </Figure>
            <Figure
              label="Realizable value"
              note="after your usual gap"
              strong
            >
              <Money amount={result.realizable} currency={currency} />
            </Figure>
            <Figure
              label="Difference"
              note={
                discount != null ? `${(discount * 100).toFixed(1)}% of the market value` : undefined
              }
            >
              <Money amount={result.realizable - result.market} currency={currency} signed />
            </Figure>
          </div>
          <p className="mt-4 text-xs text-zinc-500 leading-relaxed max-w-prose">
            {result.adjusted <= 0
              ? "None of it could be adjusted yet: there are not enough comparable sales for the sources your prices come from."
              : result.adjusted >= result.market * 0.995
                ? "Every priced item could be adjusted."
                : `${Math.round((result.adjusted / result.market) * 100)}% of the market value could be adjusted; the rest is shown at its price because there are too few sales (or you typed the price). So the real gap is probably larger than shown.`}{" "}
            It is never shown above the market value.
          </p>
        </Card>
      )}

      {result.rows.length > 0 && <HeldTable rows={result.rows} gapOf={gapOf} currency={currency} />}

      <Card className="overflow-x-auto">
        <div className="px-3 sm:px-4 pt-3">
          <h2 className="font-medium">What your sales show</h2>
          <p className="text-xs text-zinc-500">
            {compared} of your {gapData.salesTotal} sales could be compared with a price.{" "}
            {gapData.salesTotal - compared > 0 &&
              "The rest had no stored price from the 14 days before (price tracking started later than your first sales), or were gifts and write-offs."}
          </p>
        </div>
        {gaps.length === 0 ? (
          <p className="px-3 sm:px-4 py-4 text-sm text-zinc-500">No sale could be compared yet.</p>
        ) : (
          <table className="mt-2 w-full text-xs sm:text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-3 sm:px-4 py-2 text-left font-medium">Price from</th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium">Sales</th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium">You got</th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium hidden sm:table-cell">
                  Middle half
                </th>
                <th className="px-3 py-2 text-left font-medium hidden md:table-cell">Period</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {gaps.map((g) => (
                <tr key={g.source}>
                  <td className="px-3 sm:px-4 py-2 font-medium">{sourceName(g.source)}</td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums">
                    {g.n}
                    {g.n < MIN_SALES && (
                      <span className="block text-[11px] text-amber-700 dark:text-amber-400">
                        need {MIN_SALES}
                      </span>
                    )}
                  </td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums">
                    <span className="font-medium">{percentText(g.median)}</span>
                    <span className="block text-[11px] text-zinc-500">{belowText(g.median)}</span>
                  </td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums text-zinc-500 hidden sm:table-cell">
                    {percentText(g.low)}–{percentText(g.high)}
                  </td>
                  <td className="px-3 py-2 text-xs text-zinc-500 hidden md:table-cell">
                    {day(g.firstSale)} – {day(g.lastSale)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>

      {gapData.needsRates.sales > 0 && (
        <Card className="p-4 flex flex-col gap-3">
          <div>
            <h2 className="font-medium text-sm">
              {gapData.needsRates.sales} more sale{gapData.needsRates.sales === 1 ? "" : "s"} can
              be compared with TCGplayer
            </h2>
            <p className="text-xs text-zinc-500 mt-1 max-w-prose leading-relaxed">
              These are items linked to the catalogue, which keeps TCGplayer&apos;s price for
              every day. It is in dollars, so comparing it with what you received needs the
              exchange rate on the day of each sale ({gapData.needsRates.days.length} day
              {gapData.needsRates.days.length === 1 ? "" : "s"}), and those are not stored yet.
              The app never fetches rates on its own for a ledger kept in one currency. Loading
              them requests one public rate file per day, whose address names the day; nothing
              else about you is sent. They are kept, so it happens once.
            </p>
          </div>
          <LoadRatesButton
            days={gapData.needsRates.days.length}
            load={loadRatesForSaleGaps}
            noun="sale"
          />
        </Card>
      )}

      {recent.length > 0 && (
        <Card className="overflow-x-auto">
          <div className="px-3 sm:px-4 pt-3">
            <h2 className="font-medium">The sales behind it</h2>
            <p className="text-xs text-zinc-500">
              Newest first. &ldquo;Price then&rdquo; is the source&apos;s price per unit in the{" "}
              {STORED_PRICE_MAX_DAYS} days before the sale
              {gapData.samples.some((s) => s.via === "catalogue")
                ? `, or the catalogue's on the day (at most ${CATALOGUE_PRICE_MAX_DAYS} days old)`
                : ""}
              . What you got is the amount you entered, per unit.
            </p>
          </div>
          <table className="mt-2 w-full text-xs sm:text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-3 sm:px-4 py-2 text-left font-medium">Sale</th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium">You got</th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium hidden sm:table-cell">
                  Price then
                </th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium">Ratio</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {recent.map((s) => {
                const r = ratioOf(s);
                return (
                  <tr key={`${s.saleId}-${s.source}`}>
                    <td className="px-3 sm:px-4 py-2 min-w-0">
                      <Link href={`/items/${s.itemId}`} className="font-medium hover:underline">
                        {s.itemName}
                      </Link>
                      <div className="text-[11px] text-zinc-500">
                        {day(s.soldOn)} · {s.quantity} sold · vs {sourceName(s.source)}
                      </div>
                    </td>
                    <td className="px-2 sm:px-3 py-2 text-right tabular-nums">
                      {formatAmount(Math.round(s.realizedUnit), s.currency)}
                    </td>
                    <td className="px-2 sm:px-3 py-2 text-right tabular-nums text-zinc-500 hidden sm:table-cell">
                      {formatAmount(Math.round(s.marketUnit), s.currency)}
                    </td>
                    <td className="px-2 sm:px-3 py-2 text-right tabular-nums font-medium">
                      {r == null ? "—" : percentText(r)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}

      <p className="text-[11px] text-zinc-500 leading-relaxed max-w-prose">
        A source needs at least {MIN_SALES} compared sales before its gap is used. An asking price
        (eBay or SNKRDUNK) with too few sales of its own borrows the other&apos;s gap, and says so;
        a TCGplayer price never does, because it is a market price, not an ask. Prices you typed
        in are taken as they are. Each sale counts once however many units it had. See also{" "}
        <Link href="/analytics/vs-market" className="underline hover:no-underline">
          Vs market
        </Link>{" "}
        for how your results compare with the catalogue index, and{" "}
        <Link href="/analytics/buying" className="underline hover:no-underline">
          Buying
        </Link>{" "}
        for the same comparison on your purchases.
      </p>
    </div>
  );
}

function Figure({
  label,
  note,
  strong = false,
  children,
}: {
  label: string;
  note?: string;
  strong?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-zinc-500 font-medium">{label}</div>
      <div
        className={`mt-1 tabular-nums tracking-tight ${strong ? "text-3xl font-semibold" : "text-2xl font-medium"}`}
      >
        {children}
      </div>
      {note && <div className="text-[11px] text-zinc-500 mt-0.5">{note}</div>}
    </div>
  );
}

function basisText(row: SourceValue, gap: SourceGap | undefined): string {
  const c = row.choice;
  switch (c.basis) {
    case "own":
      return `from your ${gap?.n ?? 0} sales`;
    case "assumed":
      return `assumed from your ${sourceName(c.from ?? "")} sales`;
    case "typed":
      return "typed in by you: not adjusted";
    case "none":
      return `${gap?.n ?? 0} of ${MIN_SALES} sales needed: not adjusted`;
  }
}

function HeldTable({
  rows,
  gapOf,
  currency,
}: {
  rows: SourceValue[];
  gapOf: (source: string) => SourceGap | undefined;
  currency: string;
}) {
  return (
    <Card className="overflow-x-auto">
      <div className="px-3 sm:px-4 pt-3">
        <h2 className="font-medium">What you hold, by where its price comes from</h2>
        <p className="text-xs text-zinc-500">Each item is valued from its newest price.</p>
      </div>
      <table className="mt-2 w-full text-xs sm:text-sm">
        <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
          <tr>
            <th className="px-3 sm:px-4 py-2 text-left font-medium">Price from</th>
            <th className="px-2 sm:px-3 py-2 text-right font-medium">Items</th>
            <th className="px-2 sm:px-3 py-2 text-right font-medium">Market</th>
            <th className="px-2 sm:px-3 py-2 text-right font-medium">Realizable</th>
            <th className="px-3 py-2 text-left font-medium hidden md:table-cell">Gap used</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
          {rows.map((r) => (
            <tr key={r.source}>
              <td className="px-3 sm:px-4 py-2 font-medium">{sourceName(r.source)}</td>
              <td className="px-2 sm:px-3 py-2 text-right tabular-nums">{r.items}</td>
              <td className="px-2 sm:px-3 py-2 text-right tabular-nums text-zinc-500">
                <Money amount={r.market} currency={currency} />
              </td>
              <td className="px-2 sm:px-3 py-2 text-right tabular-nums font-medium">
                <Money amount={r.realizable} currency={currency} />
              </td>
              <td className="px-3 py-2 text-xs text-zinc-500 hidden md:table-cell">
                {r.choice.basis === "own" || r.choice.basis === "assumed"
                  ? `${percentText(r.choice.ratio)} of the price, `
                  : ""}
                {basisText(r, gapOf(r.source))}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </Card>
  );
}
