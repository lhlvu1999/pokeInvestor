/**
 * What your sales have usually brought in against the market price, as a starting point for the
 * offer sheet's "offer at N% of market". It looks back at the sales that could be compared with a
 * price (see `calc/realizable`), counting a sale once however many prices it was compared with.
 * What you got is the amount you entered, net of any fees, so the figure includes them.
 *
 * It describes how your earlier sales went; it is not advice on what to offer. Pure: no database.
 */

import { MIN_SALES, quantile, ratioOf, type SaleSample } from "./realizable";

export type UsualRatio = {
  /** Sales behind the figure. */
  sales: number;
  /** The middle share of the price you got: 0.84 is 84%. */
  median: number;
  /** The range the middle half of the sales fall in. */
  low: number;
  high: number;
};

/**
 * The usual share of the price your sales brought in, or null with fewer than `MIN_SALES` sales
 * to go on. A sale compared with several sources' prices is one sale: its own middle ratio.
 */
export function usualSaleRatio(
  samples: ReadonlyArray<SaleSample>,
): UsualRatio | null {
  const bySale = new Map<string, number[]>();
  for (const s of samples) {
    const r = ratioOf(s);
    if (r == null) continue;
    const list = bySale.get(s.saleId) ?? [];
    list.push(r);
    bySale.set(s.saleId, list);
  }
  const perSale = [...bySale.values()]
    .map((rs) =>
      quantile(
        [...rs].sort((a, b) => a - b),
        0.5,
      ),
    )
    .sort((a, b) => a - b);
  if (perSale.length < MIN_SALES) return null;
  return {
    sales: perSale.length,
    median: quantile(perSale, 0.5),
    low: quantile(perSale, 0.25),
    high: quantile(perSale, 0.75),
  };
}

/**
 * The whole percent to offer the sheet at: the usual share, never above the market price (an
 * offer over it is not an offer a buyer takes) and never under 1%.
 */
export function suggestedPct(u: Pick<UsualRatio, "median">): number {
  return Math.min(100, Math.max(1, Math.round(u.median * 100)));
}
