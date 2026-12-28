/**
 * How long you usually hold something before it sells, and how much of what you hold now has
 * already been held longer than that.
 *
 * From the units you sold, each with the days from its purchase to its sale, it works out for a kind
 * of product the typical wait (the median) and the wait that three quarters of the units were sold
 * within. Held units older than that are then "held longer than most of what you have sold of that
 * kind". It is your own history talking: a unit kept on purpose looks overdue here whatever it would
 * fetch, and a kind with few sales has no baseline and is left out.
 *
 * Each purchase-to-sale pair counts once however many units it moved, so one bulk trade does not
 * decide a kind's wait. Money is the display currency's minor units. Pure: no database.
 */

import { PRODUCT_KIND_LABELS, type ProductKind } from "./product_kind";

/**
 * A kind needs at least this many sales before its wait means anything, where a sale is a run of
 * units that left in one go from one purchase (a bulk trade of a hundred units is one).
 */
export const MIN_SOLD = 5;

/** Units that were sold, from one purchase, in one sale. Normal sales only. */
export type SoldWait = { kind: ProductKind; qty: number; days: number };

/** Units still held from one purchase. */
export type HeldAge = {
  kind: ProductKind;
  qty: number;
  cost: number;
  /** Whole days since the purchase. */
  days: number;
};

export type KindWait = {
  kind: ProductKind;
  label: string;
  /** Units sold, from which the wait is measured, and how many sales they were in. */
  soldUnits: number;
  sales: number;
  medianDays: number;
  /** The wait three quarters of the units were sold within. */
  threeInFourDays: number;
  heldUnits: number;
  heldCost: number;
  /** Held units older than `threeInFourDays`, and what they cost. */
  longerUnits: number;
  longerCost: number;
};

export type UsualWait = {
  /** Kinds with enough sales to compare, the most money held longer than usual first. */
  rows: KindWait[];
  /** Held units and cost in kinds compared. */
  comparedUnits: number;
  comparedCost: number;
  longerUnits: number;
  longerCost: number;
  /** Held units and cost in kinds with too few sales to compare. */
  uncomparedUnits: number;
  uncomparedCost: number;
};

/**
 * The value at or below which a share `q` (0–1) of the weight lies: the first value whose running
 * weight reaches `q` of the total. NaN with no weight.
 */
export function weightedQuantile(
  points: ReadonlyArray<{ value: number; weight: number }>,
  q: number,
): number {
  const sorted = points
    .filter((p) => p.weight > 0)
    .sort((a, b) => a.value - b.value);
  const total = sorted.reduce((a, p) => a + p.weight, 0);
  if (total <= 0) return Number.NaN;
  let run = 0;
  for (const p of sorted) {
    run += p.weight;
    if (run >= q * total - 1e-9) return p.value;
  }
  return sorted[sorted.length - 1].value;
}

/** Days from a purchase to a sale, whole and never negative (a sale dated before it counts as 0). */
export function waitDays(boughtAt: Date, soldAt: Date): number {
  return Math.max(
    0,
    Math.floor((soldAt.getTime() - boughtAt.getTime()) / (24 * 60 * 60 * 1000)),
  );
}

/** Compare what you hold with how long units of the same kind took to sell. */
export function usualWait(
  sold: ReadonlyArray<SoldWait>,
  held: ReadonlyArray<HeldAge>,
): UsualWait {
  const soldBy = new Map<ProductKind, SoldWait[]>();
  for (const s of sold) {
    if (s.qty > 0) soldBy.set(s.kind, [...(soldBy.get(s.kind) ?? []), s]);
  }
  const heldBy = new Map<ProductKind, HeldAge[]>();
  for (const h of held) {
    if (h.qty > 0) heldBy.set(h.kind, [...(heldBy.get(h.kind) ?? []), h]);
  }

  const rows: KindWait[] = [];
  let uncomparedUnits = 0;
  let uncomparedCost = 0;
  for (const [kind, list] of heldBy) {
    const sales = soldBy.get(kind) ?? [];
    const soldUnits = sales.reduce((a, s) => a + s.qty, 0);
    const heldUnits = list.reduce((a, h) => a + h.qty, 0);
    const heldCost = list.reduce((a, h) => a + Math.max(0, h.cost), 0);
    if (sales.length < MIN_SOLD) {
      uncomparedUnits += heldUnits;
      uncomparedCost += heldCost;
      continue;
    }
    // Each purchase-to-sale pair counts once, whatever its size: one bulk trade of a hundred
    // units says how that trade went, not how long units of the kind usually take.
    const points = sales.map((s) => ({ value: s.days, weight: 1 }));
    const threeInFourDays = weightedQuantile(points, 0.75);
    const longer = list.filter((h) => h.days > threeInFourDays);
    rows.push({
      kind,
      label: PRODUCT_KIND_LABELS[kind],
      soldUnits,
      sales: sales.length,
      medianDays: weightedQuantile(points, 0.5),
      threeInFourDays,
      heldUnits,
      heldCost,
      longerUnits: longer.reduce((a, h) => a + h.qty, 0),
      longerCost: longer.reduce((a, h) => a + Math.max(0, h.cost), 0),
    });
  }
  rows.sort(
    (a, b) =>
      b.longerCost - a.longerCost ||
      b.heldCost - a.heldCost ||
      a.label.localeCompare(b.label),
  );
  return {
    rows,
    comparedUnits: rows.reduce((a, r) => a + r.heldUnits, 0),
    comparedCost: rows.reduce((a, r) => a + r.heldCost, 0),
    longerUnits: rows.reduce((a, r) => a + r.longerUnits, 0),
    longerCost: rows.reduce((a, r) => a + r.longerCost, 0),
    uncomparedUnits,
    uncomparedCost,
  };
}
