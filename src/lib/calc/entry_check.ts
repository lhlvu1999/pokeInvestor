/**
 * "How does the price I just typed compare?" (pure: no network, no database).
 *
 * On the new-transaction form the cost field is the TOTAL for all the units, so the
 * price per unit is not on screen until it is worked out. This turns what is typed into a
 * per-unit price and sets it beside the item's market price and (for a buy) what you paid
 * last time, in plain words, so a price that is far off is seen before it is saved: a
 * good deal, an overpay, or an extra zero.
 *
 * It describes the numbers. It does not say whether to buy or sell: the market price is an
 * estimate (see "Where market prices come from"), and a sale is entered net of fees, so
 * being under the market price on a sale is ordinary.
 */

/** Within this share of the reference, a price counts as "about" the same. */
export const ABOUT_SAME = 0.02;
/** At this multiple of the market price (or its inverse) the amount is probably a slip. */
export const SLIP_FACTOR = 3;

export type Tone = "good" | "neutral" | "warn";

export type Comparison = {
  /** Signed gap to the reference: -0.17 is 17% under, 0.04 is 4% over. */
  pct: number;
  /** "17% under", "4% over" or "about". */
  text: string;
  tone: Tone;
};

/**
 * "17% under" / "4% over" / "about", for the gap between a price and a reference. A price
 * at least double the reference reads as a multiple ("2.4×", "10×"), since "886% over"
 * is hard to take in.
 */
export function describeGap(pct: number): string {
  if (Math.abs(pct) < ABOUT_SAME) return "about";
  if (pct >= 1) {
    const ratio = 1 + pct;
    return `${ratio >= 10 ? Math.round(ratio) : ratio.toFixed(1)}×`;
  }
  return `${Math.round(Math.abs(pct) * 100)}% ${pct < 0 ? "under" : "over"}`;
}

/** How a gap to the market price reads for a buy: under is good, over is worth a look. */
function buyTone(pct: number): Tone {
  if (Math.abs(pct) < ABOUT_SAME) return "neutral";
  return pct < 0 ? "good" : "warn";
}

function compare(unit: number, reference: number, tone: (pct: number) => Tone): Comparison {
  const pct = (unit - reference) / reference;
  return { pct, text: describeGap(pct), tone: tone(pct) };
}

export type EntryCheck = {
  /** What was typed, per unit, in minor units. */
  unit: number;
  /** Against the market price; null when there is none to compare with. */
  market: Comparison | null;
  /** Against what you paid last time (buys only); null when there was no earlier buy. */
  lastBuy: Comparison | null;
  /** Set when the amount is so far from the market price that it looks like a typo. */
  slip: string | null;
};

export function entryCheck(input: {
  type: "buy" | "sell";
  /** The item cost or value typed, in minor units, excluding shipping. */
  itemMinor: number | null;
  quantity: number;
  marketUnit: number | null;
  lastBuyUnit: number | null;
}): EntryCheck | null {
  const { type, itemMinor, quantity, marketUnit, lastBuyUnit } = input;
  if (itemMinor == null || !(itemMinor > 0)) return null;
  if (!Number.isInteger(quantity) || quantity < 1) return null;
  const hasMarket = marketUnit != null && marketUnit > 0;
  const hasLast = type === "buy" && lastBuyUnit != null && lastBuyUnit > 0;
  if (!hasMarket && !hasLast) return null;

  const unit = Math.round(itemMinor / quantity);
  const market = hasMarket
    ? compare(unit, marketUnit as number, type === "buy" ? buyTone : () => "neutral")
    : null;
  const lastBuy = hasLast ? compare(unit, lastBuyUnit as number, () => "neutral") : null;

  let slip: string | null = null;
  if (hasMarket) {
    const ratio = unit / (marketUnit as number);
    if (ratio >= SLIP_FACTOR) {
      slip = "That is far above the market price: check for an extra zero.";
    } else if (ratio <= 1 / SLIP_FACTOR) {
      slip = "That is under a third of the market price: check for a missing zero.";
    }
  }
  return { unit, market, lastBuy, slip };
}
