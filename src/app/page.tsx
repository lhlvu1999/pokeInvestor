export const dynamic = "force-dynamic";

import Link from "next/link";
import { Money } from "@/components/Money";
import { ButtonLink, Card, EmptyState } from "@/components/ui";
import { CashflowTagFilter } from "@/components/CashflowTagFilter";
import { CashflowExplorer } from "@/components/dashboard/CashflowExplorer";
import { currentMonthKey, parseRangeParams } from "@/lib/calc/cashflow_window";
import { CollapsibleRows } from "@/components/CollapsibleRows";
import { ConcentrationPanel } from "@/components/dashboard/ConcentrationPanel";
import { TagBadge } from "@/components/TagBadge";
import { AttentionPanel } from "@/components/dashboard/AttentionPanel";
import { CryptoCard } from "@/components/dashboard/CryptoCard";
import { NetWorthCard } from "@/components/dashboard/NetWorthCard";
import { CapitalCard } from "@/components/dashboard/CapitalCard";
import { ChangesButton } from "@/components/dashboard/ChangesPanel";
import { MoversPanel } from "@/components/dashboard/MoversPanel";
import { RangePanel } from "@/components/dashboard/RangePanel";
import { PortfolioHero } from "@/components/dashboard/PortfolioHero";
import { TopPositions } from "@/components/dashboard/TopPositions";
import { BulkPriceRefresh } from "@/app/items/BulkPriceRefresh";
import { buildAttentionItems } from "@/lib/calc/attention";
import { netWorth } from "@/lib/calc/net_worth";
import { convertMinor, formatCompactAmount } from "@/lib/currency";
import { getRate } from "@/lib/fx";
import { getCryptoOverview } from "@/lib/server/crypto";
import {
  getDashboardData,
  getCashflowLines,
  getPortfolioValueSeries,
  getValueBridges,
  rollupByTag,
  type TagRollup,
} from "@/lib/server/portfolio";
import { getCapitalFlow } from "@/lib/server/capital";
import { getAnnualizedReturn } from "@/lib/server/annualized";
import { getSellTargetHits } from "@/lib/server/sell_target_hits";
import { getPriceFloorHits } from "@/lib/server/price_floor_hits";
import { getDataIssues } from "@/lib/server/data_checks";
import { pendingHoldSummary } from "@/lib/server/price_holds";
import { getSaleGaps, type SaleGapData } from "@/lib/server/sale_gaps";
import {
  gapsBySource,
  headlineEstimate,
  realizableValue,
} from "@/lib/calc/realizable";
import { getLastBackupAt } from "@/lib/server/backup";
import { daysSinceBackup } from "@/lib/calc/backup";
import { AnnualizedCard } from "@/components/dashboard/AnnualizedCard";
import { listPriceRefreshTargets } from "@/lib/server/prices";
import {
  getPriceAnalytics,
  MOVER_WINDOW_DAYS,
} from "@/lib/server/price_analytics";
import { getPendingDeliveries } from "@/lib/server/pending";
import { safe } from "@/lib/server/safe";
import { getTagContext } from "@/lib/server/set_tags";
import { getSellCandidates } from "@/lib/server/sell_scorecard";
import { getCostMethod, getDisplayCurrency } from "@/lib/server/settings";
import { listWatchlist } from "@/lib/server/watchlist";
import { entryStanding } from "@/lib/calc/watch_ask";
import { auditLink } from "@/lib/calc/snkrdunk_audit";
import { staleHoldings } from "@/lib/calc/stale_prices";
import { isValuedAtSale } from "@/lib/calc/snkrdunk";
import { getQuietFeed } from "@/lib/server/youtube_stats";
import { timingSummary } from "@/lib/calc/buy_gaps";
import { heldPositions } from "@/lib/calc/range_now";
import { getSaleTiming } from "@/lib/server/buy_gaps";
import { getRangesNow } from "@/lib/server/range_now";

/** A sell candidate must clear this to be raised on the dashboard. Matches
 * the "red" threshold on the Insights scorecard, so the two never disagree
 * about what counts as a strong signal. */
