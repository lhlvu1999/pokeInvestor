import type { Transaction } from "@/db/schema";

export type HoldingsSnapshot = {
  /** Total units currently held (received, not yet sold). */
  quantity: number;
  /** Weighted-average cost per held unit (display only; in minor units). */
  avgCostCents: number;
  /** Total realized profit (minor units) across closed lots + FIFO sells. */
  realizedProfitCents: number;
  /** Total quantity sold across the lifetime. */
  soldQuantity: number;
  /** Lifetime cost of all buys, including pending (informational). */
  totalBoughtCents: number;
  /** Lifetime received from all sells (informational). */
  totalSoldCents: number;
  /** Units bought but not yet received (paid, in transit). */
  pendingQuantity: number;
  /** Money committed to pending buys (already in totalBoughtCents). */
  pendingCostCents: number;
  /** Lifetime shipping recorded against buys (minor units). */
  totalShippingCents: number;
  /** ISO 4217 currency code of all amounts above. Empty string if no transactions. */
  currency: string;
};

export const EMPTY_HOLDINGS: HoldingsSnapshot = {
  quantity: 0,
  avgCostCents: 0,
  realizedProfitCents: 0,
  soldQuantity: 0,
  totalBoughtCents: 0,
  totalSoldCents: 0,
  pendingQuantity: 0,
  pendingCostCents: 0,
  totalShippingCents: 0,
  currency: "",
};

export class InsufficientHoldingsError extends Error {
  constructor(
    public sellQty: number,
    public heldQty: number,
  ) {
    super(
      `Cannot sell ${sellQty} unit(s); only ${heldQty} held at the time of this transaction.`,
    );
    this.name = "InsufficientHoldingsError";
  }
}

export class MixedCurrencyError extends Error {
  constructor(
    public expected: string,
    public got: string,
  ) {
    super(
      `All transactions of one item must share a currency. Expected ${expected}, got ${got}.`,
    );
    this.name = "MixedCurrencyError";
  }
}

type TxInput = Pick<
  Transaction,
  | "type"
  | "quantity"
  | "finalValueCents"
  | "occurredAt"
  | "currency"
  | "lotId"
  | "status"
  | "shippingCents"
> & {
  /** Why a sale removed stock (gifted, lost, opened); null or missing for a normal sale. */
  exitReason?: string | null;
};

/**
 * How sells are matched against purchases to decide what a sold unit cost.
 *
 * - `fifo`: specific-lot where a sell names its lot, otherwise oldest units
 *   first. Realized profit reflects the actual units that left.
 * - `average`: every held unit costs the pool's average (moving average),
 *   regardless of which purchase it came from. Smoother, and what many
 *   tax regimes and trackers use.
 *
 * The method only changes how profit is SPLIT between realized and
 * unrealized. Total profit (realized + unrealized) is identical under both.
 */
export type CostMethod = "fifo" | "average";

export const DEFAULT_COST_METHOD: CostMethod = "fifo";

export function isCostMethod(v: unknown): v is CostMethod {
  return v === "fifo" || v === "average";
}

/** Anything shaped like an inventory queue entry (analytics adds dates). */
export type QueueLike = { qty: number; cost: number; lotId: string | null };

/**
 * Remove `qty` units from `queue` (mutating it) and return the cost basis
 * of the units that left, plus how many units could not be found.
 *
 * `onTake` is called once per entry units are removed from, oldest first —
 * the analytics replay uses it to measure holding periods.
 */
export function consumeQueue<E extends QueueLike>(
  queue: E[],
  qty: number,
  lotId: string | null,
  method: CostMethod,
  onTake?: (entry: E, take: number) => void,
): { consumed: number; shortBy: number } {
  let toSell = qty;
  let consumed = 0;

  if (method === "average") {
    // Pool everything: a lot-specific sell has no special meaning here.
    let poolQty = 0;
    let poolCost = 0;
    for (const e of queue) {
      poolQty += e.qty;
      poolCost += e.cost;
    }
    const take = Math.min(qty, poolQty);
    if (take <= 0) return { consumed: 0, shortBy: qty };
    consumed =
      take === poolQty ? poolCost : Math.round((poolCost * take) / poolQty);

    // Remove units oldest-first (for `onTake`), then re-spread what is left
    // so every remaining unit carries the same average cost. The last
    // entry takes the rounding residue so the totals stay exact integers.
    let left = take;
    for (const e of queue) {
      if (left === 0) break;
      if (e.qty === 0) continue;
      const t = Math.min(left, e.qty);
      onTake?.(e, t);
      e.qty -= t;
      left -= t;
    }
    let remQty = poolQty - take;
    let remCost = poolCost - consumed;
    for (const e of queue) {
      if (e.qty === 0) {
        e.cost = 0;
        continue;
      }
      const share =
        e.qty === remQty ? remCost : Math.round((remCost * e.qty) / remQty);
      e.cost = share;
      remCost -= share;
      remQty -= e.qty;
    }
    return { consumed, shortBy: qty - take };
  }

  for (const entry of queue) {
    if (toSell === 0) break;
    if (entry.qty === 0) continue;
    // Lot sells: only matching lotId entries. Manual sells: any entry.
    if (lotId != null && entry.lotId !== lotId) continue;
    const take = Math.min(toSell, entry.qty);
    const cost =
      take === entry.qty
        ? entry.cost
        : Math.round((entry.cost * take) / entry.qty);
    onTake?.(entry, take);
    entry.qty -= take;
    entry.cost -= cost;
    consumed += cost;
    toSell -= take;
  }
  return { consumed, shortBy: toSell };
}

