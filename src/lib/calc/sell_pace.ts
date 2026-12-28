/**
 * How fast you have actually been selling, set against what you hold.
 *
 * Over a window of recent days it counts the units you sold, which gives a pace (units a month),
 * and from the pace how long today's stock would take to go if you kept selling just like that.
 * It also splits the stock by whether you have sold any of that product lately, because the
 * average hides the shape: a few products that sell steadily and a long tail that has not moved.
 *
 * It describes your own selling, not the market: a product you have chosen to hold shows as slow
 * here whatever it would fetch. Units, not money, so a case counts the same as a pin. Pure: no
 * database.
 */

import { PRODUCT_KIND_LABELS, type ProductKind } from "./product_kind";

/** How many days back the pace is measured. */
export const PACE_DAYS = 180;
/** The shortest window used, however new the history is (a pace over a few days means nothing). */
export const MIN_PACE_DAYS = 30;

const DAY_MS = 24 * 60 * 60 * 1000;
const MONTH_DAYS = 30.4375;

/** An item's kind of product as the Exposure page splits it, or "unlinked" without a catalogue link. */
export type PaceKind = ProductKind | "unlinked";

export type PaceHolding = {
  itemId: string;
  name: string;
  product: PaceKind;
  /** Units held now. */
  units: number;
  /** Value in the display currency (minor units): market value, or cost when it has no price. */
  value: number;
};

export type PaceSale = {
  itemId: string;
  product: PaceKind;
  units: number;
  at: Date;
};

/** The days the pace is measured over: back from `now`, but no further than your first entry. */
export type PaceWindow = { days: number; from: Date };

export function paceWindow(now: Date, firstAt: Date | null): PaceWindow {
  const since = firstAt
    ? Math.floor((now.getTime() - firstAt.getTime()) / DAY_MS)
    : PACE_DAYS;
  const days = Math.min(PACE_DAYS, Math.max(MIN_PACE_DAYS, since));
  return { days, from: new Date(now.getTime() - days * DAY_MS) };
}

/** Part of the stock: how many items and units, their value, and the share of all the value. */
export type PaceSplit = {
  items: number;
  units: number;
  value: number;
  share: number;
};

export type KindPace = {
  product: PaceKind;
  label: string;
  items: number;
  units: number;
  value: number;
  share: number;
  /** Units of this kind sold in the window, from any item of it, held or sold out. */
  soldUnits: number;
  /** Months to sell the units held at the pace of this kind, or null when none sold. */
  monthsToClear: number | null;
};

export type IdleRow = {
  itemId: string;
  name: string;
  units: number;
  value: number;
  /** Whole days since the last sale of it, or null if it has never sold. */
  lastSoldDaysAgo: number | null;
};

export type SellPace = {
  window: PaceWindow;
  unitsHeld: number;
  valueHeld: number;
  /** Units sold in the window, whatever is left of them. */
  soldUnits: number;
  /** Units sold a month, or null when nothing sold in the window. */
  perMonth: number | null;
  /** Months to sell everything held at that pace, or null when nothing sold. */
  monthsToClear: number | null;
  /** Held in products you sold some of in the window. */
  active: PaceSplit;
  /** Held in products you sold none of in the window. */
  idle: PaceSplit;
  /** The kinds you hold, biggest value first. */
  byKind: KindPace[];
  /** The largest idle positions, biggest value first. */
  idleTop: IdleRow[];
};

const EMPTY: PaceSplit = { items: 0, units: 0, value: 0, share: 0 };

function split(rows: ReadonlyArray<PaceHolding>, total: number): PaceSplit {
  if (rows.length === 0) return EMPTY;
  const value = rows.reduce((a, r) => a + Math.max(0, r.value), 0);
  return {
    items: rows.length,
    units: rows.reduce((a, r) => a + r.units, 0),
    value,
    share: total > 0 ? value / total : 0,
  };
}

function kindLabel(product: PaceKind): string {
  return product === "unlinked"
    ? "Not linked to the catalogue"
    : PRODUCT_KIND_LABELS[product];
}

