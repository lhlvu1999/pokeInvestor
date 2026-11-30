/**
 * Realizable value: what your stock would probably bring in, set beside what the
 * prices say it is worth.
 *
 * Market value is built from the lowest asking prices (eBay, SNKRDUNK) and from
 * TCGplayer's market price. Asks are what sellers hope for; what you actually
 * received was usually less. Your own sales show by how much: for each sale, what
 * you got per unit is compared with the price the app had for that item, from each
 * source, shortly before. The middle of those ratios, per source, is the usual gap,
 * and applying it to what you hold gives a more careful figure.
 *
 * It describes how your earlier sales went. It is not a forecast and not a promise
 * of what any item will fetch. Amounts you received are the ones you entered (net of
 * fees), so the gap includes them. A realizable value is never shown above the
 * market value: if you usually sold for more than the price, it is left alone.
 *
 * Pure: no database.
 */

/** A source needs this many compared sales before its gap is used. */
export const MIN_SALES = 5;
/** A stored price counts as "the price at the time" if it is at most this old at the sale. */
export const STORED_PRICE_MAX_DAYS = 14;
/** A catalogue price counts the same way, and it is published daily. */
export const CATALOGUE_PRICE_MAX_DAYS = 7;

/** Sources whose price is typed in by you: never adjusted. */
export const TYPED_SOURCES = ["manual", "snkrdunk_sold"] as const;
/** Sources that are asking prices: each can stand in for the other when it has no sales. */
export const ASK_SOURCES = ["ebay", "snkrdunk"] as const;

const isTyped = (s: string) => (TYPED_SOURCES as readonly string[]).includes(s);
const isAsk = (s: string) => (ASK_SOURCES as readonly string[]).includes(s);

/** One sale, set against one source's price shortly before it. */
export type SaleSample = {
  saleId: string;
  itemId: string;
  itemName: string;
  /** Which source's price it is compared with. */
  source: string;
  soldOn: Date;
  quantity: number;
  /** The currency of `realizedUnit` and `marketUnit`. */
  currency: string;
  /** What you received per unit, in minor units. */
  realizedUnit: number;
  /** The source's price per unit at the time, in the same currency and units. */
  marketUnit: number;
  /** Where the price came from: a stored price, or the catalogue's on that day. */
  via: "stored" | "catalogue";
};

/** What you received over the price: 0.84 = 16% below it. Null if not comparable. */
export function ratioOf(
  s: Pick<SaleSample, "realizedUnit" | "marketUnit">,
): number | null {
  if (!(s.realizedUnit > 0) || !(s.marketUnit > 0)) return null;
  return s.realizedUnit / s.marketUnit;
}

