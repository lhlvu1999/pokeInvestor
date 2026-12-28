export const dynamic = "force-dynamic";

import Link from "next/link";
import { Card } from "@/components/ui";
import { LoadRatesButton } from "@/components/LoadRatesButton";
import { Figure } from "../Figure";
import { TimingCard } from "../TimingCard";
import { formatAmount } from "@/lib/currency";
import {
  CATALOGUE_PRICE_MAX_DAYS,
  MIN_BUYS,
  STORED_PRICE_MAX_DAYS,
  buyGapsBySource,
  extremes,
  gapText,
  gapsByKind,
  purchaseCount,
  gapsByQuarter,
  headlineGap,
  type BuyGap,
  type BuyRow,
} from "@/lib/calc/buy_gaps";
import { percentText, sourceName } from "@/lib/calc/realizable";
import { getBuyGaps } from "@/lib/server/buy_gaps";
import { loadRatesForBuyGaps } from "@/lib/server/buy_gap_actions";

const day = (d: Date) =>
  d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** Under the price is good news on a purchase, over it is not; near it is neither. */
const tone = (ratio: number) =>
  ratio < 0.98
    ? "text-emerald-700 dark:text-emerald-400"
    : ratio > 1.02
      ? "text-rose-700 dark:text-rose-400"
      : "";

/**
 * How your purchases went, looking back: what you paid beside the market price on the day,
 * and where in its recent range the price stood. A description of what happened, not a
 * score and not advice.
 */