/**
 * The pace you have sold at, and what it says about what you hold.
 *
 * `held` is what you hold now (items with no units are ignored); `sales` is every sale you have
 * made (the window is applied here, and the last sale of an item looks at all of them); `firstAt`
 * is your first entry, so a history shorter than the window is not diluted by days before it.
 * `limit` caps the idle list.
 */
export function sellPace(
  held: ReadonlyArray<PaceHolding>,
  sales: ReadonlyArray<PaceSale>,
  now: Date,
  firstAt: Date | null,
  limit = 6,
): SellPace {
  const window = paceWindow(now, firstAt);
  const months = window.days / MONTH_DAYS;
  const past = sales.filter((s) => s.units > 0 && s.at <= now);

  const soldByItem = new Set<string>();
  const soldByKind = new Map<PaceKind, number>();
  const lastSold = new Map<string, Date>();
  let soldUnits = 0;
  for (const s of past) {
    const prev = lastSold.get(s.itemId);
    if (!prev || s.at > prev) lastSold.set(s.itemId, s.at);
    if (s.at < window.from) continue;
    soldUnits += s.units;
    soldByItem.add(s.itemId);
    soldByKind.set(s.product, (soldByKind.get(s.product) ?? 0) + s.units);
  }

  const rows = held.filter((h) => h.units > 0);
  const unitsHeld = rows.reduce((a, r) => a + r.units, 0);
  const valueHeld = rows.reduce((a, r) => a + Math.max(0, r.value), 0);
  const perMonth = soldUnits > 0 ? soldUnits / months : null;

  const kinds = new Map<PaceKind, PaceHolding[]>();
  for (const r of rows)
    kinds.set(r.product, [...(kinds.get(r.product) ?? []), r]);
  const byKind: KindPace[] = [...kinds].map(([product, list]) => {
    const part = split(list, valueHeld);
    const kindSold = soldByKind.get(product) ?? 0;
    return {
      product,
      label: kindLabel(product),
      ...part,
      soldUnits: kindSold,
      monthsToClear: kindSold > 0 ? part.units / (kindSold / months) : null,
    };
  });
  byKind.sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));

  const idleRows = rows.filter((r) => !soldByItem.has(r.itemId));
  const idleTop: IdleRow[] = [...idleRows]
    .sort((a, b) => b.value - a.value || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((r) => {
      const last = lastSold.get(r.itemId);
      return {
        itemId: r.itemId,
        name: r.name,
        units: r.units,
        value: r.value,
        lastSoldDaysAgo: last
          ? Math.max(0, Math.floor((now.getTime() - last.getTime()) / DAY_MS))
          : null,
      };
    });

  return {
    window,
    unitsHeld,
    valueHeld,
    soldUnits,
    perMonth,
    monthsToClear: perMonth ? unitsHeld / perMonth : null,
    active: split(
      rows.filter((r) => soldByItem.has(r.itemId)),
      valueHeld,
    ),
    idle: split(idleRows, valueHeld),
    byKind,
    idleTop,
  };
}

/** "last 6 months" for the full window, "last 41 days" when the history is shorter. */
export function windowText(days: number): string {
  return days === PACE_DAYS ? "last 6 months" : `last ${days} days`;
}

/** A length of time in months, in plain words: "under a month", "about 8 months", "about 3.3 years". */
export function monthsText(months: number): string {
  if (!(months >= 0) || !Number.isFinite(months)) return "—";
  if (months < 1) return "under a month";
  if (months < 24) {
    const m = Math.round(months);
    return `about ${m} ${m === 1 ? "month" : "months"}`;
  }
  const years = Math.round((months / 12) * 10) / 10;
  return `about ${years} years`;
}

/** Units a month: one decimal under 10, whole numbers above. */
export function perMonthText(perMonth: number): string {
  return perMonth < 10
    ? `${Math.round(perMonth * 10) / 10}`
    : `${Math.round(perMonth)}`;
}
