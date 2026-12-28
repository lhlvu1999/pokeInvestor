/**
 * What goes on an item's price chart besides the price line: the days you bought and sold,
 * at what price per unit, and your average cost as a level to read the price against.
 *
 * Money is integer minor units of the chart's currency; the caller only passes trades in that
 * currency. Days are UTC days, the same ones the chart's date labels use.
 */

export type TradeIn = {
  type: "buy" | "sell";
  quantity: number;
  /** What the whole transaction came to (a buy's total paid, a sale's amount received). */
  totalCents: number;
  occurredAt: Date;
  /** For a sell: why the units left. Anything but a sale (a gift, a loss) has no price to mark. */
  exitReason?: string | null;
};

export type Mark = {
  at: Date;
  type: "buy" | "sell";
  /** Units traded that day (merged), and the average price per unit. */
  qty: number;
  unitCents: number;
};

const dayKey = (d: Date) => d.toISOString().slice(0, 10);

/**
 * One mark per day and direction: a run of one-at-a-time buys on a day is one mark of that many
 * units at their average price. Gifts, losses and opened packs, and anything with no price
 * (nothing paid, nothing received), are left out: there is no price to put on a chart.
 * Oldest first.
 */
export function groupTrades(trades: ReadonlyArray<TradeIn>): Mark[] {
  const byKey = new Map<
    string,
    { at: Date; type: "buy" | "sell"; qty: number; total: number }
  >();
  for (const t of trades) {
    if (t.quantity <= 0 || t.totalCents <= 0) continue;
    if (t.type === "sell" && t.exitReason != null && t.exitReason !== "sold")
      continue;
    const key = `${dayKey(t.occurredAt)}|${t.type}`;
    const cur = byKey.get(key);
    if (cur) {
      cur.qty += t.quantity;
      cur.total += t.totalCents;
      if (t.occurredAt.getTime() < cur.at.getTime()) cur.at = t.occurredAt;
    } else {
      byKey.set(key, {
        at: t.occurredAt,
        type: t.type,
        qty: t.quantity,
        total: t.totalCents,
      });
    }
  }
  return [...byKey.values()]
    .map((g) => ({
      at: g.at,
      type: g.type,
      qty: g.qty,
      unitCents: Math.round(g.total / g.qty),
    }))
    .sort(
      (a, b) => a.at.getTime() - b.at.getTime() || (a.type === "buy" ? -1 : 1),
    );
}

export type Frame = {
  /** The value axis, padded 10% around everything drawn. */
  lo: number;
  hi: number;
  /** The time axis: the span of the price line. */
  t0: number;
  t1: number;
};

/**
 * The axes that hold the price line, every mark and the cost level. A mark at a price far from
 * the price line stretches the value axis rather than being dropped, so what you paid is always
 * on the chart. The time axis is the price line's own span, not stretched back to an early
 * purchase: prices are often tracked for only part of the time you have held something, and
 * stretching would squeeze the line into a sliver (see `markPosition` for those marks). Null when
 * there are no prices to draw. Like the price line on its own, the value axis is not anchored at
 * zero, because that flattens every real move for a product worth a few hundred.
 */
export function chartFrame(
  prices: ReadonlyArray<{ fetchedAt: Date; priceCents: number }>,
  marks: ReadonlyArray<Mark>,
  avgCostCents: number | null,
): Frame | null {
  if (prices.length === 0) return null;
  const values = [
    ...prices.map((p) => p.priceCents),
    ...marks.map((m) => m.unitCents),
    ...(avgCostCents != null && avgCostCents > 0 ? [avgCostCents] : []),
  ];
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min;
  const pad = span === 0 ? Math.max(1, max * 0.05) : span * 0.1;

  const times = prices.map((p) => p.fetchedAt.getTime());
  return {
    lo: min - pad,
    hi: max + pad,
    t0: Math.min(...times),
    t1: Math.max(...times),
  };
}

/**
 * Where a mark sits along the time axis, 0 (the first price) to 1 (the last). A trade outside
 * the span of the prices cannot be placed on it, so it is pinned to the nearer end and flagged,
 * and the chart draws it as an outline: "you bought at this price, before prices were tracked".
 */
export function markPosition(
  atMs: number,
  t0: number,
  t1: number,
): { frac: number; outside: "before" | "after" | null } {
  if (atMs < t0) return { frac: 0, outside: "before" };
  if (atMs > t1) return { frac: 1, outside: "after" };
  const span = t1 - t0;
  return { frac: span === 0 ? 0.5 : (atMs - t0) / span, outside: null };
}