const SELL_SIGNAL_MIN_SCORE = 0.6;
/** Tag rows shown before the rest collapse behind "Show more". */
const TAG_ROWS_VISIBLE = 6;

function formatRateLine(
  notes: { from: string; to: string; rate: number; stale: boolean }[],
): string | null {
  if (notes.length === 0) return null;
  const parts = notes.map(
    (n) =>
      `1 ${n.from} ≈ ${n.rate.toFixed(6)} ${n.to}${n.stale ? " (cached)" : ""}`,
  );
  return parts.join(" · ");
}

export default async function DashboardPage({
  searchParams,
}: {
  searchParams: Promise<{
    cashflowTags?: string;
    cf?: string;
    cffrom?: string;
    cfto?: string;
  }>;
}) {
  const sp = await searchParams;
  const activeCashflowTags = sp.cashflowTags
    ? sp.cashflowTags
        .split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
    : [];

  const cashflowRange = parseRangeParams(sp);

  const [displayCurrency, costMethod] = await Promise.all([
    getDisplayCurrency(),
    getCostMethod(),
  ]);
  // Loaded once and shared: the price analytics and sell scorecard below
  // both need every item's valuation, and recomputing it per panel would
  // repeat the FX lookups on the same request.
  const dash = await getDashboardData(displayCurrency);
  const { items, converted, summary, fxNotes } = dash;

  // Resolve tag filter → set of item ids matching ALL active tags.
  let cashflowItemIds: ReadonlySet<string> | undefined;
  if (activeCashflowTags.length > 0) {
    const matching = items
      .filter(({ item }) =>
        activeCashflowTags.every((t) => item.tags.includes(t)),
      )
      .map(({ item }) => item.id);
    cashflowItemIds = new Set(matching);
  }

  const [
    cashflowData,
    portfolioSeries,
    priceData,
    pending,
    refreshTargets,
    sellCandidates,
    watchlistRows,
    capital,
    annualized,
    sellTargetHits,
    floorHitList,
    dataIssues,
    heldPrices,
    saleGaps,
    lastBackupAt,
    tagContext,
    rangeInfo,
    crypto,
  ] = await Promise.all([
    getCashflowLines(displayCurrency, { itemIdsFilter: cashflowItemIds }),
    getPortfolioValueSeries(displayCurrency, { fine: true }),
    getPriceAnalytics(displayCurrency, dash),
    getPendingDeliveries(displayCurrency),
    listPriceRefreshTargets(true),
    // Optional panels: a failure here degrades to "nothing to show"
    // instead of a 500 on the front page.
    safe(
      "sell signals",
      () =>
        getSellCandidates({
          items,
          converted,
          windowDays: 60,
          limit: 10,
        }),
      [],
    ),
    safe("watchlist", () => listWatchlist(), []),
    safe("capital flow", () => getCapitalFlow(displayCurrency), null),
    safe(
      "annualized return",
      () => getAnnualizedReturn(dash, displayCurrency, new Date()),
      null,
    ),
    safe("sell targets", () => getSellTargetHits(), []),
    safe("price floors", () => getPriceFloorHits(), []),
    safe("data checks", () => getDataIssues(), []),
    safe("held prices", () => pendingHoldSummary(), {
      count: 0,
      names: [] as string[],
    }),
    safe("sale gaps", () => getSaleGaps(), {
      samples: [],
      salesTotal: 0,
      needsRates: { sales: 0, days: [] },
    } as SaleGapData),
    safe("last backup", () => getLastBackupAt(), null),
    safe("tag context", () => getTagContext(), {
      setTags: [],
      readyToMerge: [],
    }),
    // Where each held product's price stands in its last 90 days, beside how you have sold.
    safe(
      "price ranges",
      async () => {
        const ranges = await getRangesNow(
          items.flatMap(({ item }) =>
            item.catalogProductId != null ? [item.catalogProductId] : [],
          ),
        );
        const held = heldPositions(
          items.map(({ item }, i) => ({
            itemId: item.id,
            name: item.name,
            imageUrl: item.imageUrl,
            productId: item.catalogProductId,
            quantity: converted[i].quantity,
            hasPrice: converted[i].hasPrice,
            marketValue: converted[i].marketValue,
            unrealized: converted[i].unrealized,
          })),
          ranges,
          new Date(),
        );
        const sold = timingSummary((await getSaleTiming()).timing);
        return { held, soldTopShare: sold?.highThird ?? null };
      },
      null,
    ),
    // Crypto in your own currency, for the net worth. Without it (none held, tables not set up
    // yet, no exchange rate) Home shows the cards alone, as it always did.
    safe(
      "crypto worth",
      async () => {
        const o = await getCryptoOverview();
        if (o.holdings.length === 0) return null;
        const r = await getRate("USD", displayCurrency);
        const conv = (cents: number) => convertMinor(cents, "USD", displayCurrency, r.rate);
        return {
          value: conv(o.totals.valueCents),
          cost: conv(o.totals.costCents),
          unpriced: o.totals.unpriced,
          rate: displayCurrency === "USD" ? null : r.rate,
          rateIsOld: r.stale,
        };
      },
      null,
    ),
  ]);

  const valueBridges = await safe(
    "value bridge",
    () => getValueBridges(displayCurrency, portfolioSeries),
    [],
  );

  const now = new Date();
  const lastPricedAt = priceData.positions.reduce<Date | null>(
    (latest, p) =>
      p.lastPricedAt && (!latest || p.lastPricedAt > latest)
        ? p.lastPricedAt
        : latest,
    null,
  );

  const strongSell = sellCandidates.filter(
    (c) => c.score >= SELL_SIGNAL_MIN_SCORE,
  );
  const bullishWatch = watchlistRows.filter(
    (r) => r.bullish > 0 && r.bullish > r.bearish,
  );
  // Cards and sealed products you only watch (tracked on SNKRDUNK, or followed in the
  // catalogue) whose price is at your target today.
  const watchAtTarget = watchlistRows.filter(
    (r) =>
      entryStanding(
        {
          ...r.entry,
          catalogMarketCents: r.catalog?.marketCents ?? null,
          catalogDay: r.catalog?.day ?? null,
        },
        now,
      )?.state === "reached",
  );

  // Held slabs whose SNKRDUNK card has a different number than the slab's name says.
  const wrongLinks = items.filter(
    ({ item, valuation }) =>
      valuation.quantity > 0 &&
      item.snkrdunkId != null &&
      auditLink({
        name: item.name,
        cardNumber: item.cardNumber,
        title: item.snkrdunkTitle,
      }).status === "mismatch",
  );

  // The creator-video feed: its signals fade out quietly when nothing new is read.
  const quietFeed = await safe("creator feed", () => getQuietFeed(now), null);

  // Held items whose own price is old even though the refresh is running.
  const oldHoldings = staleHoldings(
    items.map(({ item, valuation, latestPrice }, i) => ({
      itemId: item.id,
      name: item.name,
      held: valuation.quantity,
      priceAt: latestPrice?.fetchedAt ?? null,
      value: converted[i].marketValue,
      valuedAtSale: isValuedAtSale(item),
    })),
    now,
  );

  const attention = buildAttentionItems({
    now,
    formatMoney: (m) => formatCompactAmount(m, displayCurrency),
    pending,
    unpriced: {
      count: summary.unpricedItemsHeld,
      costDisplay: summary.investedUnpriced,
    },
    latestPriceAt: lastPricedAt,
    oldPrices: {
      count: oldHoldings.length,
      names: oldHoldings.map((h) => h.name),
      worth: oldHoldings.reduce((sum, h) => sum + h.value, 0),
      oldestDays: oldHoldings[0]?.ageDays ?? 0,
    },
    priceHolds: heldPrices,
    creatorFeed: quietFeed,
    snkrdunkLinks: {
      count: wrongLinks.length,
      names: wrongLinks.map(({ item }) => item.name),
    },
    sell: {
      count: strongSell.length,
      names: strongSell.map((c) => c.name),
    },
    sellTargets: {
      count: sellTargetHits.length,
      names: sellTargetHits.map((h) => h.name),
    },
    floorHits: {
      count: floorHitList.length,
      names: floorHitList.map((h) => h.name),
    },
    watchlist: {
      count: bullishWatch.length,
      names: bullishWatch.map((r) => r.entry.name),
    },
    watchTargets: {
      count: watchAtTarget.length,
      names: watchAtTarget.map((r) => r.entry.name),
    },
    backup: {
      daysSince: daysSinceBackup(lastBackupAt, now),
      hasData: items.length > 0,
    },
    dataChecks: {
      count: dataIssues.length,
      freeSales: dataIssues.filter((f) => f.kind === "free_sale").length,
    },
  });

  // What the stock would probably bring in, going by how your earlier sales compared
  // with the prices. Shown only when at least some of it can be adjusted.
  const realizableAll = realizableValue(
    items.map((it, i) => ({
      marketValue: converted[i].marketValue,
      source: it.latestPrice?.source ?? null,
    })),
    gapsBySource(saleGaps.samples),
  );
  const realizable = headlineEstimate(realizableAll);
  // Not enough of the stock can be adjusted yet, and the missing piece is the exchange
  // rates for the days of some sales: say so, once, instead of showing a figure that
  // would mislead.
  const realizableNeedsRates =
    realizable == null &&
    realizableAll.market > 0 &&
    saleGaps.needsRates.sales > 0;

  const fxLine = formatRateLine(fxNotes);
  const worth =
    crypto && crypto.value > 0 && summary.currentValue > 0
      ? netWorth({
          cards: { value: summary.currentValue, cost: summary.investedPriced },
          crypto: { value: crypto.value, cost: crypto.cost },
        })
      : null;
  const tagRollup = rollupByTag(items, converted);
  const showCapital = capital != null && capital.flow.spent > 0;
  const showAnnualized =
    annualized != null && annualized.report.status !== "none";
  const showReturns = showCapital || showAnnualized || tagRollup.length > 0;

  // All tags that appear on any item — surface as chips above the chart.
  const allTags = Array.from(
    new Set(items.flatMap(({ item }) => item.tags)),
  ).sort();

  function chipHrefForTag(tag: string): string {
    const next = activeCashflowTags.includes(tag)
      ? activeCashflowTags.filter((t) => t !== tag)
      : [...activeCashflowTags, tag];
    return next.length === 0
      ? "/"
      : `/?cashflowTags=${next.map(encodeURIComponent).join(",")}`;
  }

  const hero = (
    <PortfolioHero
      title={worth ? "Cards" : undefined}
      summary={summary}
      currency={displayCurrency}
      series={portfolioSeries}
      bridges={valueBridges}
      lastPricedAt={lastPricedAt}
      now={now}
      realizable={realizable}
      realizableNeedsRates={realizableNeedsRates}
    />
  );

  return (
    <div className="flex flex-col gap-5">
      <div className="flex items-center justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Home</h1>
          <p className="text-xs text-zinc-500 mt-0.5">
            All amounts in {displayCurrency} · cost basis{" "}
            {costMethod === "fifo" ? "FIFO" : "average"} ·{" "}
            <Link href="/settings" className="hover:underline">
              change
            </Link>
          </p>
        </div>
        {/* Phones: two to a row, with the main action across both. */}
        <div className="grid w-full grid-cols-2 gap-2 sm:flex sm:w-auto sm:items-center">
          <ChangesButton />
          <BulkPriceRefresh
            targets={refreshTargets.eligible}
            onCooldown={refreshTargets.onCooldown}
            tcg={refreshTargets.tcg}
            snkrdunk={refreshTargets.snkrdunk}
          />
          <ButtonLink href="/transactions/new" className="col-span-2">Add transaction</ButtonLink>
        </div>
      </div>

      {items.length === 0 ? (
        <>
          <EmptyState
            title="No items yet"
            description="Add your first item, then log buy and sell transactions to start tracking profit."
            action={
              <ButtonLink href="/items/new">Add your first item</ButtonLink>
            }
          />
          <CryptoCard />
        </>
      ) : (
        <>
          {/* 1 + 2 — How am I doing, and what needs me. Side by side so the
              first screen answers both without scrolling. */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
            <div className="lg:col-span-2">
              {worth ? (
                <NetWorthCard
                  worth={worth}
                  currency={displayCurrency}
                  usdRate={crypto?.rate ?? null}
                  rateIsOld={crypto?.rateIsOld ?? false}
                  notes={[
                    ...(summary.unpricedItemsHeld > 0
                      ? [`${summary.unpricedItemsHeld} item${summary.unpricedItemsHeld === 1 ? "" : "s"} without a price left out.`]
                      : []),
                    ...(crypto && crypto.unpriced > 0
                      ? [`${crypto.unpriced} coin${crypto.unpriced === 1 ? "" : "s"} without a price left out.`]
                      : []),
                  ]}
                />
              ) : (
                hero
              )}
            </div>
            <AttentionPanel items={attention} />
          </div>

          {/* The two halves of the net worth, each with its own chart. Crypto draws nothing
              when you hold none. */}
          <div className={worth ? "grid grid-cols-1 2xl:grid-cols-2 gap-4 items-start" : "contents"}>
            {worth && hero}
            <CryptoCard />
          </div>

          {/* 3 — What do I hold, and what's moving. */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-start">
            <div className="lg:col-span-2 min-w-0 flex flex-col gap-4">
              <TopPositions
                items={items}
                converted={converted}
                currency={displayCurrency}
              />
              {rangeInfo && (
                <RangePanel
                  held={rangeInfo.held}
                  soldTopShare={rangeInfo.soldTopShare}
                  currency={displayCurrency}
                />
              )}
            </div>
            <MoversPanel
              gainers={priceData.topGainers}
              losers={priceData.topLosers}
              windowDays={MOVER_WINDOW_DAYS}
            />
          </div>

          {/* 4 — How did I get here. Reference material, so it sits below the
              answers. Cashflow takes two thirds (wide enough for its biggest
              purchases and sales to sit side by side); the return and the
              money behind it stack in the third beside it. */}
          <div
            className={`grid grid-cols-1 gap-4 items-start ${
              showReturns ? "lg:grid-cols-3" : ""
            }`}
          >
            <div
              className={`min-w-0 flex flex-col gap-4 ${showReturns ? "lg:col-span-2" : ""}`}
            >
              <CashflowExplorer
                lines={cashflowData.lines}
                bounds={cashflowData.bounds}
                currency={displayCurrency}
                initialRange={cashflowRange}
                nowMonth={currentMonthKey(now)}
                filterLabel={
                  activeCashflowTags.length > 0
                    ? activeCashflowTags.join(" + ")
                    : null
                }
                filterSlot={
                  <CashflowTagFilter
                    chips={allTags.map((tag) => ({
                      tag,
                      href: chipHrefForTag(tag),
                      active: activeCashflowTags.includes(tag),
                    }))}
                    activeCount={activeCashflowTags.length}
                    clearHref="/"
                  />
                }
              />
              {tagRollup.length > 0 && (
                <Card className="overflow-hidden">
                  <div className="p-4 border-b border-zinc-200/80 dark:border-zinc-800 flex items-baseline justify-between gap-2 flex-wrap">
                    <h2 className="font-medium text-sm">
                      By tag{" "}
                      <span className="text-xs text-zinc-500 font-normal">
                        sorted by total spent
                      </span>
                    </h2>
                    <span
                      className="text-[11px] text-zinc-500"
                      title="Items can have several tags, so totals across tags can exceed the portfolio total."
                    >
                      items can have several tags
                    </span>
                  </div>
                  <div className="overflow-x-auto">
                    <table className="w-full text-sm">
                      <thead className="text-xs uppercase tracking-wide text-zinc-500 border-b border-zinc-200/80 dark:border-zinc-800">
                        <tr>
                          <th className="px-2 xl:px-3 py-2 text-left font-medium">
                            Tag
                          </th>
                          <th
                            className="px-2 xl:px-3 py-2 text-right font-medium"
                            title="In stock / total items with this tag"
                          >
                            Stock
                          </th>
                          <th className="px-2 xl:px-3 py-2 text-right font-medium">
                            Spent
                          </th>
                          <th className="hidden xl:table-cell px-2 xl:px-3 py-2 text-right font-medium">
                            Received
                          </th>
                          <th className="px-2 xl:px-3 py-2 text-right font-medium">
                            Realized
                          </th>
                          <th
                            className="px-2 xl:px-3 py-2 text-right font-medium"
                            title="Realized profit ÷ total spent"
                          >
                            Margin
                          </th>
                          <th className="px-2 xl:px-3 py-2 text-right font-medium">
                            Stock cost
                          </th>
                        </tr>
                      </thead>
                      <CollapsibleRows
                        visible={tagRollup
                          .slice(0, TAG_ROWS_VISIBLE)
                          .map((r) => (
                            <TagRow
                              key={r.tag}
                              r={r}
                              currency={displayCurrency}
                            />
                          ))}
                        hidden={tagRollup.slice(TAG_ROWS_VISIBLE).map((r) => (
                          <TagRow
                            key={r.tag}
                            r={r}
                            currency={displayCurrency}
                          />
                        ))}
                        hiddenCount={Math.max(
                          0,
                          tagRollup.length - TAG_ROWS_VISIBLE,
                        )}
                        colSpan={7}
                        noun="tags"
                      />
                    </table>
                  </div>
                </Card>
              )}
            </div>
            {showReturns && (
              <div className="min-w-0 flex flex-col gap-4">
                {showAnnualized && (
                  <AnnualizedCard
                    report={annualized.report}
                    currency={displayCurrency}
                    atCostValue={annualized.atCostValue}
                    skipped={annualized.skipped}
                  />
                )}
                {showCapital && (
                  <CapitalCard
                    flow={capital.flow}
                    currency={displayCurrency}
                    totalProfit={summary.total}
                    skipped={capital.skipped}
                  />
                )}
                {tagRollup.length > 0 && (
                  <ConcentrationPanel
                    tags={tagRollup}
                    portfolioCost={summary.invested}
                    currency={displayCurrency}
                    setTags={tagContext.setTags}
                    oldNicknames={tagContext.readyToMerge}
                  />
                )}
              </div>
            )}
          </div>

          {fxLine && <div className="text-xs text-zinc-500">FX: {fxLine}</div>}
        </>
      )}
    </div>
  );
}

function TagRow({ r, currency }: { r: TagRollup; currency: string }) {
  const margin = r.totalSpent > 0 ? (r.realized / r.totalSpent) * 100 : null;
  const marginColor =
    margin == null
      ? "text-zinc-400"
      : margin > 0
        ? "text-emerald-600 dark:text-emerald-400"
        : margin < 0
          ? "text-rose-600 dark:text-rose-400"
          : "text-zinc-500";
  return (
    <tr className="hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
      <td className="px-2 xl:px-3 py-2.5">
        <TagBadge tag={r.tag} />
      </td>
      <td className="px-2 xl:px-3 py-2.5 text-right tabular-nums">
        {r.itemsHeld}
        <span className="text-zinc-400">/{r.itemCount}</span>
      </td>
      <td className="px-2 xl:px-3 py-2.5 text-right tabular-nums">
        <Money amount={r.totalSpent} currency={currency} />
      </td>
      <td className="hidden xl:table-cell px-2 xl:px-3 py-2.5 text-right tabular-nums">
        <Money amount={r.totalReceived} currency={currency} />
      </td>
      <td className="px-2 xl:px-3 py-2.5 text-right tabular-nums">
        <Money amount={r.realized} currency={currency} signed />
      </td>
      <td
        className={`px-2 xl:px-3 py-2.5 text-right tabular-nums font-medium ${marginColor}`}
      >
        {margin == null ? "—" : `${margin > 0 ? "+" : ""}${margin.toFixed(1)}%`}
      </td>
      <td className="px-2 xl:px-3 py-2.5 text-right tabular-nums">
        <Money amount={r.inventoryCost} currency={currency} />
      </td>
    </tr>
  );
}