/** A quantile of an ascending list, between neighbours when it falls between two. */
export function quantile(sorted: ReadonlyArray<number>, q: number): number {
  if (sorted.length === 0) return NaN;
  if (sorted.length === 1) return sorted[0];
  const pos = Math.min(1, Math.max(0, q)) * (sorted.length - 1);
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export type SourceGap = {
  source: string;
  /** Sales compared. */
  n: number;
  /** The middle ratio. */
  median: number;
  /** The range the middle half of the sales fall in. */
  low: number;
  high: number;
  /** Units sold in those sales. */
  units: number;
  firstSale: Date;
  lastSale: Date;
};

/** The usual gap per source, the one with most sales first. */
export function gapsBySource(samples: ReadonlyArray<SaleSample>): SourceGap[] {
  const by = new Map<
    string,
    { ratios: number[]; units: number; dates: number[] }
  >();
  for (const s of samples) {
    const r = ratioOf(s);
    if (r == null) continue;
    const g = by.get(s.source) ?? { ratios: [], units: 0, dates: [] };
    g.ratios.push(r);
    g.units += s.quantity;
    g.dates.push(s.soldOn.getTime());
    by.set(s.source, g);
  }
  return [...by]
    .map(([source, g]): SourceGap => {
      const sorted = [...g.ratios].sort((a, b) => a - b);
      return {
        source,
        n: sorted.length,
        median: quantile(sorted, 0.5),
        low: quantile(sorted, 0.25),
        high: quantile(sorted, 0.75),
        units: g.units,
        firstSale: new Date(Math.min(...g.dates)),
        lastSale: new Date(Math.max(...g.dates)),
      };
    })
    .sort((a, b) => b.n - a.n || a.source.localeCompare(b.source));
}

/** How a price source's ratio was chosen. */
export type RatioBasis =
  /** From sales compared with this source. */
  | "own"
  /** This source has too few sales, so another asking price's gap is used. */
  | "assumed"
  /** You typed the price, so it is taken as it is. */
  | "typed"
  /** Too few sales to say, so the price is left as it is. */
  | "none";

export type RatioChoice = {
  /** What to multiply the market value by: at most 1. */
  ratio: number;
  basis: RatioBasis;
  /** For `assumed`: the source whose gap is borrowed. */
  from?: string;
};

/** The ratio to apply to a price from `source`. */
export function ratioFor(
  source: string | null,
  gaps: ReadonlyArray<SourceGap>,
): RatioChoice {
  if (source == null) return { ratio: 1, basis: "none" };
  if (isTyped(source)) return { ratio: 1, basis: "typed" };
  const usable = (src: string) => {
    const g = gaps.find((x) => x.source === src);
    return g && g.n >= MIN_SALES ? g : null;
  };
  const own = usable(source);
  if (own) return { ratio: Math.min(own.median, 1), basis: "own" };
  if (isAsk(source)) {
    for (const other of ASK_SOURCES) {
      if (other === source) continue;
      const g = usable(other);
      if (g)
        return { ratio: Math.min(g.median, 1), basis: "assumed", from: other };
    }
  }
  return { ratio: 1, basis: "none" };
}

export type Holding = {
  /** Market value of what you hold of this item, in one currency. */
  marketValue: number;
  /** The source of the item's newest price; null if it has none. */
  source: string | null;
};

export type SourceValue = {
  source: string;
  items: number;
  market: number;
  realizable: number;
  choice: RatioChoice;
};

export type RealizableResult = {
  market: number;
  realizable: number;
  /** Market value that got a gap applied (its source has sales to go on). */
  adjusted: number;
  /** By source, the largest market value first. */
  rows: SourceValue[];
};

/** The value of everything held, after each source's usual gap. */
export function realizableValue(
  holdings: ReadonlyArray<Holding>,
  gaps: ReadonlyArray<SourceGap>,
): RealizableResult {
  const by = new Map<string, SourceValue>();
  let market = 0;
  let realizable = 0;
  let adjusted = 0;
  for (const h of holdings) {
    if (h.source == null || !(h.marketValue > 0)) continue;
    const choice = ratioFor(h.source, gaps);
    const value = Math.round(h.marketValue * choice.ratio);
    const row = by.get(h.source) ?? {
      source: h.source,
      items: 0,
      market: 0,
      realizable: 0,
      choice,
    };
    row.items += 1;
    row.market += h.marketValue;
    row.realizable += value;
    by.set(h.source, row);
    market += h.marketValue;
    realizable += value;
    if (choice.basis === "own" || choice.basis === "assumed")
      adjusted += h.marketValue;
  }
  return {
    market,
    realizable,
    adjusted,
    rows: [...by.values()].sort((a, b) => b.market - a.market),
  };
}

/** The dashboard only shows a figure when at least this share of the value could be adjusted. */
export const HEADLINE_MIN_COVERAGE = 0.5;

export type Headline = {
  value: number;
  /** 0.11 = 11% below the market value. */
  discount: number;
  /** The share of the market value a gap could be applied to. */
  adjustedShare: number;
};

/**
 * The one figure for the dashboard, or null when it would mislead: a "2% lower" that
 * only covers a tenth of the stock says almost nothing, so it waits for more coverage.
 */
export function headlineEstimate(r: RealizableResult): Headline | null {
  const discount = discountOf(r);
  if (discount == null || !(r.market > 0)) return null;
  const adjustedShare = r.adjusted / r.market;
  if (adjustedShare < HEADLINE_MIN_COVERAGE) return null;
  if (discount < 0.005) return null; // nothing worth saying
  return { value: r.realizable, discount, adjustedShare };
}

/** How far below the market value the realizable one is: 0.11 = 11% lower. Null if no value. */
export function discountOf(
  r: Pick<RealizableResult, "market" | "realizable">,
): number | null {
  if (!(r.market > 0)) return null;
  return 1 - r.realizable / r.market;
}

/** "84%" for a ratio of 0.84; "16% below" is `belowText`. */
export function percentText(ratio: number): string {
  return `${Math.round(ratio * 100)}%`;
}

/** "16% below the price" / "3% above the price" / "at the price", for a ratio. */
export function belowText(ratio: number): string {
  const pct = Math.round(Math.abs(1 - ratio) * 100);
  if (pct === 0) return "at the price";
  return `${pct}% ${ratio < 1 ? "below" : "above"} the price`;
}

const SOURCE_NAMES: Record<string, string> = {
  ebay: "eBay",
  snkrdunk: "SNKRDUNK",
  tcgplayer: "TCGplayer",
  pricecharting: "PriceCharting",
  manual: "typed-in prices",
  snkrdunk_sold: "SNKRDUNK last sale",
};

/** The name of a price source for people. */
export function sourceName(source: string): string {
  return SOURCE_NAMES[source] ?? source;
}