export default async function BuyingPage() {
  const data = await getBuyGaps();
  const gaps = buyGapsBySource(data.samples);
  const lead = headlineGap(gaps);
  const quarters = lead ? gapsByQuarter(data.samples, lead.source) : [];
  const kinds = lead ? gapsByKind(data.samples, lead.source) : [];
  const picks = lead ? extremes(data.samples, lead.source) : null;
  const compared = new Set(data.samples.map((s) => s.buyId)).size;
  // The transactions behind the lead figure, before runs of identical ones are counted once.
  const leadTransactions = lead
    ? data.samples.filter((s) => s.source === lead.source).length
    : 0;

  return (
    <div className="flex flex-col gap-5 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Buying</h1>
        <p className="text-xs text-zinc-500 mt-1 max-w-prose leading-relaxed">
          Your purchases, looking back: what you paid for each against the
          market price on the day you bought, and where in its recent range that
          price stood. It describes what happened. Prices where you buy differ
          from the US market for reasons that are not about skill (shipping,
          tax, what is on offer locally), and a price that keeps rising is
          always near the top of its range, so read it as how your usual way of
          buying compares, not as a score.
        </p>
      </div>

      <Card className="p-5">
        <h2 className="font-medium">What you paid against the market price</h2>
        {lead ? (
          <>
            <p className="text-xs text-zinc-500 mt-0.5">
              {lead.n} purchases ({leadTransactions} of your {data.buysTotal}{" "}
              transactions; a product bought several times on one day at one
              price counts as one purchase), each compared with{" "}
              {sourceName(lead.source)}&apos;s price per unit
              {lead.source === "tcgplayer" ? " (from the catalogue)" : ""} at
              the time,
              {` ${day(lead.first)} – ${day(lead.last)}`}. What you paid
              includes any shipping.
            </p>
            <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
              <Figure label="Usual price paid" note={gapText(lead.median)}>
                <span className={tone(lead.median)}>
                  {percentText(lead.median)}
                </span>{" "}
                <span className="text-sm text-zinc-500 font-normal">
                  of the price
                </span>
              </Figure>
              <Figure
                label="Middle half"
                note="half of your purchases fall in this range"
              >
                {percentText(lead.low)}–{percentText(lead.high)}
              </Figure>
              <MoneyFigure gap={lead} />
            </div>
          </>
        ) : (
          <p className="text-sm text-zinc-500 mt-2 max-w-prose">
            Too few purchases could be compared yet: a figure needs at least{" "}
            {MIN_BUYS} from one source (a product bought several times on one
            day at one price counts once), and {compared} of your{" "}
            {data.buysTotal} transactions could be compared.
            {data.needsRates.buys > 0 &&
              " Loading the exchange rates below would add more."}
          </p>
        )}
      </Card>

      {data.needsRates.buys > 0 && (
        <Card className="p-4 flex flex-col gap-3">
          <div>
            <h2 className="font-medium text-sm">
              {data.needsRates.buys} more purchase
              {data.needsRates.buys === 1 ? "" : "s"} can be compared with
              TCGplayer
            </h2>
            <p className="text-xs text-zinc-500 mt-1 max-w-prose leading-relaxed">
              These are items linked to the catalogue, which keeps
              TCGplayer&apos;s price for every day. It is in dollars, so
              comparing it with what you paid needs the exchange rate on the day
              of each purchase ({data.needsRates.days.length} day
              {data.needsRates.days.length === 1 ? "" : "s"}), and those are not
              stored yet. The app never fetches rates on its own for a ledger
              kept in one currency. Loading them requests one public rate file
              per day, whose address names the day; nothing else about you is
              sent. They are kept, so it happens once.
            </p>
          </div>
          <LoadRatesButton
            days={data.needsRates.days.length}
            load={loadRatesForBuyGaps}
            noun="purchase"
          />
        </Card>
      )}

      {gaps.length > 1 && (
        <Card className="overflow-x-auto">
          <div className="px-3 sm:px-4 pt-3">
            <h2 className="font-medium">By where the price comes from</h2>
            <p className="text-xs text-zinc-500">
              Asking prices (eBay, SNKRDUNK) run above what things sell for, so
              they are not the same yardstick as TCGplayer&apos;s market price.
            </p>
          </div>
          <table className="mt-2 w-full text-xs sm:text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-3 sm:px-4 py-2 text-left font-medium">
                  Price from
                </th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium">
                  Purchases
                </th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium">
                  You paid
                </th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium hidden sm:table-cell">
                  Middle half
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {gaps.map((g) => (
                <tr key={g.source}>
                  <td className="px-3 sm:px-4 py-2 font-medium">
                    {sourceName(g.source)}
                  </td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums">
                    {g.n}
                    {g.n < MIN_BUYS && (
                      <span className="block text-[11px] text-amber-700 dark:text-amber-400">
                        need {MIN_BUYS}
                      </span>
                    )}
                  </td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums">
                    <span className={`font-medium ${tone(g.median)}`}>
                      {percentText(g.median)}
                    </span>
                    <span className="block text-[11px] text-zinc-500">
                      {gapText(g.median)}
                    </span>
                  </td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums text-zinc-500 hidden sm:table-cell">
                    {percentText(g.low)}–{percentText(g.high)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {lead && quarters.length > 0 && (
        <Card className="overflow-x-auto">
          <div className="px-3 sm:px-4 pt-3">
            <h2 className="font-medium">Quarter by quarter</h2>
            <p className="text-xs text-zinc-500">
              Against {sourceName(lead.source)}. A quarter needs at least 3
              purchases to be listed.
            </p>
          </div>
          <table className="mt-2 w-full text-xs sm:text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-3 sm:px-4 py-2 text-left font-medium">
                  Quarter
                </th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium">
                  Purchases
                </th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium">
                  Units
                </th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium">
                  You paid
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {quarters.map((q) => (
                <tr key={q.period}>
                  <td className="px-3 sm:px-4 py-2 font-medium">{q.period}</td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums">
                    {q.n}
                  </td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums text-zinc-500">
                    {q.units}
                  </td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums">
                    <span className={`font-medium ${tone(q.median)}`}>
                      {percentText(q.median)}
                    </span>
                    <span className="block text-[11px] text-zinc-500">
                      {gapText(q.median)}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {lead && kinds.length > 1 && (
        <Card className="overflow-x-auto">
          <div className="px-3 sm:px-4 pt-3">
            <h2 className="font-medium">By kind of product</h2>
            <p className="text-xs text-zinc-500">
              Against {sourceName(lead.source)}, from the item&apos;s name. A
              kind needs at least 3 purchases to be listed.
            </p>
          </div>
          <table className="mt-2 w-full text-xs sm:text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="px-3 sm:px-4 py-2 text-left font-medium">
                  Kind
                </th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium">
                  Purchases
                </th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium hidden sm:table-cell">
                  Units
                </th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium">
                  You paid
                </th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium hidden sm:table-cell">
                  Middle half
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {kinds.map((k) => (
                <tr key={k.kind}>
                  <td className="px-3 sm:px-4 py-2 font-medium">{k.label}</td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums">
                    {k.n}
                  </td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums text-zinc-500 hidden sm:table-cell">
                    {k.units}
                  </td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums">
                    <span className={`font-medium ${tone(k.median)}`}>
                      {percentText(k.median)}
                    </span>
                    <span className="block text-[11px] text-zinc-500">
                      {gapText(k.median)}
                    </span>
                  </td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums text-zinc-500 hidden sm:table-cell">
                    {percentText(k.low)}–{percentText(k.high)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {picks && (picks.under.length > 0 || picks.over.length > 0) && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <Picks
            title="Furthest under the price"
            note="Where you paid least against the market."
            rows={picks.under}
          />
          <Picks
            title="Furthest over the price"
            note="Where you paid most against the market."
            rows={picks.over}
          />
        </div>
      )}

      {picks && picks.suspect.length > 0 && (
        <Card className="p-4" id="far">
          <h2 className="font-medium text-sm">
            {purchaseCount(picks.suspect)} purchase
            {purchaseCount(picks.suspect) === 1 ? "" : "s"} far from the price
          </h2>
          <p className="text-xs text-zinc-500 mt-0.5 max-w-prose leading-relaxed">
            Three times the price or more, or a third of it or less. That is
            more often an amount typed with a digit too many or too few, or a
            different product, than a real deal, so these are left out of the
            lists above. Worth a look.
          </p>
          <ul className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800 text-sm">
            {picks.suspect.slice(0, 10).map((r) => (
              <PickRow key={`${r.buyId}-${r.source}`} row={r} edit />
            ))}
          </ul>
        </Card>
      )}

      <TimingCard samples={data.timing} direction="buy" />

      <p className="text-[11px] text-zinc-500 leading-relaxed max-w-prose">
        A purchase is compared with a price the app stored for that item in the{" "}
        {STORED_PRICE_MAX_DAYS} days before, or with the catalogue&apos;s
        TCGplayer price on the day (at most {CATALOGUE_PRICE_MAX_DAYS} days
        old), converted at that day&apos;s exchange rate. Each purchase counts
        once however many units it had; purchases for nothing are left out. See
        also{" "}
        <Link
          href="/analytics/realizable"
          className="underline hover:no-underline"
        >
          Realizable
        </Link>{" "}
        for the same comparison on your sales.
      </p>
    </div>
  );
}

/** The money-weighted version, only when the purchases share one currency to add up. */
function MoneyFigure({ gap }: { gap: BuyGap }) {
  if (gap.currency == null || !Number.isFinite(gap.moneyRatio)) return null;
  return (
    <Figure
      label="By money"
      note={`${formatAmount(Math.round(gap.paid), gap.currency)} paid for what the price said was ${formatAmount(Math.round(gap.worth), gap.currency)}`}
    >
      <span className={tone(gap.moneyRatio)}>
        {percentText(gap.moneyRatio)}
      </span>{" "}
      <span className="text-sm text-zinc-500 font-normal">of the price</span>
    </Figure>
  );
}

function PickRow({ row, edit = false }: { row: BuyRow; edit?: boolean }) {
  return (
    <li className="py-2 flex items-start justify-between gap-3">
      <div className="min-w-0">
        <Link
          href={`/items/${row.itemId}`}
          className="font-medium hover:underline"
        >
          {row.itemName}
        </Link>
        <div className="text-[11px] text-zinc-500 tabular-nums">
          {day(row.boughtOn)} · {row.quantity} bought · paid{" "}
          {formatAmount(Math.round(row.paidUnit), row.currency)} each, price{" "}
          {formatAmount(Math.round(row.marketUnit), row.currency)}
        </div>
      </div>
      <div className="shrink-0 text-right">
        <div className={`tabular-nums font-medium text-sm ${tone(row.ratio)}`}>
          {row.ratio >= 2 ? `${row.ratio.toFixed(1)}×` : percentText(row.ratio)}
        </div>
        {edit && (
          <Link
            // One purchase goes straight to its edit form; a run of them to the item, where each
            // has its own Edit.
            href={
              row.buyIds.length === 1
                ? `/transactions/${row.buyIds[0]}/edit`
                : `/items/${row.itemId}`
            }
            className="text-[11px] font-medium text-sky-700 dark:text-sky-400 hover:underline"
          >
            {row.buyIds.length === 1
              ? "Edit"
              : `Open item (${row.buyIds.length})`}
          </Link>
        )}
      </div>
    </li>
  );
}

function Picks({
  title,
  note,
  rows,
}: {
  title: string;
  note: string;
  rows: BuyRow[];
}) {
  return (
    <Card className="p-4">
      <h2 className="font-medium">{title}</h2>
      <p className="text-xs text-zinc-500">{note}</p>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-zinc-500">None.</p>
      ) : (
        <ul className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800 text-sm">
          {rows.map((r) => (
            <PickRow key={`${r.buyId}-${r.source}`} row={r} />
          ))}
        </ul>
      )}
    </Card>
  );
}
