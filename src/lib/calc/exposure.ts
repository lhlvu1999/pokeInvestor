/**
 * What your stock is made of: how its value splits by set, kind of product
 * and language, and how concentrated it is.
 *
 * Value is market value where the item has a market price, and what you paid
 * where it doesn't (flagged, never hidden), the same as the dashboard's
 * annualized return treats unpriced stock.
 */

import { PRODUCT_KIND_LABELS, type ProductKind } from "./product_kind";

export type Holding = {
  itemId: string;
  name: string;
  /** Units held. */
  units: number;
  /** What the units cost, in the display currency (minor units). */
  cost: number;
  /** Value in the display currency (minor units). */
  value: number;
  /** True when `value` is cost because the item has no market price. */
  atCost: boolean;
  /** "box" | "etb" | "bundle" | "pack", or "other" (linked, another kind) or "unlinked". */
  kind: string;
  /**
   * What sort of product it is for splitting the stock (`calc/product_kind`: boxes, ETBs, bundles,
   * cases, tins, blisters, calendars, collections, other), or "unlinked" when the item is not linked
   * to the catalogue. `kind` stays the narrow one the price indexes are keyed by.
   */
  product: ProductKind | "unlinked";
  language: "en" | "ja" | null;
  setId: number | null;
  setName: string | null;
};

export type Slice = {
  key: string;
  label: string;
  value: number;
  /** Share of all the stock's value, 0–1. */
  share: number;
  items: number;
  /** How much of this slice's value is at cost (no market price). */
  atCostValue: number;
  /** What the slice's items cost in all. */
  cost: number;
  /** The cost of just the items that have a market price: what `gain` is measured against. */
  pricedCost: number;
  /** Market value less cost, for the items that have a market price (none at cost count). */
  gain: number;
  /** gain ÷ pricedCost; null when no priced item carries a cost. */
  gainPct: number | null;
};

/** Split holdings into slices by a key, biggest first. Zero or negative values are ignored. */
export function sliceBy(
  holdings: ReadonlyArray<Holding>,
  by: (h: Holding) => { key: string; label: string },
): Slice[] {
  const total = holdings.reduce((a, h) => a + Math.max(0, h.value), 0);
  const map = new Map<string, Slice>();
  for (const h of holdings) {
    if (!(h.value > 0)) continue;
    const { key, label } = by(h);
    const s = map.get(key) ?? {
      key,
      label,
      value: 0,
      share: 0,
      items: 0,
      atCostValue: 0,
      cost: 0,
      pricedCost: 0,
      gain: 0,
      gainPct: null,
    };
    s.value += h.value;
    s.items += 1;
    s.cost += Math.max(0, h.cost);
    if (h.atCost) s.atCostValue += h.value;
    else {
      s.pricedCost += Math.max(0, h.cost);
      s.gain += h.value - Math.max(0, h.cost);
    }
    map.set(key, s);
  }
  return [...map.values()]
    .map((s) => ({
      ...s,
      share: total > 0 ? s.value / total : 0,
      gainPct: s.pricedCost > 0 ? s.gain / s.pricedCost : null,
    }))
    .sort((a, b) => b.value - a.value || a.label.localeCompare(b.label));
}

export type Concentration = {
  total: number;
  items: number;
  /** Share held in the single biggest item, 0–1. */
  top1: number;
  /** Share held in the five biggest items, 0–1. */
  top5: number;
};

export function concentration(holdings: ReadonlyArray<Holding>): Concentration {
  const values = holdings
    .map((h) => h.value)
    .filter((v) => v > 0)
    .sort((a, b) => b - a);
  const total = values.reduce((a, v) => a + v, 0);
  const sum = (n: number) => values.slice(0, n).reduce((a, v) => a + v, 0);
  return {
    total,
    items: values.length,
    top1: total > 0 ? sum(1) / total : 0,
    top5: total > 0 ? sum(5) / total : 0,
  };
}

/** The label for a `Holding.product`. */
export function productLabel(product: Holding["product"]): string {
  return product === "unlinked"
    ? "Not linked to the catalogue"
    : PRODUCT_KIND_LABELS[product];
}
