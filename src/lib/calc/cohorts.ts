/**
 * What the money you put in each month has turned into so far.
 *
 * Every purchase belongs to the month it was made in. The units from it that have been sold
 * brought money in, the units still held are worth something today, and the units paid for but not
 * yet received are counted at what they cost. Set against what the purchases cost, that is the gain
 * on the money you put in that month, whichever of your sales and holdings it came out of. The
 * months' gains add up to the portfolio's total profit.
 *
 * It says how each month's buying has done, not how good a buyer you were: an early month has had
 * longer, and a rising or falling market lifts or sinks every month together. Money is the display
 * currency's minor units. Pure: no database.
 */

/** One item's units followed from purchase to today, with money already in the display currency. */
export type ItemFlows = {
  /** Every purchase, paid for whether or not it has arrived. */
  bought: ReadonlyArray<{ at: Date; qty: number; amount: number }>;
  /** Units sold, by the purchase they came from, with what came in for them. */
  sold: ReadonlyArray<{ boughtAt: Date; qty: number; proceeds: number }>;
  /** Units still held, by purchase, at today's value (at cost where the item has no price). */
  held: ReadonlyArray<{
    boughtAt: Date;
    qty: number;
    value: number;
    atCost: boolean;
  }>;
  /** Units paid for and not yet received, at what they cost. */
  onTheWay: ReadonlyArray<{ boughtAt: Date; qty: number; cost: number }>;
};

export type CohortRow = {
  /** The month bought ("YYYY-MM", UTC), or the group's key (a kind or a set). */
  key: string;
  label: string;
  units: number;
  invested: number;
  soldUnits: number;
  proceeds: number;
  /** Units still held plus units on the way. */
  heldUnits: number;
  /** What those are counted at: today's value, or cost where there is no price or no arrival yet. */
  heldValue: number;
  /** How much of `heldValue` is at cost rather than at a market price. */
  atCostValue: number;
  /** proceeds + heldValue − invested. */
  gain: number;
  /** gain ÷ invested; null when nothing was paid. */
  gainPct: number | null;
  /** Share of the units bought that have been sold, 0–1. */
  soldShare: number;
};

export type Cohorts = {
  /** Newest month first for months; the most money put in first for kinds and sets. */
  rows: CohortRow[];
  total: CohortRow;
};

/** "2026-03" for a date, in UTC. */
export function monthOf(d: Date): string {
  return d.toISOString().slice(0, 7);
}

const monthLabel = (month: string) =>
  new Date(`${month}-01T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  });

type Acc = Omit<CohortRow, "key" | "label" | "gain" | "gainPct" | "soldShare">;
const blank = (): Acc => ({
  units: 0,
  invested: 0,
  soldUnits: 0,
  proceeds: 0,
  heldUnits: 0,
  heldValue: 0,
  atCostValue: 0,
});

function finish(key: string, label: string, a: Acc): CohortRow {
  const gain = a.proceeds + a.heldValue - a.invested;
  return {
    key,
    label,
    ...a,
    gain,
    gainPct: a.invested > 0 ? gain / a.invested : null,
    soldShare: a.units > 0 ? a.soldUnits / a.units : 0,
  };
}

/**
 * Add up every item's flows into groups: `slot` says which group a flow of an item belongs to (by
 * the purchase date for months, by the item for a kind or a set).
 */
function build<T extends ItemFlows>(
  items: ReadonlyArray<T>,
  slot: (item: T, at: Date) => { key: string; label: string },
  order: (a: CohortRow, b: CohortRow) => number,
  totalLabel: string,
): Cohorts {
  const by = new Map<string, { label: string; acc: Acc }>();
  const at = (item: T, d: Date) => {
    const { key, label } = slot(item, d);
    let g = by.get(key);
    if (!g) by.set(key, (g = { label, acc: blank() }));
    return g.acc;
  };
  for (const it of items) {
    for (const b of it.bought) {
      const a = at(it, b.at);
      a.units += b.qty;
      a.invested += b.amount;
    }
    for (const s of it.sold) {
      const a = at(it, s.boughtAt);
      a.soldUnits += s.qty;
      a.proceeds += s.proceeds;
    }
    for (const h of it.held) {
      const a = at(it, h.boughtAt);
      a.heldUnits += h.qty;
      a.heldValue += h.value;
      if (h.atCost) a.atCostValue += h.value;
    }
    for (const w of it.onTheWay) {
      const a = at(it, w.boughtAt);
      a.heldUnits += w.qty;
      a.heldValue += w.cost;
      a.atCostValue += w.cost;
    }
  }
  const round = (a: Acc): Acc => ({
    ...a,
    proceeds: Math.round(a.proceeds),
    heldValue: Math.round(a.heldValue),
    atCostValue: Math.round(a.atCostValue),
    invested: Math.round(a.invested),
  });
  const rows = [...by.entries()]
    .map(([key, g]) => finish(key, g.label, round(g.acc)))
    .sort(order);
  const sum = blank();
  for (const r of rows) {
    sum.units += r.units;
    sum.invested += r.invested;
    sum.soldUnits += r.soldUnits;
    sum.proceeds += r.proceeds;
    sum.heldUnits += r.heldUnits;
    sum.heldValue += r.heldValue;
    sum.atCostValue += r.atCostValue;
  }
  return { rows, total: finish("total", totalLabel, sum) };
}

/** Group the items' purchases by the month they were made in, newest month first. */
export function cohorts(items: ReadonlyArray<ItemFlows>): Cohorts {
  return build(
    items,
    (_, at) => {
      const key = monthOf(at);
      return { key, label: monthLabel(key) };
    },
    (a, b) => (a.key < b.key ? 1 : a.key > b.key ? -1 : 0),
    "All months",
  );
}

/** An item's flows with the group it belongs to (a kind of product, a set). */
export type GroupedFlows = ItemFlows & { key: string; label: string };

/**
 * Group the items by what they are rather than when they were bought: each item's whole history
 * goes to its own group. The group you put the most money into first.
 */
export function returnsBy(items: ReadonlyArray<GroupedFlows>): Cohorts {
  return build(
    items,
    (item) => ({ key: item.key, label: item.label }),
    (a, b) => b.invested - a.invested || a.label.localeCompare(b.label),
    "Everything",
  );
}

/** How the table at the top of the Returns page is grouped. */
export type Group = "month" | "kind" | "set";

export const GROUPS: ReadonlyArray<Group> = ["month", "kind", "set"];

export const GROUP_LABELS: Record<Group, string> = {
  month: "Month bought",
  kind: "Kind of product",
  set: "Set",
};

/** The group a `?group=` value names; months for anything else. */
export function parseGroup(raw: string | string[] | undefined): Group {
  const v = Array.isArray(raw) ? raw[0] : raw;
  return (GROUPS as ReadonlyArray<string>).includes(v ?? "")
    ? (v as Group)
    : "month";
}
