/**
 * What the lines you are looking at on the History page add up to: what you bought and what it
 * cost, what you sold and what came in (with what those units cost, so the profit on them), and
 * what left as a gift, a loss or an opened pack.
 *
 * Each currency is added up on its own: amounts in different currencies are not summed. Pure: no
 * database.
 */

import { displayExitReason } from "./exit_reason";

/** The part of a History line the totals need. */
export type TotalsRow = {
  type: "buy" | "sell";
  quantity: number;
  finalValueCents: number;
  currency: string;
  /** Stored exit reason of a sell: null = a normal sale. */
  exitReason: string | null;
  /** What the units of a sell cost; null for a buy or when unknown. */
  cost: number | null;
};

export type CurrencyTotals = {
  currency: string;
  lines: number;
  bought: { lines: number; units: number; amount: number };
  sold: {
    lines: number;
    units: number;
    amount: number;
    /** What the units sold cost, over the sales whose cost is known. */
    cost: number;
    /** Money in less cost, over the sales whose cost is known. */
    profit: number;
    /** Sales left out of cost and profit because their cost is not known. */
    unknownCost: number;
  };
  /**
   * Units that left as a gift, a loss or an opened pack, what came in for them, and what the units
   * cost (the write-off, over the lines whose cost is known).
   */
  exits: { lines: number; units: number; amount: number; cost: number };
};

const blank = (currency: string): CurrencyTotals => ({
  currency,
  lines: 0,
  bought: { lines: 0, units: 0, amount: 0 },
  sold: { lines: 0, units: 0, amount: 0, cost: 0, profit: 0, unknownCost: 0 },
  exits: { lines: 0, units: 0, amount: 0, cost: 0 },
});

/** Add the lines up, one entry per currency, the one with the most lines first. */
export function historyTotals(
  rows: ReadonlyArray<TotalsRow>,
): CurrencyTotals[] {
  const by = new Map<string, CurrencyTotals>();
  for (const r of rows) {
    let t = by.get(r.currency);
    if (!t) by.set(r.currency, (t = blank(r.currency)));
    t.lines += 1;
    if (r.type === "buy") {
      t.bought.lines += 1;
      t.bought.units += r.quantity;
      t.bought.amount += r.finalValueCents;
    } else if (displayExitReason(r.exitReason) === "sold") {
      t.sold.lines += 1;
      t.sold.units += r.quantity;
      t.sold.amount += r.finalValueCents;
      if (r.cost == null) t.sold.unknownCost += 1;
      else {
        t.sold.cost += r.cost;
        t.sold.profit += r.finalValueCents - r.cost;
      }
    } else {
      t.exits.lines += 1;
      t.exits.units += r.quantity;
      t.exits.amount += r.finalValueCents;
      t.exits.cost += r.cost ?? 0;
    }
  }
  return [...by.values()].sort(
    (a, b) => b.lines - a.lines || a.currency.localeCompare(b.currency),
  );
}
