/**
 * What one sale made (pure: no network, no database).
 *
 * The History page lists every sale with what came in but not what it made. The cost of the
 * units that left comes from the same replay the totals use (see `saleCosts` in
 * holdings.ts), so a sale's value minus that cost is its realized profit, and the sales'
 * profits add up to the realized profit shown everywhere else.
 */

export type SaleProfit = {
  /** What the units that left cost. */
  cost: number;
  /** Value received less that cost: negative for a loss or a write-off. */
  profit: number;
  /** Profit over cost; null when the units cost nothing, so there is no ratio. */
  margin: number | null;
};

export function saleProfit(valueCents: number, costCents: number): SaleProfit {
  return {
    cost: costCents,
    profit: valueCents - costCents,
    margin: costCents > 0 ? (valueCents - costCents) / costCents : null,
  };
}

/**
 * True when a sale's units cost nothing but it brought something in: its whole value then
 * shows as profit, which is right for a freebie and wrong when the price was left out.
 */
export function zeroCostSale(valueCents: number, costCents: number): boolean {
  return costCents === 0 && valueCents > 0;
}

/** "+42.9%" / "−5.0%" for a margin; "" when there is none. */
export function marginText(margin: number | null): string {
  if (margin == null || !Number.isFinite(margin)) return "";
  const pct = Math.abs(margin * 100).toFixed(1);
  return `${margin > 0 ? "+" : margin < 0 ? "−" : ""}${pct}%`;
}
