/**
 * Crypto holdings maths: average cost, realized and unrealized profit, and when a
 * price target has been reached. Pure functions, no database.
 *
 * Method: average cost. A buy adds its cost to the pool; a sell removes the average
 * cost of the coins sold and books the difference from what you received as realized
 * profit. Money is whole US cents; quantities are floats of coins.
 */

export type CryptoTx = {
  type: "buy" | "sell";
  quantity: number;
  totalCents: number;
  /** YYYY-MM-DD; only used to order the transactions. */
  occurredOn: string;
};

export type Position = {
  /** Coins held now. */
  quantity: number;
  /** Cost of the coins still held, in US cents (not rounded until shown). */
  costCents: number;
  /** Profit already made on sales, in US cents. Negative for a loss. */
  realizedCents: number;
  /** Total paid in, and total taken out, in US cents. */
  boughtCents: number;
  soldCents: number;
  /** True if a sale was for more coins than were held; the excess is ignored. */
  oversold: boolean;
};

/** Below this many coins a position counts as closed (float dust after selling it all). */
export const DUST = 1e-9;

export function computePosition(txs: CryptoTx[]): Position {
  const ordered = [...txs].sort(
    (a, b) =>
      a.occurredOn.localeCompare(b.occurredOn) ||
      // Same day: buys first, so selling what you bought that morning is fine.
      Number(a.type === "sell") - Number(b.type === "sell"),
  );
  const p: Position = {
    quantity: 0,
    costCents: 0,
    realizedCents: 0,
    boughtCents: 0,
    soldCents: 0,
    oversold: false,
  };
  for (const t of ordered) {
    if (t.type === "buy") {
      p.quantity += t.quantity;
      p.costCents += t.totalCents;
      p.boughtCents += t.totalCents;
      continue;
    }
    let qty = t.quantity;
    if (qty > p.quantity + DUST) {
      p.oversold = true;
      qty = p.quantity;
    }
    if (qty <= DUST) continue;
    // Only the part of the sale that was actually held earns proceeds.
    const received = t.totalCents * (qty / t.quantity);
    const avg = p.quantity > DUST ? p.costCents / p.quantity : 0;
    const costOut = avg * qty;
    p.realizedCents += received - costOut;
    p.soldCents += t.totalCents;
    p.costCents -= costOut;
    p.quantity -= qty;
    if (p.quantity <= DUST) {
      p.quantity = 0;
      p.costCents = 0;
    }
  }
  return p;
}

export type Valued = {
  /** Market value of the coins held, in US cents; null when there is no price. */
  valueCents: number | null;
  /** Value minus cost; null when there is no price. */
  unrealizedCents: number | null;
  /** Unrealized profit as a fraction of cost (0.25 = +25%); null if no cost or price. */
  returnPct: number | null;
  /** Average cost per coin in US dollars; null when nothing is held. */
  avgCostUsd: number | null;
};

export function valuePosition(p: Position, priceUsd: number | null): Valued {
  const avgCostUsd = p.quantity > DUST ? p.costCents / 100 / p.quantity : null;
  if (priceUsd == null || !Number.isFinite(priceUsd)) {
    return { valueCents: null, unrealizedCents: null, returnPct: null, avgCostUsd };
  }
  const valueCents = p.quantity * priceUsd * 100;
  const unrealizedCents = valueCents - p.costCents;
  return {
    valueCents,
    unrealizedCents,
    returnPct: p.costCents > 0 ? unrealizedCents / p.costCents : null,
    avgCostUsd,
  };
}

export type Direction = "below" | "above";

export const isDirection = (v: string): v is Direction => v === "below" || v === "above";

/** Whether `price` is in the zone the watch asked about (at the target counts). */
export function targetReached(direction: Direction, targetUsd: number, price: number): boolean {
  return direction === "below" ? price <= targetUsd : price >= targetUsd;
}

/** How far the price is from the target, as a fraction of the target (0.05 = 5% above it). */
export function gapToTarget(targetUsd: number, price: number): number | null {
  return targetUsd > 0 ? price / targetUsd - 1 : null;
}

/**
 * A price in US dollars as text, with enough digits for small coins:
 * 64,210.55 / 0.4821 / 0.00001234.
 */
export function formatUsdPrice(usd: number): string {
  if (!Number.isFinite(usd)) return "—";
  const abs = Math.abs(usd);
  const digits = abs >= 1 ? 2 : abs >= 0.01 ? 4 : abs >= 0.0001 ? 6 : 8;
  return "$" + usd.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: digits });
}

/** A coin quantity without trailing zeros, up to 8 places: 0.5, 1,250, 0.00012345. */
export function formatQuantity(q: number): string {
  return q.toLocaleString("en-US", { maximumFractionDigits: 8 });
}
