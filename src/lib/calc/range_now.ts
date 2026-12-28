/**
 * What you hold now, by where its price stands in its recent range: the same measure as the
 * buying and selling reports (0% the lowest price of the last 90 days, 100% the highest), but
 * for today. Set beside where you have usually sold, it shows which of your stock is priced like
 * the things you have sold before. It describes where prices are; it is not a signal to sell.
 *
 * Money is integer minor units of the display currency; positions are shares. Pure: no database.
 */

import { rangePosition } from "./buy_gaps";

/** A range whose latest price is older than this (days) no longer says where it is now. */
export const RANGE_STALE_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/** One catalogue product's price today and its range over the last 90 days (US cents). */
export type RangeNow = {
  productId: number;
  atNow: number;
  low: number;
  high: number;
  readings: number;
  /** The day of the latest price, YYYY-MM-DD. */
  lastDay: string;
};

/**
 * Where one product's price stands in its range, 0 (the low) to 1 (the high), or null when it
 * cannot be said: the range is thin or flat, or its latest price is over `RANGE_STALE_DAYS` old
 * (counted in whole days, so a price from seven days ago still counts whatever the hour).
 */
export function positionOf(r: RangeNow, now: Date): number | null {
  const today = Date.parse(`${now.toISOString().slice(0, 10)}T00:00:00Z`);
  const last = Date.parse(`${r.lastDay}T00:00:00Z`);
  if (!Number.isFinite(last) || today - last > RANGE_STALE_DAYS * DAY_MS)
    return null;
  return rangePosition({
    atBuy: r.atNow,
    low: r.low,
    high: r.high,
    readings: r.readings,
  });
}

export type HeldInput = {
  itemId: string;
  name: string;
  imageUrl: string | null;
  /** The catalogue product the item is linked to, if any. */
  productId: number | null;
  quantity: number;
  /**
   * Whether the app has a market price for it. Without one its value is shown as nothing, so it
   * is left out of these lists rather than listed at zero.
   */
  hasPrice: boolean;
  marketValue: number;
  unrealized: number;
};

export type HeldPosition = {
  itemId: string;
  name: string;
  imageUrl: string | null;
  quantity: number;
  marketValue: number;
  unrealized: number;
  /** 0 (the low of the last 90 days) to 1 (the high). */
  position: number;
};

export type HeldPositions = {
  rows: HeldPosition[];
  /** Held items with a quantity, whether or not they could be placed. */
  held: number;
  /** The share of the placed items' market value that sits in the top third of their range. */
  topShareOfValue: number | null;
  topCount: number;
};

/**
 * The held items that can be placed in their range, highest position first (the larger value
 * first among equals). An item is left out when it has nothing held, no catalogue link, no range,
 * a range that is thin or flat, or a latest price over `RANGE_STALE_DAYS` old.
 */
export function heldPositions(
  held: ReadonlyArray<HeldInput>,
  ranges: ReadonlyMap<number, RangeNow>,
  now: Date,
): HeldPositions {
  const inStock = held.filter((h) => h.quantity > 0);
  const rows: HeldPosition[] = [];
  for (const h of inStock) {
    if (h.productId == null || !h.hasPrice) continue;
    const r = ranges.get(h.productId);
    if (!r) continue;
    const position = positionOf(r, now);
    if (position == null) continue;
    rows.push({
      itemId: h.itemId,
      name: h.name,
      imageUrl: h.imageUrl,
      quantity: h.quantity,
      marketValue: h.marketValue,
      unrealized: h.unrealized,
      position,
    });
  }
  rows.sort((a, b) => b.position - a.position || b.marketValue - a.marketValue);
  const total = rows.reduce((s, r) => s + Math.max(0, r.marketValue), 0);
  const top = rows.filter((r) => r.position >= 2 / 3);
  const topValue = top.reduce((s, r) => s + Math.max(0, r.marketValue), 0);
  return {
    rows,
    held: inStock.length,
    topShareOfValue: total > 0 ? topValue / total : null,
    topCount: top.length,
  };
}

/** A held item is "near the top" of its range at or above this position. */
export const NEAR_TOP = 0.9;

/**
 * The placed items at or above `min` in their range, the largest value first: what is worth
 * looking at before anything else. A negative value sorts last.
 */
export function nearTop(
  rows: ReadonlyArray<HeldPosition>,
  min = NEAR_TOP,
): HeldPosition[] {
  return rows
    .filter((r) => r.position >= min)
    .sort((a, b) => b.marketValue - a.marketValue);
}

/**
 * Order a list highest in its range first, the larger value first among equals, and anything with
 * no position (not linked to the catalogue, or too little price history) last in value order.
 * Returns a new list.
 */
export function byPositionThenValue<
  T extends { position: number | null; value: number },
>(rows: ReadonlyArray<T>): T[] {
  return [...rows].sort((a, b) => {
    if (a.position == null && b.position == null) return b.value - a.value;
    if (a.position == null) return 1;
    if (b.position == null) return -1;
    return b.position - a.position || b.value - a.value;
  });
}

/**
 * The position of each item's product, for the items whose product has a range: a map from item id
 * to 0..1. Items with no usable range are left out.
 */
export function positionsByItem(
  links: ReadonlyArray<{ itemId: string; productId: number | null }>,
  ranges: ReadonlyMap<number, RangeNow>,
  now: Date,
): Record<string, number> {
  const out: Record<string, number> = {};
  for (const l of links) {
    if (l.productId == null) continue;
    const r = ranges.get(l.productId);
    if (!r) continue;
    const p = positionOf(r, now);
    if (p != null) out[l.itemId] = p;
  }
  return out;
}
