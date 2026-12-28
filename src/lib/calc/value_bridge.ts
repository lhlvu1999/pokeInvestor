/**
 * What made the portfolio's value change between two moments (pure: no network, no
 * database).
 *
 * The dashboard chart's change is "value now minus value then", and value is units held
 * times the latest price. That number moves for reasons that have little to do with each
 * other: you bought or sold stock, a price moved in the market, an item started being
 * priced from a different source (so the new number measures something else), or an item
 * had no price at all at the start and got one since. Read as a single figure they look
 * like performance. This splits the change into those five parts, per item, so they add up
 * exactly to the change the chart shows (it reads the same units and the same prices).
 *
 * For an item with `q0` units and price `p0` at the start, `q1` and `p1` at the end:
 *
 *   change = q1·p1 − q0·p0 = (q1 − q0)·p1  +  q0·(p1 − p0)
 *            └ stock bought / sold ┘        └ price effect on the units held at the start ┘
 *
 * The price effect is a market move when both prices come from one source, and a change
 * of price source when they do not. An item with no price at the start has all of
 * `q0·p1` counted as newly priced (its value was missing from the start), and one that
 * lost its price counts as the same, the other way.
 */

import {
  latestPriceOnOrBefore,
} from "./portfolio_value";
import { computeHoldings, DEFAULT_COST_METHOD, type CostMethod } from "./holdings";
import { switchLabel } from "./price_source";

type Txs = Parameters<typeof computeHoldings>[0];

export type SourcedRow = {
  fetchedAt: Date;
  priceCents: number;
  source: string;
};

/** The parts of one item's change, in minor units of the item's currency. */
export type BridgeParts = {
  /** Value of units added since the start, at today's price (never negative). */
  bought: number;
  /** Value of units that left since the start, at today's price (never positive). */
  sold: number;
  /** Price moves on the units held at the start, same source at both ends. */
  market: number;
  /** The same, when the price now comes from a different source than at the start. */
  switched: number;
  /** Value that appeared or vanished because the item had a price at one end only. */
  coverage: number;
};

export type ItemBridge = {
  itemId: string;
  currency: string;
  parts: BridgeParts;
  /** Set when `parts.switched` is not zero by construction: the two sources. */
  switchedFrom: string | null;
  switchedTo: string | null;
};

const NO_PARTS: BridgeParts = { bought: 0, sold: 0, market: 0, switched: 0, coverage: 0 };

/**
 * Every item that was held at either end, with its change split into parts. Items held at
 * neither end are left out.
 */
export function itemBridges(
  from: Date,
  to: Date,
  txsByItem: ReadonlyMap<string, Txs>,
  pricesByItem: ReadonlyMap<string, ReadonlyArray<SourcedRow>>,
  itemCurrencyById: ReadonlyMap<string, string>,
  method: CostMethod = DEFAULT_COST_METHOD,
): ItemBridge[] {
  const out: ItemBridge[] = [];
  for (const [itemId, txs] of txsByItem) {
    const currency = itemCurrencyById.get(itemId);
    if (!currency) continue;
    const qtyAt = (when: Date) => {
      const upTo = txs.filter((t) => t.occurredAt.getTime() <= when.getTime());
      return upTo.length === 0 ? 0 : computeHoldings(upTo, method).quantity;
    };
    const q0 = qtyAt(from);
    const q1 = qtyAt(to);
    if (q0 === 0 && q1 === 0) continue;

    const sorted = [...(pricesByItem.get(itemId) ?? [])].sort(
      (a, b) => a.fetchedAt.getTime() - b.fetchedAt.getTime(),
    );
    const p0 = latestPriceOnOrBefore(sorted, from);
    const p1 = latestPriceOnOrBefore(sorted, to);

    const parts: BridgeParts = { ...NO_PARTS };
    let switchedFrom: string | null = null;
    let switchedTo: string | null = null;

    if (!p1) {
      // Priced at the start, not any more: the value that was counted is gone.
      parts.coverage = p0 ? -q0 * p0.priceCents : 0;
    } else {
      const trade = (q1 - q0) * p1.priceCents;
      if (trade > 0) parts.bought = trade;
      else parts.sold = trade;
      if (!p0) {
        parts.coverage = q0 * p1.priceCents;
      } else {
        const effect = q0 * (p1.priceCents - p0.priceCents);
        if (p0.source === p1.source) parts.market = effect;
        else {
          parts.switched = effect;
          switchedFrom = p0.source;
          switchedTo = p1.source;
        }
      }
    }
    out.push({ itemId, currency, parts, switchedFrom, switchedTo });
  }
  return out;
}

