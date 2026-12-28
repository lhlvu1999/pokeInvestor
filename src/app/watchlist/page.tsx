export const dynamic = "force-dynamic";

import { asc } from "drizzle-orm";
import Link from "next/link";
import { db } from "@/db/client";
import { items as itemsTable } from "@/db/schema";
import { Card, EmptyState } from "@/components/ui";
import { Money } from "@/components/Money";
import { getDisplayCurrency } from "@/lib/server/settings";
import { listWatchlist, type CatalogWatch } from "@/lib/server/watchlist";
import { getStageInfos, type StageInfo } from "@/lib/server/watchlist_stage";
import { StageAlertToggle } from "./StageAlertToggle";
import { ageLabel } from "@/lib/calc/lifecycle";
import { gradeLabel } from "@/lib/calc/snkrdunk";
import {
  ASK_CURRENCY,
  standingText,
  watchStanding,
} from "@/lib/calc/watch_ask";
import { formatAmount } from "@/lib/currency";
import type { WatchlistItem } from "@/db/schema";
import { SEALED_TYPE_LABELS } from "@/lib/calc/sealed_type";
import { changeLabel } from "@/lib/calc/set_list";
import { AddWatchlistForm, type ExistingItem } from "./AddWatchlistForm";
import { WatchlistRowActions } from "./WatchlistRowActions";
import { WatchAskRefreshButton, WatchSnkrdunkEditor } from "./WatchSnkrdunk";
import { WatchCatalogEditor } from "./WatchCatalog";
import { getCatalogHistories } from "@/lib/server/watch_catalog";
import { buildSpark, type SparkPoint } from "@/lib/calc/sparkline";

function daysAgo(d: Date | null): string {
  if (!d) return "—";
  const ms = Date.now() - d.getTime();
  const days = Math.floor(ms / 86_400_000);
  if (days < 1) return "today";
  if (days === 1) return "1d ago";
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  return `${months}mo ago`;
}

