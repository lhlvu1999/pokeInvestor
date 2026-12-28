/**
 * How long you have been holding what you hold: the units still in stock, purchase by purchase,
 * grouped by how long ago they were bought. A pile of stock that has sat for a year is a different
 * position from one bought last week, even at the same cost: the money has been tied up longer, and
 * the market has had longer to move against it.
 *
 * Money is the display currency's minor units; ages are whole days. Pure: no database.
 */

const DAY_MS = 24 * 60 * 60 * 1000;

/** Units held this long or longer count as "old". */
export const OLD_DAYS = 180;

/** One purchase's units still held, in the display currency. */
export type AgeLot = {
  itemId: string;
  name: string;
  qty: number;
  /** What those units carry (their share of the item's cost). */
  cost: number;
  boughtAt: Date;
  /** Market value of one unit, or null when the item has no market price. */
  unitValue: number | null;
};

type Band = { key: string; label: string; from: number; to: number };

/** The age bands, youngest first; `to` is exclusive. */
export const AGE_BANDS: ReadonlyArray<Band> = [
  { key: "m1", label: "Under a month", from: 0, to: 30 },
  { key: "m3", label: "1–3 months", from: 30, to: 90 },
  { key: "m6", label: "3–6 months", from: 90, to: OLD_DAYS },
  { key: "y1", label: "6–12 months", from: OLD_DAYS, to: 365 },
  { key: "y1plus", label: "Over a year", from: 365, to: Infinity },
];

export type AgeBand = {
  key: string;
  label: string;
  units: number;
  items: number;
  cost: number;
  /** Share of all the stock's cost, 0–1 (0 when there is no cost). */
  share: number;
  /** Cost and value of just the units that have a market price, and what they would gain. */
  pricedCost: number;
  value: number;
  gain: number;
  /** gain ÷ pricedCost; null when nothing priced carries a cost. */
  gainPct: number | null;
  /** Units with no market price, left out of value and gain. */
  unpricedUnits: number;
};

export type OldItem = {
  itemId: string;
  name: string;
  /** Units of it held for `OLD_DAYS` or more. */
  units: number;
  cost: number;
  /** Gain on those units; null when the item has no market price. */
  gain: number | null;
  gainPct: number | null;
  /** The age of the oldest of them, in days. */
  oldestDays: number;
};

export type StockAge = {
  units: number;
  cost: number;
  /** Average age of a unit, in days. */
  avgDays: number;
  /** The age half of the cost is older than, in days (by units when nothing carries a cost). */
  medianDays: number;
  /** Only the bands that hold something, youngest first. */
  bands: AgeBand[];
  /** Everything held `OLD_DAYS` or more. */
  old: {
    units: number;
    items: number;
    cost: number;
    share: number;
    pricedCost: number;
    gain: number;
    gainPct: number | null;
  };
  /** The items with the most cost in old units, largest first. */
  oldItems: OldItem[];
};

/** Whole days from `boughtAt` to `now`, never negative (a purchase dated ahead counts as today). */
export function ageDays(boughtAt: Date, now: Date): number {
  return Math.max(0, Math.floor((now.getTime() - boughtAt.getTime()) / DAY_MS));
}

/** The weighted median: the first value whose running weight reaches half the total. */
function weightedMedian(
  points: ReadonlyArray<{ value: number; weight: number }>,
): number {
  const sorted = points
    .filter((p) => p.weight > 0)
    .sort((a, b) => a.value - b.value);
  const total = sorted.reduce((a, p) => a + p.weight, 0);
  if (total <= 0) return 0;
  let run = 0;
  for (const p of sorted) {
    run += p.weight;
    if (run * 2 >= total) return p.value;
  }
  return sorted[sorted.length - 1].value;
}

/** Group the lots by age, and pull out what is old. `limit` caps the list of old items. */
export function stockAge(
  lots: ReadonlyArray<AgeLot>,
  now: Date,
  limit = 6,
): StockAge | null {
  const held = lots.filter((l) => l.qty > 0);
  if (held.length === 0) return null;

  const aged = held.map((l) => ({ ...l, days: ageDays(l.boughtAt, now) }));
  const units = aged.reduce((a, l) => a + l.qty, 0);
  const cost = aged.reduce((a, l) => a + Math.max(0, l.cost), 0);

  const bands: AgeBand[] = [];
  for (const b of AGE_BANDS) {
    const inBand = aged.filter((l) => l.days >= b.from && l.days < b.to);
    if (inBand.length === 0) continue;
    const priced = inBand.filter((l) => l.unitValue != null);
    const bandCost = inBand.reduce((a, l) => a + Math.max(0, l.cost), 0);
    const pricedCost = priced.reduce((a, l) => a + Math.max(0, l.cost), 0);
    const value = priced.reduce(
      (a, l) => a + l.qty * (l.unitValue as number),
      0,
    );
    bands.push({
      key: b.key,
      label: b.label,
      units: inBand.reduce((a, l) => a + l.qty, 0),
      items: new Set(inBand.map((l) => l.itemId)).size,
      cost: bandCost,
      share: cost > 0 ? bandCost / cost : 0,
      pricedCost,
      value: Math.round(value),
      gain: Math.round(value - pricedCost),
      gainPct: pricedCost > 0 ? (value - pricedCost) / pricedCost : null,
      unpricedUnits: inBand
        .filter((l) => l.unitValue == null)
        .reduce((a, l) => a + l.qty, 0),
    });
  }

  const old = aged.filter((l) => l.days >= OLD_DAYS);
  const oldPriced = old.filter((l) => l.unitValue != null);
  const oldCost = old.reduce((a, l) => a + Math.max(0, l.cost), 0);
  const oldPricedCost = oldPriced.reduce((a, l) => a + Math.max(0, l.cost), 0);
  const oldValue = oldPriced.reduce(
    (a, l) => a + l.qty * (l.unitValue as number),
    0,
  );

  const byItem = new Map<string, typeof old>();
  for (const l of old)
    byItem.set(l.itemId, [...(byItem.get(l.itemId) ?? []), l]);
  const oldItems: OldItem[] = [...byItem.values()].map((list) => {
    const itemCost = list.reduce((a, l) => a + Math.max(0, l.cost), 0);
    const priced = list.every((l) => l.unitValue != null);
    const value = list.reduce((a, l) => a + l.qty * (l.unitValue ?? 0), 0);
    return {
      itemId: list[0].itemId,
      name: list[0].name,
      units: list.reduce((a, l) => a + l.qty, 0),
      cost: itemCost,
      gain: priced ? Math.round(value - itemCost) : null,
      gainPct: priced && itemCost > 0 ? (value - itemCost) / itemCost : null,
      oldestDays: Math.max(...list.map((l) => l.days)),
    };
  });
  oldItems.sort((a, b) => b.cost - a.cost || a.name.localeCompare(b.name));

  return {
    units,
    cost,
    avgDays: aged.reduce((a, l) => a + l.days * l.qty, 0) / units,
    medianDays: weightedMedian(
      aged.map((l) => ({
        value: l.days,
        weight: cost > 0 ? Math.max(0, l.cost) : l.qty,
      })),
    ),
    bands,
    old: {
      units: old.reduce((a, l) => a + l.qty, 0),
      items: byItem.size,
      cost: oldCost,
      share: cost > 0 ? oldCost / cost : 0,
      pricedCost: oldPricedCost,
      gain: Math.round(oldValue - oldPricedCost),
      gainPct:
        oldPricedCost > 0 ? (oldValue - oldPricedCost) / oldPricedCost : null,
    },
    oldItems: oldItems.slice(0, limit),
  };
}
