/**
 * What a sale would earn, before it is saved (pure: no network, no database).
 *
 * On the new-transaction form, a sale's profit depends on which units leave: under FIFO the
 * oldest units go first and carry what they cost, under the average method every unit
 * carries the pool's average. This tries the sale against the item's open inventory using
 * the same queue code the real sale uses, so the figure is the one saving it would record.
 * The inventory is copied first: nothing is changed.
 */

import { consumeQueue, type CostMethod, type QueueLike } from "./holdings";

/**
 * Whether a sale dated `occurredMs` comes after everything already recorded for the item
 * (`lastTxMs`; null when there is nothing). Only then is "the units held now" the units it
 * draws on: a saved sale is placed by its date and the history is replayed in date order, so
 * a sale dated before a later purchase or sale would draw on different units, at different
 * costs. A tie counts as after, because an equal-time entry is replayed after the older ones.
 * An unusable date (the box was cleared) is not "after" anything.
 */
export function isAfterLatest(occurredMs: number, lastTxMs: number | null): boolean {
  if (!Number.isFinite(occurredMs)) return false;
  return lastTxMs == null || occurredMs >= lastTxMs;
}

export type SalePreview = {
  /** What the units that leave cost, in minor units. */
  cost: number;
  /** What the sale brings in less that cost: negative for a loss or a write-off. */
  profit: number;
  /** Profit over cost; null when the units cost nothing, so there is no ratio. */
  margin: number | null;
  /** Units still held after the sale. */
  left: number;
};

/**
 * `valueMinor` is the total the sale is recorded at (what the form's "Total" says).
 * Null when there is nothing to try: a bad quantity or amount, or more units than are held
 * (saving would be refused for that, and it has no profit to show).
 */
export function previewSale(
  lots: ReadonlyArray<QueueLike>,
  quantity: number,
  valueMinor: number | null,
  method: CostMethod,
): SalePreview | null {
  if (valueMinor == null || !Number.isFinite(valueMinor) || valueMinor < 0) return null;
  if (!Number.isInteger(quantity) || quantity < 1) return null;
  const held = lots.reduce((n, e) => n + e.qty, 0);
  if (quantity > held) return null;

  const queue = lots.map((e) => ({ ...e }));
  const { consumed, shortBy } = consumeQueue(queue, quantity, null, method);
  if (shortBy > 0) return null;
  const profit = valueMinor - consumed;
  return {
    cost: consumed,
    profit,
    margin: consumed > 0 ? profit / consumed : null,
    left: held - quantity,
  };
}