type InventoryEntry = {
  qty: number;
  cost: number;
  lotId: string | null;
  /** When the purchase these units came from was made. */
  boughtAt: Date;
};

/** Units a sale took from one purchase: when that purchase was made, and how many. */
type SoldPiece = { boughtAt: Date; qty: number };

/**
 * Replay transactions chronologically into a single inventory queue.
 *
 * - **Lot-specific sells** (`tx.lotId != null`) consume only from queue
 *   entries with the same lotId (preserves per-row realized profit from
 *   imported lot pairs).
 * - **Manual sells** (`tx.lotId == null`) consume FIFO from the oldest
 *   available units regardless of lot — so a manual sell can draw from
 *   leftover open-lot inventory.
 *
 * Returns the per-sell realized records plus the final queue. Used by both
 * `computeHoldings` and `replayItemEvents` (cashflow).
 */
function replayInventory(
  sorted: ReadonlyArray<TxInput>,
  method: CostMethod,
): {
  queue: InventoryEntry[];
  events: { sellTx: TxInput; consumed: number; pieces: SoldPiece[] }[];
  /** Purchases paid for but not yet received. */
  pending: { boughtAt: Date; qty: number; cost: number }[];
  realized: number;
  totalBought: number;
  totalSold: number;
  soldQty: number;
  pendingQty: number;
  pendingCost: number;
  totalShipping: number;
} {
  const queue: InventoryEntry[] = [];
  const events: { sellTx: TxInput; consumed: number; pieces: SoldPiece[] }[] =
    [];
  const pending: { boughtAt: Date; qty: number; cost: number }[] = [];
  let realized = 0;
  let totalBought = 0;
  let totalSold = 0;
  let soldQty = 0;
  let pendingQty = 0;
  let pendingCost = 0;
  let totalShipping = 0;

  for (const tx of sorted) {
    if (tx.type === "buy") {
      // Money is committed whether or not the goods have arrived.
      totalBought += tx.finalValueCents;
      if (tx.shippingCents) totalShipping += tx.shippingCents;
      if (tx.status === "pending") {
        pendingQty += tx.quantity;
        pendingCost += tx.finalValueCents;
        pending.push({
          boughtAt: tx.occurredAt,
          qty: tx.quantity,
          cost: tx.finalValueCents,
        });
        continue;
      }
      queue.push({
        qty: tx.quantity,
        cost: tx.finalValueCents,
        lotId: tx.lotId,
        boughtAt: tx.occurredAt,
      });
      continue;
    }
    // Sell. Count what this sell could legally draw on BEFORE consuming:
    // consumption removes units from the queue, so counting afterwards
    // would report a shortfall as "0 held" when some units were there.
    const available =
      tx.lotId != null && method === "fifo"
        ? queue
            .filter((e) => e.lotId === tx.lotId)
            .reduce((sum, e) => sum + e.qty, 0)
        : queue.reduce((sum, e) => sum + e.qty, 0);
    const pieces: SoldPiece[] = [];
    const { consumed, shortBy } = consumeQueue(
      queue,
      tx.quantity,
      tx.lotId,
      method,
      (entry, take) => pieces.push({ boughtAt: entry.boughtAt, qty: take }),
    );
    if (shortBy > 0) {
      throw new InsufficientHoldingsError(tx.quantity, available);
    }
    realized += tx.finalValueCents - consumed;
    totalSold += tx.finalValueCents;
    soldQty += tx.quantity;
    if (tx.shippingCents) totalShipping += tx.shippingCents;
    events.push({ sellTx: tx, consumed, pieces });
  }

  return {
    queue,
    events,
    pending,
    realized,
    totalBought,
    totalSold,
    soldQty,
    pendingQty,
    pendingCost,
    totalShipping,
  };
}

