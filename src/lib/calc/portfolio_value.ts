/**
 * Portfolio-value snapshots for the dashboard "how am I doing over time?"
 * chart. Given a set of snapshot dates + all transactions + market prices,
 * produces one point per date with `costBasis` and (when data allows)
 * `marketValue` in each contributing currency.
 *
 * Currency-per-item is preserved through the calc; conversion to a single
 * display currency happens in the server layer (mirrors the pattern used
 * by `getCashflowLines`).
 */

import type { MarketPrice, Transaction } from "@/db/schema";
import {
  computeHoldings,
  DEFAULT_COST_METHOD,
  valueHoldings,
  type CostMethod,
} from "./holdings";

export type NativeSnapshotBucket = {
  /** ISO 4217 currency code shared by every item contributing to this bucket. */
  currency: string;
  costBasis: number;
  /** Null when *no* held item in this currency has a market price on/before
   * the snapshot date. Zero is a real value (all items are worthless). */
  marketValue: number | null;
  /** Count of items with a market price applied (for the UI to say
   * "market value based on N/M items"). */
  itemsWithPrice: number;
};

export type PortfolioSnapshot = {
  /** End-of-day timestamp for this bucket (UTC midnight of the next day). */
  date: Date;
  /** One entry per currency that has any holdings on this date. */
  buckets: NativeSnapshotBucket[];
  /** Total held items across all currencies (informational). */
  itemsHeld: number;
};

type TxLike = Pick<
  Transaction,
  | "type"
  | "quantity"
  | "finalValueCents"
  | "occurredAt"
  | "currency"
  | "lotId"
  | "status"
  | "shippingCents"
>;

type PriceLike = Pick<MarketPrice, "priceCents" | "currency" | "fetchedAt">;

/**
 * Compute portfolio-value snapshots for the given dates.
 *
 * `txsByItem` and `pricesByItem` are keyed by `itemId`. Items with no
 * transactions are ignored — they never contribute cost basis. Items with
 * no market_prices row on/before a snapshot date contribute 0 to that
 * date's `marketValue` and do not count in `itemsWithPrice`.
 *
 * Cost complexity: O(snapshotDates × itemsHeld) — each snapshot re-runs
 * `computeHoldings` per item on the filtered tx slice. At the user's
 * scale (~500 txs, ~26 snapshots) this is comfortably under a second.
 */
export function computePortfolioSnapshots(
  snapshotDates: ReadonlyArray<Date>,
  txsByItem: ReadonlyMap<string, TxLike[]>,
  pricesByItem: ReadonlyMap<string, PriceLike[]>,
  itemCurrencyById: ReadonlyMap<string, string>,
  method: CostMethod = DEFAULT_COST_METHOD,
): PortfolioSnapshot[] {
  // Pre-sort every price list once so `latestPriceOnOrBefore` can bisect.
  const sortedPrices = new Map<string, PriceLike[]>();
  for (const [itemId, prices] of pricesByItem) {
    sortedPrices.set(
      itemId,
      [...prices].sort((a, b) => a.fetchedAt.getTime() - b.fetchedAt.getTime()),
    );
  }

  return snapshotDates.map((snapshotDate) => {
    // Aggregate per currency.
    type Agg = {
      costBasis: number;
      marketValue: number;
      itemsWithPrice: number;
      hasAnyPrice: boolean;
    };
    const perCurrency = new Map<string, Agg>();
    let itemsHeld = 0;

    for (const [itemId, txs] of txsByItem) {
      const currency = itemCurrencyById.get(itemId);
      if (!currency) continue;

      // Filter to transactions on or before the snapshot date; skip items
      // that had no activity yet at that time.
      const filtered = txs.filter(
        (t) => t.occurredAt.getTime() <= snapshotDate.getTime(),
      );
      if (filtered.length === 0) continue;

      const snap = computeHoldings(filtered, method);
      if (snap.quantity === 0) continue;
      itemsHeld += 1;

      const valuation = valueHoldings(snap, null);
      const price = latestPriceOnOrBefore(
        sortedPrices.get(itemId) ?? [],
        snapshotDate,
      );

      const agg = perCurrency.get(currency) ?? {
        costBasis: 0,
        marketValue: 0,
        itemsWithPrice: 0,
        hasAnyPrice: false,
      };
      agg.costBasis += valuation.inventoryCostCents;
      if (price != null) {
        agg.marketValue += snap.quantity * price.priceCents;
        agg.itemsWithPrice += 1;
        agg.hasAnyPrice = true;
      }
      perCurrency.set(currency, agg);
    }

    const buckets: NativeSnapshotBucket[] = Array.from(
      perCurrency.entries(),
    ).map(([currency, agg]) => ({
      currency,
      costBasis: agg.costBasis,
      marketValue: agg.hasAnyPrice ? agg.marketValue : null,
      itemsWithPrice: agg.itemsWithPrice,
    }));

    return { date: snapshotDate, buckets, itemsHeld };
  });
}