/** "just now" / "5h ago" / "3d ago", for how old a read of the ask is. */
function readAgo(d: Date | null, now: number): string | null {
  if (!d) return null;
  const hours = Math.floor((now - d.getTime()) / 3_600_000);
  if (hours < 1) return "just now";
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

/** Where a tracked entry's ask stands against its target, and that in words. */
function askSummary(entry: WatchlistItem, now: Date) {
  const standing = watchStanding({
    targetCents: entry.targetBuyPriceCents,
    targetCurrency: entry.currency,
    askCents: entry.askCents,
    askCurrency: entry.askCurrency,
    askAt: entry.askAt,
    now,
  });
  return { standing, gap: standingText(standing) };
}

/** Where a followed product's TCGplayer market price stands against the target. */
function catalogSummary(
  entry: WatchlistItem,
  catalog: CatalogWatch,
  now: Date,
) {
  const standing = watchStanding({
    targetCents: entry.targetBuyPriceCents,
    targetCurrency: entry.currency,
    askCents: catalog.marketCents,
    askCurrency: catalog.marketCents != null ? ASK_CURRENCY : null,
    askAt: catalog.day,
    now,
  });
  return { standing, gap: standingText(standing) };
}

/** A sealed product followed in the catalogue: TCGplayer's market price, kept daily. */
function CatalogPriceCell({
  entry,
  catalog,
  now,
  history,
}: {
  entry: WatchlistItem;
  catalog: CatalogWatch;
  now: Date;
  /** The last 90 days of the market price, oldest first. */
  history: SparkPoint[];
}) {
  if (catalog.marketCents == null || catalog.day == null) {
    return (
      <span className="text-zinc-400">
        no TCGplayer price for this product yet
      </span>
    );
  }
  const { standing, gap } = catalogSummary(entry, catalog, now);
  const spark = buildSpark(history, {
    width: 132,
    height: 36,
    pad: 3,
    target: entry.targetBuyPriceCents,
  });
  const change =
    catalog.marketCents30dAgo != null && catalog.marketCents30dAgo > 0
      ? catalog.marketCents / catalog.marketCents30dAgo - 1
      : null;
  return (
    <div className="flex flex-col items-end gap-0.5">
      <span
        className={`text-sm tabular-nums ${
          standing.state === "reached"
            ? "text-emerald-600 dark:text-emerald-400 font-medium"
            : ""
        }`}
      >
        {formatAmount(catalog.marketCents, ASK_CURRENCY)}
      </span>
      {gap && (
        <span
          className={
            standing.state === "reached"
              ? "text-emerald-600 dark:text-emerald-400"
              : "text-zinc-500"
          }
        >
          {gap}
        </span>
      )}
      {standing.state === "stale" && (
        <span className="text-amber-700 dark:text-amber-400">
          price is {standing.ageDays}d old
        </span>
      )}
      <span className="text-zinc-500">
        TCGplayer market · {catalog.day.toISOString().slice(0, 10)}
      </span>
      {catalog.lowCents != null && catalog.lowCents > 0 && (
        <span className="text-zinc-500">
          lowest listing {formatAmount(catalog.lowCents, ASK_CURRENCY)}
        </span>
      )}
      {change != null && (
        <span className="text-zinc-500">{changeLabel(change)} in 30 days</span>
      )}
      {spark && (
        <div className="mt-1 flex flex-col items-end gap-0.5">
          <svg
            width="132"
            height="36"
            viewBox="0 0 132 36"
            role="img"
            aria-label={`Market price over the last ${history.length} readings, from ${formatAmount(spark.low.cents, ASK_CURRENCY)} to ${formatAmount(spark.high.cents, ASK_CURRENCY)}`}
            className="text-zinc-500 dark:text-zinc-400"
          >
            {spark.targetY != null && (
              <line
                x1="0"
                x2="132"
                y1={spark.targetY}
                y2={spark.targetY}
                stroke="currentColor"
                strokeDasharray="3 3"
                className="text-emerald-600 dark:text-emerald-400"
                strokeWidth="1"
              />
            )}
            <path
              d={spark.path}
              fill="none"
              stroke="currentColor"
              strokeWidth="1.5"
            />
            <circle
              cx={spark.last.x}
              cy={spark.last.y}
              r="2.2"
              fill="currentColor"
            />
          </svg>
          <span className="text-zinc-500">
            {spark.from.slice(5)} to {spark.to.slice(5)}:{" "}
            {formatAmount(spark.low.cents, ASK_CURRENCY)} to{" "}
            {formatAmount(spark.high.cents, ASK_CURRENCY)}
          </span>
          {entry.targetBuyPriceCents != null && spark.targetY == null && (
            <span className="text-zinc-500">target is off this range</span>
          )}
        </div>
      )}
    </div>
  );
}

/** A target in dollars for an input box: "120", "120.50"; "" when none is set in dollars. */
function targetInDollars(cents: number | null, currency: string): string {
  if (cents == null || currency !== ASK_CURRENCY) return "";
  return (cents / 100).toFixed(cents % 100 === 0 ? 0 : 2);
}

export default async function WatchlistPage() {
  const [rows, existingItems, displayCurrency] = await Promise.all([
    listWatchlist(),
    db
      .select({ id: itemsTable.id, name: itemsTable.name })
      .from(itemsTable)
      .orderBy(asc(itemsTable.name)),
    getDisplayCurrency(),
  ]);
  const existing: ExistingItem[] = existingItems;
  const stages = await getStageInfos(rows).catch(
    () => new Map<string, StageInfo>(),
  );
  const now = new Date();
  const histories = await getCatalogHistories(
    rows.flatMap((r) => (r.catalog ? [r.catalog.productId] : [])),
  ).catch(() => new Map<number, SparkPoint[]>());

  return (
    <div className="flex flex-col gap-6 max-w-5xl">
      <div>
        <h1 className="text-2xl font-semibold">Watchlist</h1>
        <p className="text-xs text-zinc-500 mt-1">
          Products you want to buy but haven&apos;t yet. Signal counts show
          creator sentiment from the last 30 days — matched by linked item if
          set, otherwise by fuzzy name. A graded card can also be tracked on
          SNKRDUNK: its lowest ask is read daily and compared with your target
          in US dollars.
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        <div className="lg:col-span-1">
          <AddWatchlistForm
            existingItems={existing}
            defaultCurrency={displayCurrency}
          />
        </div>

        <div className="lg:col-span-2">
          {rows.length === 0 ? (
            <EmptyState
              title="Watchlist is empty"
              description="Add a product to track creator sentiment and set a target buy price."
            />
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="text-xs uppercase tracking-wide text-zinc-500 border-b border-zinc-200 dark:border-zinc-800">
                    <tr>
                      <th className="px-4 py-2 text-left font-medium">
                        Product
                      </th>
                      <th className="px-4 py-2 text-right font-medium">
                        Target
                      </th>
                      <th
                        className="px-4 py-2 text-right font-medium"
                        title="The lowest ask on SNKRDUNK for cards you track there, or TCGplayer's market price for sealed products you follow in the catalogue"
                      >
                        Price now
                      </th>
                      <th
                        className="px-4 py-2 text-right font-medium"
                        title="Bullish / neutral / bearish mentions in last 30d"
                      >
                        Signals (30d)
                      </th>
                      <th className="px-4 py-2 text-right font-medium">
                        Last mention
                      </th>
                      <th className="px-4 py-2 text-right font-medium">
                        Added
                      </th>
                      <th className="px-4 py-2"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                    {rows.map(
                      ({
                        entry,
                        linkedItemName,
                        bullish,
                        bearish,
                        neutral,
                        lastMentionedAt,
                        catalog,
                      }) => (
                        <tr
                          key={entry.id}
                          className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40"
                        >
                          <td className="px-4 py-2.5 min-w-[15rem]">
                            <div className="font-medium">{entry.name}</div>
                            {linkedItemName &&
                              linkedItemName !== entry.name && (
                                <div className="text-[11px] text-zinc-500">
                                  linked:{" "}
                                  <Link
                                    href={`/items/${entry.itemId}`}
                                    className="hover:underline"
                                  >
                                    {linkedItemName}
                                  </Link>
                                </div>
                              )}
                            {entry.note && (
                              <div className="text-[11px] text-zinc-500 italic mt-0.5 max-w-md">
                                &ldquo;{entry.note}&rdquo;
                              </div>
                            )}
                            {(() => {
                              const st = stages.get(entry.id);
                              const canFire =
                                st?.kind != null && st.low != null;
                              return (
                                <div className="mt-1 flex flex-col gap-1">
                                  {st && st.ageDays != null && (
                                    <div className="text-[11px] text-zinc-500 max-w-md leading-relaxed">
                                      {`${ageLabel(st.ageDays)}${
                                        st.own
                                          ? `, ${changeLabel(st.own.change)} since ${st.own.baseAge === 0 ? "release" : `day ${st.own.baseAge}`}`
                                          : ""
                                      }. `}
                                      {st.kind && st.low
                                        ? `${SEALED_TYPE_LABELS[st.kind]} have usually been lowest around day ${st.low.age} (${changeLabel(st.low.median)}; the middle half of sets between ${changeLabel(st.low.p25)} and ${changeLabel(st.low.p75)}, ${st.low.sets} sets).${st.atLow ? " This one is at that point now." : ""}`
                                        : st.kind
                                          ? `${SEALED_TYPE_LABELS[st.kind]} have no consistent low point to point at.`
                                          : "No comparison for this kind of product."}
                                    </div>
                                  )}
                                  {(entry.itemId || entry.catalogProductId) && (
                                    <StageAlertToggle
                                      entryId={entry.id}
                                      on={entry.stageAlert}
                                      disabled={!canFire}
                                    />
                                  )}
                                  {entry.stageAlert && !canFire && (
                                    <div className="text-[11px] text-amber-700 dark:text-amber-400">
                                      This alert can&apos;t fire: it needs a
                                      catalogue product (followed here, or on a
                                      linked item) of a kind with a usual low.
                                    </div>
                                  )}
                                  {entry.stageAlertedAt && (
                                    <div className="text-[11px] text-zinc-500">
                                      {`Alert sent ${daysAgo(entry.stageAlertedAt)}.`}
                                    </div>
                                  )}
                                </div>
                              );
                            })()}
                            {entry.snkrdunkId == null && (
                              <WatchCatalogEditor
                                entryId={entry.id}
                                entryName={entry.name}
                                followed={
                                  catalog
                                    ? {
                                        productId: catalog.productId,
                                        name: catalog.name,
                                        setName: catalog.setName,
                                      }
                                    : null
                                }
                                targetUsd={targetInDollars(
                                  entry.targetBuyPriceCents,
                                  entry.currency,
                                )}
                                marketCents={catalog?.marketCents ?? null}
                                history={
                                  catalog
                                    ? (histories.get(catalog.productId) ?? [])
                                    : []
                                }
                              />
                            )}
                            {entry.catalogProductId == null && (
                              <WatchSnkrdunkEditor
                                entryId={entry.id}
                                entryName={entry.name}
                                tracked={
                                  entry.snkrdunkId
                                    ? {
                                        cardId: entry.snkrdunkId,
                                        grade: entry.snkrdunkGrade,
                                        title: entry.snkrdunkTitle,
                                      }
                                    : null
                                }
                                targetUsd={targetInDollars(
                                  entry.targetBuyPriceCents,
                                  entry.currency,
                                )}
                              />
                            )}
                            {catalog?.marketCents != null && (
                              <div className="sm:hidden mt-1 text-[11px] font-medium">
                                TCGplayer{" "}
                                {formatAmount(
                                  catalog.marketCents,
                                  ASK_CURRENCY,
                                )}
                                {catalogSummary(entry, catalog, now).gap
                                  ? ` · ${catalogSummary(entry, catalog, now).gap}`
                                  : ""}
                              </div>
                            )}
                            {entry.snkrdunkId && entry.askCents != null && (
                              // The ask has its own column; on a phone that column is off
                              // to the side, so say the one thing that matters here too.
                              <div className="sm:hidden mt-1 text-[11px] font-medium">
                                Ask{" "}
                                {formatAmount(
                                  entry.askCents,
                                  entry.askCurrency ?? ASK_CURRENCY,
                                )}
                                {askSummary(entry, now).gap
                                  ? ` · ${askSummary(entry, now).gap}`
                                  : ""}
                              </div>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums">
                            {entry.targetBuyPriceCents == null ? (
                              <span className="text-zinc-400">—</span>
                            ) : (
                              <Money
                                amount={entry.targetBuyPriceCents}
                                currency={entry.currency}
                              />
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right text-xs min-w-[9rem]">
                            {(() => {
                              if (catalog) {
                                return (
                                  <CatalogPriceCell
                                    entry={entry}
                                    catalog={catalog}
                                    now={now}
                                    history={
                                      histories.get(catalog.productId) ?? []
                                    }
                                  />
                                );
                              }
                              if (!entry.snkrdunkId) {
                                return <span className="text-zinc-400">—</span>;
                              }
                              const { standing, gap } = askSummary(entry, now);
                              return (
                                <div className="flex flex-col items-end gap-0.5">
                                  {entry.askCents == null ? (
                                    <span className="text-zinc-400">
                                      no ask yet
                                    </span>
                                  ) : (
                                    <span
                                      className={`text-sm tabular-nums ${
                                        standing.state === "reached"
                                          ? "text-emerald-600 dark:text-emerald-400 font-medium"
                                          : ""
                                      }`}
                                    >
                                      {formatAmount(
                                        entry.askCents,
                                        entry.askCurrency ?? ASK_CURRENCY,
                                      )}
                                    </span>
                                  )}
                                  {gap && (
                                    <span
                                      className={
                                        standing.state === "reached"
                                          ? "text-emerald-600 dark:text-emerald-400"
                                          : "text-zinc-500"
                                      }
                                    >
                                      {gap}
                                    </span>
                                  )}
                                  {standing.state === "stale" && (
                                    <span className="text-amber-700 dark:text-amber-400">
                                      ask is {standing.ageDays}d old
                                    </span>
                                  )}
                                  <span className="text-zinc-500">
                                    {entry.snkrdunkGrade
                                      ? gradeLabel(entry.snkrdunkGrade)
                                      : ""}
                                    {entry.askAt
                                      ? ` · ${readAgo(entry.askAt, now.getTime())}`
                                      : ""}
                                  </span>
                                  {entry.askLowCents != null &&
                                    entry.askLowCents !== entry.askCents && (
                                      <span className="text-zinc-500">
                                        lowest{" "}
                                        {formatAmount(
                                          entry.askLowCents,
                                          entry.askCurrency ?? ASK_CURRENCY,
                                        )}
                                        {entry.askLowAt
                                          ? ` (${entry.askLowAt.toISOString().slice(0, 10)})`
                                          : ""}
                                      </span>
                                    )}
                                  {entry.askMessage && (
                                    <span className="text-amber-700 dark:text-amber-400 max-w-[14rem] text-right leading-snug">
                                      {entry.askMessage}
                                    </span>
                                  )}
                                  <WatchAskRefreshButton
                                    entryId={entry.id}
                                    entryName={entry.name}
                                  />
                                </div>
                              );
                            })()}
                          </td>
                          <td className="px-4 py-2.5 text-right tabular-nums text-xs">
                            {bullish + neutral + bearish === 0 ? (
                              <span className="text-zinc-400">—</span>
                            ) : (
                              <>
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  {bullish}
                                </span>
                                <span className="text-zinc-400"> / </span>
                                <span className="text-zinc-500">{neutral}</span>
                                <span className="text-zinc-400"> / </span>
                                <span className="text-rose-600 dark:text-rose-400">
                                  {bearish}
                                </span>
                              </>
                            )}
                          </td>
                          <td className="px-4 py-2.5 text-right text-xs text-zinc-500">
                            {daysAgo(lastMentionedAt)}
                          </td>
                          <td className="px-4 py-2.5 text-right text-xs text-zinc-500">
                            {daysAgo(entry.addedAt)}
                          </td>
                          <td className="px-4 py-2.5 text-right">
                            <WatchlistRowActions
                              entryId={entry.id}
                              entryName={entry.name}
                              linkedItemId={entry.itemId}
                            />
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
