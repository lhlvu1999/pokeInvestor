export const dynamic = "force-dynamic";

import Link from "next/link";
import { Card } from "@/components/ui";
import { formatAmount } from "@/lib/currency";
import {
  MAX_AGE_DAYS,
  STATUS_TEXT,
  gapRows,
  gapSentence,
  gapText,
  summarize,
  type GapRow,
} from "@/lib/calc/jp_us_gap";
import { listGapInputs } from "@/lib/server/price_compare";
import { RowLookup, UsLookup, type LookupTarget } from "./UsLookup";

function readAgo(d: Date, now: Date): string {
  const hours = Math.floor((now.getTime() - d.getTime()) / 3_600_000);
  if (hours < 1) return "just now";
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

const CONFIDENCE_STYLE: Record<string, string> = {
  high: "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
  medium:
    "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  low: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
};

/**
 * Where a slab's SNKRDUNK (Japan) asking price and its US asking price (eBay) differ.
 * Both are lowest-ask style prices before shipping, duty and fees, so it shows where
 * to look, not what a trade would earn, and it is not a recommendation.
 */
export default async function JpUsGapPage() {
  const now = new Date();
  const inputs = await listGapInputs();
  const rows = gapRows(inputs, now);
  const sum = summarize(rows);
  const targets: LookupTarget[] = rows.map((r) => ({
    id: r.itemId,
    kind: r.kind,
    mine: r.held > 0 || r.kind === "watch",
    needed: r.status === "no_us" || r.status === "stale",
  }));

  return (
    <div className="flex flex-col gap-5 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Japan and US prices</h1>
        <p className="text-xs text-zinc-500 mt-1 max-w-prose leading-relaxed">
          Each slab you linked to SNKRDUNK is priced from SNKRDUNK&apos;s lowest
          ask, so the app has no US price for it, and a card you only watch has
          none either. This page looks one up from
          eBay&apos;s asking prices, only for comparison, and sets the two side
          by side. The gap is the US ask over the Japan ask:{" "}
          <strong>+30%</strong> means the US ask is 30% above Japan&apos;s. Both
          are asking prices before shipping, import duty, platform fees and the
          exchange-rate spread, so a gap is where to look, not what a trade
          would earn. It is not a recommendation.
        </p>
      </div>

      {rows.length === 0 ? (
        <Card className="p-6 text-sm text-zinc-500">
          No slabs are linked to SNKRDUNK yet, and no card on your watchlist is
          tracked there. Link slabs on{" "}
          <Link href="/items/snkrdunk" className="underline hover:no-underline">
            the SNKRDUNK link screen
          </Link>
          , or track a card from the{" "}
          <Link href="/watchlist" className="underline hover:no-underline">
            watchlist
          </Link>
          .
        </Card>
      ) : (
        <>
          <Card className="p-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
              <Figure label="Compared" note={`of ${rows.length} slabs and watched cards`}>
                {sum.compared}
              </Figure>
              <Figure label="Middle gap" note="US ask over Japan ask">
                {sum.median == null ? "—" : gapText(sum.median)}
              </Figure>
              <Figure label="Cheaper in Japan" note="US ask more than 5% above">
                {sum.jpCheaper}
              </Figure>
              <Figure
                label="Cheaper in the US"
                note="US ask more than 5% below"
              >
                {sum.usCheaper}
              </Figure>
            </div>
            {(sum.weak > 0 || sum.needLookup > 0) && (
              <p className="mt-3 text-xs text-zinc-500">
                {sum.needLookup > 0 &&
                  `${sum.needLookup} still need a US price (or a newer one). `}
                {sum.weak > 0 &&
                  `${sum.weak} have a weak eBay match and are not counted above: check what was searched for.`}
              </p>
            )}
          </Card>

          <UsLookup targets={targets} />

          <Card className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-xs uppercase tracking-wide text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
                  <tr>
                    <th className="px-4 py-2 text-left font-medium">Slab</th>
                    <th className="px-4 py-2 text-right font-medium">
                      Japan (SNKRDUNK)
                    </th>
                    <th className="px-4 py-2 text-right font-medium">
                      US (eBay)
                    </th>
                    <th className="px-4 py-2 text-right font-medium">Gap</th>
                    <th className="px-4 py-2 text-left font-medium">
                      US match
                    </th>
                    <th className="px-4 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                  {rows.map((r) => (
                    <GapTableRow key={r.itemId} r={r} now={now} />
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
          <p className="text-[11px] text-zinc-500 max-w-prose leading-relaxed">
            Prices are shown in each slab&apos;s own currency, converted when
            they were read. A price older than {MAX_AGE_DAYS} days on either
            side is not compared. The US price is a low percentile of the
            matching eBay listings, shipping included.
          </p>
        </>
      )}
    </div>
  );
}

function Figure({
  label,
  note,
  children,
}: {
  label: string;
  note: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <div className="text-[11px] uppercase tracking-wider text-zinc-500">
        {label}
      </div>
      <div className="text-2xl font-semibold tabular-nums">{children}</div>
      <div className="text-[11px] text-zinc-500">{note}</div>
    </div>
  );
}

function GapTableRow({ r, now }: { r: GapRow; now: Date }) {
  const counted = r.status === "compared";
  return (
    <tr className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40">
      <td className="px-4 py-2.5 min-w-[14rem]">
        <Link
          href={r.kind === "watch" ? "/watchlist" : `/items/${r.itemId}`}
          className="font-medium hover:underline"
        >
          {r.name}
        </Link>
        <div className="text-[11px] text-zinc-500">
          {r.kind === "watch"
            ? "watching: not owned"
            : r.held > 0
              ? `${r.held} held`
              : "not held"}
        </div>
      </td>
      <td className="px-4 py-2.5 text-right tabular-nums">
        {r.jp ? (
          <>
            {formatAmount(r.jp.cents, r.jp.currency)}
            <div className="text-[11px] text-zinc-500">
              {readAgo(r.jp.at, now)}
            </div>
          </>
        ) : (
          <span className="text-zinc-400">—</span>
        )}
      </td>
      <td className="px-4 py-2.5 text-right tabular-nums">
        {r.us ? (
          <>
            {formatAmount(r.us.cents, r.us.currency)}
            <div className="text-[11px] text-zinc-500">
              {readAgo(r.us.at, now)}
            </div>
          </>
        ) : (
          <span className="text-zinc-400">—</span>
        )}
      </td>
      <td className="px-4 py-2.5 text-right tabular-nums">
        {r.gap != null ? (
          <div className={counted ? "" : "text-zinc-400"}>
            <div className="font-medium">{gapText(r.gap)}</div>
            <div className="text-[11px] text-zinc-500">
              {gapSentence(r.gap)}
            </div>
          </div>
        ) : (
          <span className="text-[11px] text-zinc-500">
            {STATUS_TEXT[r.status]}
          </span>
        )}
        {r.gap != null && !counted && (
          <div className="text-[11px] text-amber-700 dark:text-amber-400">
            {STATUS_TEXT[r.status]}
          </div>
        )}
      </td>
      <td className="px-4 py-2.5 text-xs">
        {r.us ? (
          <div title={`Searched eBay for: ${r.us.query}`}>
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${CONFIDENCE_STYLE[r.us.confidence]}`}
            >
              {r.us.confidence}
            </span>
            <div className="text-[11px] text-zinc-500 mt-0.5">
              {r.us.sampleSize} of {r.us.totalMatching} listings
            </div>
          </div>
        ) : (
          <span className="text-zinc-400">—</span>
        )}
      </td>
      <td className="px-4 py-2.5 text-right whitespace-nowrap">
        <RowLookup id={r.itemId} kind={r.kind} name={r.name} />
      </td>
    </tr>
  );
}