export type BridgeSummary = BridgeParts & {
  /** Items whose price changed source, and the pair most of them changed between. */
  switchedCount: number;
  mostly: string | null;
};

/**
 * The items' parts added up in the display currency. `toDisplay` converts minor units, or
 * gives null when no rate is known (that item is then left out, as the chart leaves it out).
 */
export function summarizeBridge(
  list: ReadonlyArray<ItemBridge>,
  toDisplay: (minor: number, currency: string) => number | null,
): BridgeSummary {
  const sum: BridgeSummary = { ...NO_PARTS, switchedCount: 0, mostly: null };
  const pairs = new Map<string, number>();
  for (const b of list) {
    const conv = (m: number) => (m === 0 ? 0 : toDisplay(m, b.currency));
    const parts = {
      bought: conv(b.parts.bought),
      sold: conv(b.parts.sold),
      market: conv(b.parts.market),
      switched: conv(b.parts.switched),
      coverage: conv(b.parts.coverage),
    };
    if (Object.values(parts).some((v) => v == null)) continue;
    sum.bought += parts.bought as number;
    sum.sold += parts.sold as number;
    sum.market += parts.market as number;
    sum.switched += parts.switched as number;
    sum.coverage += parts.coverage as number;
    if (b.switchedFrom && b.switchedTo) {
      sum.switchedCount += 1;
      const pair = switchLabel(b.switchedFrom, b.switchedTo);
      pairs.set(pair, (pairs.get(pair) ?? 0) + 1);
    }
  }
  let top = 0;
  for (const [pair, n] of pairs) {
    if (n > top) {
      top = n;
      sum.mostly = pair;
    }
  }
  return sum;
}

/** The five parts added together: the change in value they explain. */
export function bridgeTotal(s: BridgeParts): number {
  return s.bought + s.sold + s.market + s.switched + s.coverage;
}

/** The most a rounding difference between the bridge and the chart is expected to be (minor units). */
export const ROUNDING_TOLERANCE = 500;

/**
 * The chart converts each currency's total to the display currency once; the bridge
 * converts every part of every item, so across several currencies the two can differ by a
 * few minor units of rounding. A difference that small goes into the price-move line, so the
 * lines add up to the change shown. A larger one is left alone: it means something is
 * missing (an item with no exchange rate, say), and hiding it would be wrong.
 */
export function absorbRounding<S extends BridgeParts>(
  s: S,
  chartChange: number | null,
  tolerance: number = ROUNDING_TOLERANCE,
): S {
  if (chartChange == null || !Number.isFinite(chartChange)) return s;
  const diff = chartChange - bridgeTotal(s);
  if (diff === 0 || Math.abs(diff) > tolerance) return s;
  return { ...s, market: s.market + diff };
}

/** Below this share of the starting value, a change of source is too small to headline. */
export const SWITCH_HEADLINE_MIN_SHARE = 0.002;

/** Whether the change of price source is big enough to say so beside the change figure. */
export function switchWorthSaying(s: BridgeSummary, startValue: number): boolean {
  return (
    s.switchedCount > 0 &&
    startValue > 0 &&
    Math.abs(s.switched) / startValue >= SWITCH_HEADLINE_MIN_SHARE
  );
}
