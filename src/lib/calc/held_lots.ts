/**
 * The units you hold, purchase by purchase: what each batch cost, how long you have had it,
 * and what it would gain or lose at today's price. One average cost hides that a box bought
 * early at a low price and one bought near a peak are very different positions, and which
 * batch a sale draws on decides the profit it books (see `heldUnits` in calc/holdings).
 *
 * Money is integer minor units of the item's currency.
 */

import type { CostMethod, HeldUnits } from "./holdings";

const DAY_MS = 24 * 60 * 60 * 1000;

/** The calendar day in the server's time zone, the same day the page prints for it. */
const dayKey = (d: Date) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

export type LotRow = {
  boughtAt: Date;
  /** Whole days since the purchase; 0 = today. */
  ageDays: number;
  qty: number;
  /** What the units still held from this purchase carry. */
  costTotal: number;
  /** costTotal ÷ qty, rounded. */
  costEach: number;
  /** What they would gain at the market price; null when there is no price to compare. */
  gain: number | null;
  /** gain ÷ costTotal; null with no price or no cost. */
  gainPct: number | null;
  /** The batch the next sale draws on first (oldest first, under FIFO only). */
  sellsNext: boolean;
};

export type LotsView = {
  rows: LotRow[];
  units: number;
  /** How many separate purchases the units came from (more than the rows when some merge). */
  purchases: number;
  /** Average age of the units held, in days (each unit counts once). */
  avgAgeDays: number;
  oldestDays: number;
  /** The cheapest and the dearest cost per unit across the batches. */
  cheapestEach: number;
  dearestEach: number;
};

/**
 * `marketUnit` is the market price of one unit in the same currency as the costs, or null when
 * unknown or in another currency. Returns null when there is nothing held.
 */
export function lotsView(
  units: ReadonlyArray<HeldUnits>,
  marketUnit: number | null,
  now: Date,
  method: CostMethod,
): LotsView | null {
  const held = units.filter((u) => u.qty > 0);
  if (held.length === 0) return null;
  const priced = marketUnit != null && marketUnit > 0;

  // Purchases made the same day at the same cost each read as one batch: an import or a run of
  // one-at-a-time buys would otherwise list the same line dozens of times.
  const groups: HeldUnits[] = [];
  const at = new Map<string, number>();
  for (const u of held) {
    const key = `${dayKey(u.boughtAt)}|${Math.round(u.cost / u.qty)}`;
    const i = at.get(key);
    if (i == null) {
      at.set(key, groups.length);
      groups.push({ ...u });
    } else {
      groups[i].qty += u.qty;
      groups[i].cost += u.cost;
    }
  }

  const rows: LotRow[] = groups.map((u, i) => {
    const gain = priced ? u.qty * (marketUnit as number) - u.cost : null;
    return {
      boughtAt: u.boughtAt,
      ageDays: Math.max(
        0,
        Math.floor((now.getTime() - u.boughtAt.getTime()) / DAY_MS),
      ),
      qty: u.qty,
      costTotal: u.cost,
      costEach: Math.round(u.cost / u.qty),
      gain,
      gainPct: gain != null && u.cost > 0 ? gain / u.cost : null,
      sellsNext: method === "fifo" && i === 0 && groups.length > 1,
    };
  });

  const total = rows.reduce((s, r) => s + r.qty, 0);
  const each = rows.map((r) => r.costEach);
  return {
    rows,
    units: total,
    purchases: held.length,
    avgAgeDays: rows.reduce((s, r) => s + r.ageDays * r.qty, 0) / total,
    oldestDays: Math.max(...rows.map((r) => r.ageDays)),
    cheapestEach: Math.min(...each),
    dearestEach: Math.max(...each),
  };
}

/** "today", "1 day", "41 days", "2 months", "1.4 years": how long a batch has been held. */
export function heldFor(days: number): string {
  if (days < 1) return "today";
  if (days === 1) return "1 day";
  if (days < 60) return `${Math.round(days)} days`;
  if (days < 730) return `${Math.round(days / 30.4)} months`;
  return `${(days / 365).toFixed(1)} years`;
}