/**
 * Compute current holdings using a unified inventory queue:
 *   - Sells with a `lotId` consume only from their own lot's buys
 *     (specific-lot accounting — per-row realized for imported pairs).
 *   - Sells without a `lotId` consume FIFO across **any** inventory, so
 *     manual sells can draw from leftover open-lot units.
 *
 * Throws:
 *   - MixedCurrencyError when transactions span multiple currencies.
 *   - InsufficientHoldingsError when a sell can't be satisfied.
 */
export function computeHoldings(
  transactions: ReadonlyArray<TxInput>,
  method: CostMethod = DEFAULT_COST_METHOD,
): HoldingsSnapshot {
  if (transactions.length === 0) return EMPTY_HOLDINGS;

  const sorted = [...transactions].sort(
    (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
  );

  const currency = sorted[0].currency;
  for (const tx of sorted) {
    if (tx.currency !== currency) {
      throw new MixedCurrencyError(currency, tx.currency);
    }
    if (tx.quantity <= 0) {
      throw new Error("Transaction quantity must be positive");
    }
  }

  const result = replayInventory(sorted, method);

  const heldQty = result.queue.reduce((s, e) => s + e.qty, 0);
  const heldCost = result.queue.reduce((s, e) => s + e.cost, 0);

  return {
    quantity: heldQty,
    avgCostCents: heldQty === 0 ? 0 : Math.round(heldCost / heldQty),
    realizedProfitCents: result.realized,
    soldQuantity: result.soldQty,
    totalBoughtCents: result.totalBought,
    totalSoldCents: result.totalSold,
    pendingQuantity: result.pendingQty,
    pendingCostCents: result.pendingCost,
    totalShippingCents: result.totalShipping,
    currency,
  };
}

/**
 * What each sale's units cost, keyed by the sale's `id`: the cost basis that left the
 * inventory with it, from the same replay `computeHoldings` uses, so a sale's value minus
 * this is its realized profit and those profits add up to the item's realized total.
 * Gifts, losses and opened packs are sales of value 0 here, so their cost is the write-off.
 * All transactions must be for one item (one currency). Throws what `computeHoldings` throws.
 */
export function saleCosts<T extends TxInput & { id: string }>(
  transactions: ReadonlyArray<T>,
  method: CostMethod = DEFAULT_COST_METHOD,
): Map<string, number> {
  if (transactions.length === 0) return new Map();
  const sorted = [...transactions].sort(
    (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
  );
  const currency = sorted[0].currency;
  for (const tx of sorted) {
    if (tx.currency !== currency)
      throw new MixedCurrencyError(currency, tx.currency);
    if (tx.quantity <= 0)
      throw new Error("Transaction quantity must be positive");
  }
  const out = new Map<string, number>();
  for (const e of replayInventory(sorted, method).events) {
    out.set((e.sellTx as T).id, e.consumed);
  }
  return out;
}

/**
 * The units held right now as an inventory queue, oldest first, each entry with the cost it
 * carries. This is the queue a new sale would draw from, so a sale can be tried against it
 * (see `calc/sale_preview.ts`) without changing anything. Throws what `computeHoldings` throws.
 */
export function openLots(
  transactions: ReadonlyArray<TxInput>,
  method: CostMethod = DEFAULT_COST_METHOD,
): QueueLike[] {
  if (transactions.length === 0) return [];
  const sorted = [...transactions].sort(
    (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
  );
  const currency = sorted[0].currency;
  for (const tx of sorted) {
    if (tx.currency !== currency)
      throw new MixedCurrencyError(currency, tx.currency);
    if (tx.quantity <= 0)
      throw new Error("Transaction quantity must be positive");
  }
  return replayInventory(sorted, method)
    .queue.filter((e) => e.qty > 0)
    .map((e) => ({ qty: e.qty, cost: e.cost, lotId: e.lotId }));
}

export type ItemValuation = HoldingsSnapshot & {
  marketPriceCents: number | null;
  inventoryCostCents: number;
  marketValueCents: number;
  unrealizedProfitCents: number;
  totalProfitCents: number;
};

export function valueHoldings(
  snapshot: HoldingsSnapshot,
  marketPriceCents: number | null,
): ItemValuation {
  const inventoryCostCents = snapshot.quantity * snapshot.avgCostCents;
  const marketValueCents =
    marketPriceCents == null ? 0 : snapshot.quantity * marketPriceCents;
  const unrealizedProfitCents =
    marketPriceCents == null ? 0 : marketValueCents - inventoryCostCents;
  return {
    ...snapshot,
    marketPriceCents,
    inventoryCostCents,
    marketValueCents,
    unrealizedProfitCents,
    totalProfitCents: snapshot.realizedProfitCents + unrealizedProfitCents,
  };
}

/** Units still held from one purchase: how many, what they carry, and when they were bought. */
export type HeldUnits = { qty: number; cost: number; boughtAt: Date };

/**
 * The units held right now, one entry per purchase they came from, oldest first, each with the
 * cost it carries in the replay (so it is what a sale would draw on, and the costs add up to the
 * inventory cost). Under the average method every unit carries the pool's average. Purchases
 * still on the way are not held yet and are not here. Throws what `computeHoldings` throws.
 */
export function heldUnits(
  transactions: ReadonlyArray<TxInput>,
  method: CostMethod = DEFAULT_COST_METHOD,
): HeldUnits[] {
  if (transactions.length === 0) return [];
  const sorted = [...transactions].sort(
    (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
  );
  const currency = sorted[0].currency;
  for (const tx of sorted) {
    if (tx.currency !== currency)
      throw new MixedCurrencyError(currency, tx.currency);
    if (tx.quantity <= 0)
      throw new Error("Transaction quantity must be positive");
  }
  return replayInventory(sorted, method)
    .queue.filter((e) => e.qty > 0)
    .map((e) => ({ qty: e.qty, cost: e.cost, boughtAt: e.boughtAt }));
}

/** What became of an item's units, purchase by purchase. Money is in the item's currency. */
export type PurchaseFlows = {
  /** Every purchase, paid for whether or not it has arrived. */
  bought: { at: Date; qty: number; amount: number }[];
  /**
   * Sales, split by the purchase the units came from; the proceeds follow the units. `normal` is
   * false for units that left as a gift, a loss or an opened pack, or for nothing.
   */
  sold: {
    boughtAt: Date;
    soldAt: Date;
    qty: number;
    proceeds: number;
    normal: boolean;
  }[];
  /** Units still held, by purchase, with the cost they carry. */
  held: { boughtAt: Date; qty: number; cost: number }[];
  /** Units paid for and not yet received. */
  onTheWay: { boughtAt: Date; qty: number; cost: number }[];
};

/**
 * Follow the units: each purchase, the sales that drew on it (so what came in for them), and what
 * of it is still held or on the way. It is the same replay as `computeHoldings`, so the pieces add
 * up to its totals. Which purchase a sale drew on is the cost method's choice (under `average` the
 * oldest units leave first). Throws what `computeHoldings` throws.
 */
export function purchaseFlows(
  transactions: ReadonlyArray<TxInput>,
  method: CostMethod = DEFAULT_COST_METHOD,
): PurchaseFlows {
  const out: PurchaseFlows = { bought: [], sold: [], held: [], onTheWay: [] };
  if (transactions.length === 0) return out;
  const sorted = [...transactions].sort(
    (a, b) => a.occurredAt.getTime() - b.occurredAt.getTime(),
  );
  const currency = sorted[0].currency;
  for (const tx of sorted) {
    if (tx.currency !== currency)
      throw new MixedCurrencyError(currency, tx.currency);
    if (tx.quantity <= 0)
      throw new Error("Transaction quantity must be positive");
  }
  const replay = replayInventory(sorted, method);
  for (const tx of sorted) {
    if (tx.type === "buy") {
      out.bought.push({
        at: tx.occurredAt,
        qty: tx.quantity,
        amount: tx.finalValueCents,
      });
    }
  }
  for (const e of replay.events) {
    for (const p of e.pieces) {
      out.sold.push({
        boughtAt: p.boughtAt,
        soldAt: e.sellTx.occurredAt,
        qty: p.qty,
        proceeds: (e.sellTx.finalValueCents * p.qty) / e.sellTx.quantity,
        normal: e.sellTx.exitReason == null && e.sellTx.finalValueCents > 0,
      });
    }
  }
  out.held = replay.queue
    .filter((e) => e.qty > 0)
    .map((e) => ({ boughtAt: e.boughtAt, qty: e.qty, cost: e.cost }));
  out.onTheWay = replay.pending.map((p) => ({ ...p }));
  return out;
}

/**
 * When the oldest unit still held was bought, or null when nothing is held (or the history will
 * not replay). Which units are oldest follows the cost method (under the average method the oldest
 * units are still the ones that go first).
 */
export function oldestHeldAt(
  transactions: ReadonlyArray<TxInput>,
  method: CostMethod = DEFAULT_COST_METHOD,
): Date | null {
  try {
    const times = heldUnits(transactions, method)
      .filter((u) => u.qty > 0)
      .map((u) => u.boughtAt.getTime());
    return times.length > 0 ? new Date(Math.min(...times)) : null;
  } catch {
    return null;
  }
}