/** Binary-search the sorted price list for the last row on/before `date`. */
export function latestPriceOnOrBefore<T extends { fetchedAt: Date }>(
  sortedPrices: ReadonlyArray<T>,
  date: Date,
): T | null {
  if (sortedPrices.length === 0) return null;
  const ts = date.getTime();
  let lo = 0;
  let hi = sortedPrices.length - 1;
  let bestIdx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    if (sortedPrices[mid].fetchedAt.getTime() <= ts) {
      bestIdx = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return bestIdx === -1 ? null : sortedPrices[bestIdx];
}

/**
 * Generate weekly snapshot dates ending today (UTC), most-recent first
 * reversed to oldest-first for chart plotting. Bucket end is Sunday
 * 23:59:59 UTC.
 */
export function weeklySnapshotDates(weeksBack: number): Date[] {
  const dates: Date[] = [];
  const now = new Date();
  // Round to end-of-current-week (Sunday 23:59:59 UTC).
  const endOfWeek = new Date(
    Date.UTC(
      now.getUTCFullYear(),
      now.getUTCMonth(),
      now.getUTCDate(),
      23,
      59,
      59,
    ),
  );
  // getUTCDay: 0=Sun, 1=Mon, ..., 6=Sat. Days remaining until Sunday.
  const daysToSunday = (7 - endOfWeek.getUTCDay()) % 7;
  endOfWeek.setUTCDate(endOfWeek.getUTCDate() + daysToSunday);

  for (let i = weeksBack - 1; i >= 0; i--) {
    const d = new Date(endOfWeek);
    d.setUTCDate(d.getUTCDate() - i * 7);
    dates.push(d);
  }
  return dates;
}

const HOUR_MS = 3_600_000;
const DAY_MS = 24 * HOUR_MS;

/**
 * Snapshot dates for the dashboard chart, oldest first. Fine near now and coarser
 * further back, so every range button (1D to MAX) has enough points:
 *
 *   last 48 hours   every hour
 *   2 to 7 days     every 6 hours (00, 06, 12, 18 UTC)
 *   7 to 180 days   daily, at the end of the UTC day (23:59:59)
 *   older           weekly, at the end of Sunday UTC
 *
 * The last date is `now` itself, so the chart ends at the value you see elsewhere.
 * Nothing before `firstActivity` (the first transaction) is returned; with no
 * activity there is nothing to chart.
 */
export function chartSnapshotDates(now: Date, firstActivity: Date | null): Date[] {
  if (!firstActivity) return [];
  const end = now.getTime();
  const first = firstActivity.getTime();
  const out = new Set<number>();
  const add = (t: number) => {
    if (t >= first && t <= end) out.add(t);
  };

  const hour = Math.floor(end / HOUR_MS) * HOUR_MS;
  for (let k = 0; k <= 48; k++) add(hour - k * HOUR_MS);

  // Each tier fills only its own window, so the fine tiers aren't littered with
  // coarser points.
  const sixHour = Math.floor((end - 48 * HOUR_MS) / (6 * HOUR_MS)) * 6 * HOUR_MS;
  for (let t = sixHour; t >= end - 7 * DAY_MS; t -= 6 * HOUR_MS) add(t);

  const dayEnd = Math.floor((end - 7 * DAY_MS) / DAY_MS) * DAY_MS - 1000; // 23:59:59 UTC
  for (let t = dayEnd; t >= end - 180 * DAY_MS; t -= DAY_MS) add(t);

  // Weekly beyond 180 days, back to the first activity (capped at three years).
  const oldest = Math.max(first, end - 3 * 365 * DAY_MS);
  const probe = new Date(end - 180 * DAY_MS - DAY_MS);
  const toSunday = (7 - probe.getUTCDay()) % 7;
  let sunday = Date.UTC(probe.getUTCFullYear(), probe.getUTCMonth(), probe.getUTCDate() - 7 + toSunday, 23, 59, 59);
  for (; sunday >= oldest; sunday -= 7 * DAY_MS) add(sunday);

  // Always end exactly at `now` (it replaces a snapshot taken within the same minute).
  add(end);
  const sorted = [...out].sort((a, b) => a - b);
  if (sorted.length >= 2 && end - sorted[sorted.length - 2] < 60_000) sorted.splice(sorted.length - 2, 1);
  // Make sure the first point is at the first activity when nothing earlier exists.
  if (sorted.length === 0 || sorted[0] > first) {
    if (first <= end) sorted.unshift(first);
  }
  return sorted.map((t) => new Date(t));
}
