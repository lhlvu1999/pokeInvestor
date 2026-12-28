/**
 * Everything you own, in one currency: cards and sealed products plus crypto.
 *
 * Each part brings its value and what that same stock cost. Things without a price are left out of
 * both sides, so a missing price never reads as a loss.
 */

export type WorthPart = {
  /** What it is worth today, in minor units of the shared currency. */
  value: number;
  /** What the part that has a price cost, in the same units. */
  cost: number;
};

export type PartStanding = WorthPart & {
  profit: number;
  /** Profit over cost; null when nothing was paid. */
  profitPct: number | null;
  /** Part of the total value, 0 to 1; 0 when the total is 0. */
  share: number;
};

export type NetWorth<K extends string> = {
  total: PartStanding;
  parts: Record<K, PartStanding>;
};

function standing(p: WorthPart, totalValue: number): PartStanding {
  const profit = p.value - p.cost;
  return {
    ...p,
    profit,
    profitPct: p.cost > 0 ? profit / p.cost : null,
    share: totalValue > 0 ? p.value / totalValue : 0,
  };
}

export function netWorth<K extends string>(parts: Record<K, WorthPart>): NetWorth<K> {
  const keys = Object.keys(parts) as K[];
  const value = keys.reduce((s, k) => s + parts[k].value, 0);
  const cost = keys.reduce((s, k) => s + parts[k].cost, 0);
  return {
    total: standing({ value, cost }, value),
    parts: Object.fromEntries(keys.map((k) => [k, standing(parts[k], value)])) as Record<K, PartStanding>,
  };
}

/** A share for reading: "43%", and never "0%" or "100%" when there is some of each. */
export function shareLabel(share: number): string {
  if (share <= 0) return "0%";
  if (share >= 1) return "100%";
  const r = Math.round(share * 100);
  return r === 0 ? "<1%" : r === 100 ? ">99%" : `${r}%`;
}
