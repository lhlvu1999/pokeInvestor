/**
 * How your purchases went against the market, looking back: what you paid for each
 * one beside the price the app had for that product on the day, and where in its own
 * recent range the price stood when you bought. The buying side of `calc/realizable.ts`
 * (which does the same for sales).
 *
 * It describes what happened. Prices where you buy (shipping, tax, what is on offer
 * locally) differ from the reference for reasons that are not about skill, and a market
 * that was falling makes everything look like a high. Read it as how your usual way of
 * buying compares, not as a score.
 *
 * Money is integer minor units. A purchase's cost is what it came to in all (shipping
 * included), the same figure the cost basis uses. Pure: no database.
 */

import { PHASE_LABELS, phaseFor, type Phase } from "./lifecycle";
import {
  PRODUCT_KIND_LABELS,
  productKind,
  type ProductKind,
} from "./product_kind";
import { quantile } from "./realizable";

/** A figure is only shown once this many purchases stand behind it. */
export const MIN_BUYS = 5;
/** A reference price counts as "the price that day" if it is at most this old. */
export const STORED_PRICE_MAX_DAYS = 14;
export const CATALOGUE_PRICE_MAX_DAYS = 7;
/** How far back "its recent range" reaches, and how many readings it needs. */
export const RANGE_DAYS = 90;
export const MIN_RANGE_READINGS = 20;
/** How long after a trade "what the price did next" looks. */
export const AFTER_DAYS = 90;
/** At this multiple of the price (or its inverse) the amount is probably not the same thing. */
export const SLIP_FACTOR = 3;

/** One purchase set against one source's price on the day. */
export type BuySample = {
  buyId: string;
  itemId: string;
  itemName: string;
  /** Which source's price it is compared with. */
  source: string;
  boughtOn: Date;
  quantity: number;
  currency: string;
  /** What it cost per unit, shipping included. */
  paidUnit: number;
  /** The source's price per unit that day, in the same currency and units. */
  marketUnit: number;
  via: "stored" | "catalogue";
};

/** What you paid over the price: 0.86 is 14% under it. Null when not comparable. */
export function paidRatio(
  s: Pick<BuySample, "paidUnit" | "marketUnit">,
): number | null {
  if (!(s.paidUnit > 0) || !(s.marketUnit > 0)) return null;
  return s.paidUnit / s.marketUnit;
}

export type BuyGap = {
  source: string;
  /** Purchases compared. */
  n: number;
  units: number;
  /** The middle ratio, and the range the middle half falls in. */
  median: number;
  low: number;
  high: number;
  /** The currency of `paid` and `worth`; null when the purchases are in more than one. */
  currency: string | null;
  /** All you paid, and what the market price said those units were worth (NaN if mixed). */
  paid: number;
  worth: number;
  /** paid ÷ worth: the same gap weighted by money, so a big purchase counts for more. */
  moneyRatio: number;
  first: Date;
  last: Date;
};

type Acc = {
  ratios: number[];
  units: number;
  paid: number;
  worth: number;
  dates: number[];
  currencies: Set<string>;
};

function summarize(source: string, a: Acc): BuyGap {
  const sorted = [...a.ratios].sort((x, y) => x - y);
  // Amounts in different currencies cannot be added up, so a mixed group has no money figure.
  const single = a.currencies.size === 1;
  return {
    source,
    n: sorted.length,
    units: a.units,
    median: quantile(sorted, 0.5),
    low: quantile(sorted, 0.25),
    high: quantile(sorted, 0.75),
    currency: single ? [...a.currencies][0] : null,
    paid: single ? a.paid : NaN,
    worth: single ? a.worth : NaN,
    moneyRatio: single && a.worth > 0 ? a.paid / a.worth : NaN,
    first: new Date(Math.min(...a.dates)),
    last: new Date(Math.max(...a.dates)),
  };
}

const empty = (): Acc => ({
  ratios: [],
  units: 0,
  paid: 0,
  worth: 0,
  dates: [],
  currencies: new Set(),
});

function add(a: Acc, s: BuySample, r: number) {
  a.ratios.push(r);
  a.units += s.quantity;
  a.paid += s.paidUnit * s.quantity;
  a.worth += s.marketUnit * s.quantity;
  a.dates.push(s.boughtOn.getTime());
  a.currencies.add(s.currency);
}

const dayKeyOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * One purchase event per product, day, source and price: logging a box at a time puts a run of
 * identical transactions in the ledger, and counting each as a purchase would let one afternoon's
 * run outweigh everything else in the middle figure and in the "enough purchases" count. A folded
 * sample has the units added up (so the money-weighted figures do not change) and the first
 * purchase's id. Order is kept: a run sits where its first purchase was.
 */
export function foldRuns(samples: ReadonlyArray<BuySample>): BuySample[] {
  const at = new Map<string, number>();
  const out: BuySample[] = [];
  for (const s of samples) {
    const key = [
      s.itemId,
      dayKeyOf(s.boughtOn),
      s.source,
      Math.round(s.paidUnit),
      Math.round(s.marketUnit),
    ].join("|");
    const i = at.get(key);
    if (i == null) {
      at.set(key, out.length);
      out.push({ ...s });
    } else {
      out[i].quantity += s.quantity;
    }
  }
  return out;
}

/**
 * The same for timing: one event per product and day, since a product has one price on a day and a
 * run of trades of it sees the same position and the same outcome.
 */
export function foldTrades<
  T extends { itemId: string; tradedOn: Date; quantity: number },
>(samples: ReadonlyArray<T>): T[] {
  const at = new Map<string, number>();
  const out: T[] = [];
  for (const s of samples) {
    const key = `${s.itemId}|${dayKeyOf(s.tradedOn)}`;
    const i = at.get(key);
    if (i == null) {
      at.set(key, out.length);
      out.push({ ...s });
    } else {
      out[i].quantity += s.quantity;
    }
  }
  return out;
}

/**
 * The usual gap per source, the one with most purchases first. A run of identical purchases (one
 * product, one day, one price) counts once.
 */
export function buyGapsBySource(samples: ReadonlyArray<BuySample>): BuyGap[] {
  const by = new Map<string, Acc>();
  for (const s of foldRuns(samples)) {
    const r = paidRatio(s);
    if (r == null) continue;
    const a = by.get(s.source) ?? empty();
    add(a, s, r);
    by.set(s.source, a);
  }
  return [...by]
    .map(([source, a]) => summarize(source, a))
    .sort((a, b) => b.n - a.n || a.source.localeCompare(b.source));
}

/** The source to lead with: the most purchases behind it, and enough of them. */
export function headlineGap(gaps: ReadonlyArray<BuyGap>): BuyGap | null {
  const top = gaps[0];
  return top && top.n >= MIN_BUYS ? top : null;
}

/** "14% under the price", "3% over the price", "at the price". */
export function gapText(ratio: number): string {
  if (!Number.isFinite(ratio)) return "—";
  const pct = Math.round(Math.abs(1 - ratio) * 100);
  if (pct === 0) return "at the price";
  return `${pct}% ${ratio < 1 ? "under" : "over"} the price`;
}

/** Calendar quarter in UTC: "2026 Q1". */
export function quarterOf(d: Date): string {
  return `${d.getUTCFullYear()} Q${Math.floor(d.getUTCMonth() / 3) + 1}`;
}

export type GroupGap = {
  /** What the purchases were grouped by: a quarter, a kind of product. */
  key: string;
  n: number;
  units: number;
  median: number;
  low: number;
  high: number;
  /** paid ÷ worth across the group; NaN when its purchases are in more than one currency. */
  moneyRatio: number;
  /** The currency of the group's money, or null when it is mixed. */
  currency: string | null;
};

/**
 * One source's purchases split into groups by `keyOf`, each with the usual gap. A group with
 * fewer than `minBuys` purchases is left out: a middle of two says nothing. Unordered: the
 * caller sorts for what it is showing.
 */
export function gapsByGroup(
  samples: ReadonlyArray<BuySample>,
  source: string,
  keyOf: (s: BuySample) => string,
  minBuys = 3,
): GroupGap[] {
  const by = new Map<string, Acc>();
  for (const s of foldRuns(samples)) {
    if (s.source !== source) continue;
    const r = paidRatio(s);
    if (r == null) continue;
    const key = keyOf(s);
    const a = by.get(key) ?? empty();
    add(a, s, r);
    by.set(key, a);
  }
  return [...by]
    .filter(([, a]) => a.ratios.length >= minBuys)
    .map(([key, a]) => {
      const g = summarize(source, a);
      return {
        key,
        n: g.n,
        units: g.units,
        median: g.median,
        low: g.low,
        high: g.high,
        moneyRatio: g.moneyRatio,
        currency: g.currency,
      };
    });
}

export type PeriodGap = {
  period: string;
  n: number;
  units: number;
  median: number;
  moneyRatio: number;
};

/**
 * One source's purchases by quarter, oldest first. A quarter with fewer than `minBuys`
 * purchases is left out.
 */
export function gapsByQuarter(
  samples: ReadonlyArray<BuySample>,
  source: string,
  minBuys = 3,
): PeriodGap[] {
  return gapsByGroup(samples, source, (s) => quarterOf(s.boughtOn), minBuys)
    .sort((x, y) => x.key.localeCompare(y.key))
    .map((g) => ({
      period: g.key,
      n: g.n,
      units: g.units,
      median: g.median,
      moneyRatio: g.moneyRatio,
    }));
}

/**
 * One source's purchases by kind of product (see `calc/product_kind`), the kind with the most
 * purchases first. A kind with fewer than `minBuys` purchases is left out.
 */
export function gapsByKind(
  samples: ReadonlyArray<BuySample>,
  source: string,
  minBuys = 3,
): (GroupGap & { kind: ProductKind; label: string })[] {
  return gapsByGroup(samples, source, (s) => productKind(s.itemName), minBuys)
    .map((g) => ({
      ...g,
      kind: g.key as ProductKind,
      label: PRODUCT_KIND_LABELS[g.key as ProductKind],
    }))
    .sort((x, y) => y.n - x.n || x.label.localeCompare(y.label));
}

export type BuyRow = BuySample & {
  ratio: number;
  /** The ids of the purchases this row stands for: more than one when a run was merged. */
  buyIds: string[];
};

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

/**
 * One-at-a-time purchases of the same product on the same day at the same price read as one
 * row, with their units added up: a run of single-unit buys would otherwise fill a list
 * with copies of one line. The first purchase's id stands for the group.
 */
function mergeRuns(rows: ReadonlyArray<BuyRow>): BuyRow[] {
  const at = new Map<string, number>();
  const out: BuyRow[] = [];
  for (const r of rows) {
    const key = [
      r.itemId,
      dayOf(r.boughtOn),
      r.source,
      Math.round(r.paidUnit),
      Math.round(r.marketUnit),
    ].join("|");
    const i = at.get(key);
    if (i == null) {
      at.set(key, out.length);
      out.push({ ...r, buyIds: [r.buyId] });
    } else {
      out[i].quantity += r.quantity;
      out[i].buyIds.push(r.buyId);
    }
  }
  return out;
}

/**
 * The purchases furthest under and furthest over the price, `k` of each, from one
 * source. A purchase at three times the price or more (or a third of it) is set apart:
 * it is more likely an amount entered wrongly, or a different product, than a deal.
 */
export function extremes(
  samples: ReadonlyArray<BuySample>,
  source: string,
  k = 5,
): { under: BuyRow[]; over: BuyRow[]; suspect: BuyRow[] } {
  const all: BuyRow[] = [];
  for (const s of samples) {
    if (s.source !== source) continue;
    const ratio = paidRatio(s);
    if (ratio != null) all.push({ ...s, ratio, buyIds: [] });
  }
  const rows = mergeRuns(all);
  const isSlip = (r: number) => r >= SLIP_FACTOR || r <= 1 / SLIP_FACTOR;
  const sensible = rows.filter((r) => !isSlip(r.ratio));
  const byRatio = [...sensible].sort((a, b) => a.ratio - b.ratio);
  return {
    under: byRatio.filter((r) => r.ratio < 1).slice(0, k),
    over: byRatio
      .filter((r) => r.ratio > 1)
      .reverse()
      .slice(0, k),
    suspect: rows
      .filter((r) => isSlip(r.ratio))
      .sort((a, b) => b.boughtOn.getTime() - a.boughtOn.getTime()),
  };
}

/** One trade (a purchase or a sale), and the product's price range over the 90 days up to it. */
export type TimingSample = {
  txId: string;
  itemId: string;
  itemName: string;
  tradedOn: Date;
  quantity: number;
  /** The reference price that day, and the lowest and highest in the range. */
  atBuy: number;
  low: number;
  high: number;
  /** Readings in the range. */
  readings: number;
  /** When its set came out (YYYY-MM-DD); null when unknown or not to be trusted. */
  releasedOn: string | null;
  /**
   * The reference price `AFTER_DAYS` days later (or a few days after that); null when the
   * trade is too recent for there to be one yet, or the price has a gap there.
   */
  later: number | null;
};

/**
 * Where the price stood in its range when you bought: 0 is the lowest price of the
 * 90 days before, 1 the highest. Null when the range is too thin or does not move.
 */
export function rangePosition(
  s: Pick<TimingSample, "atBuy" | "low" | "high" | "readings">,
): number | null {
  if (s.readings < MIN_RANGE_READINGS) return null;
  if (!(s.high > s.low)) return null;
  const p = (s.atBuy - s.low) / (s.high - s.low);
  return Math.min(1, Math.max(0, p));
}

export type TimingSummary = {
  n: number;
  /** The middle position, 0 (at the low) to 1 (at the high). */
  median: number;
  /** Shares of purchases made in the lowest, middle and highest third of the range. */
  lowThird: number;
  midThird: number;
  highThird: number;
  /** The share made within a tenth of the range of its low / of its high. */
  nearLow: number;
  nearHigh: number;
  first: Date;
  last: Date;
};

/** How your purchases sit in their ranges, or null with fewer than `MIN_BUYS` to go on. */
export function timingSummary(
  samples: ReadonlyArray<TimingSample>,
): TimingSummary | null {
  const pos: { p: number; at: number }[] = [];
  for (const s of foldTrades(samples)) {
    const p = rangePosition(s);
    if (p != null) pos.push({ p, at: s.tradedOn.getTime() });
  }
  if (pos.length < MIN_BUYS) return null;
  const sorted = pos.map((x) => x.p).sort((a, b) => a - b);
  const share = (pred: (p: number) => boolean) =>
    pos.filter((x) => pred(x.p)).length / pos.length;
  return {
    n: pos.length,
    median: quantile(sorted, 0.5),
    lowThird: share((p) => p < 1 / 3),
    midThird: share((p) => p >= 1 / 3 && p < 2 / 3),
    highThird: share((p) => p >= 2 / 3),
    nearLow: share((p) => p <= 0.1),
    nearHigh: share((p) => p >= 0.9),
    first: new Date(Math.min(...pos.map((x) => x.at))),
    last: new Date(Math.max(...pos.map((x) => x.at))),
  };
}

/** One plain sentence for a median position. */
export function positionText(median: number): string {
  if (median < 0.25) return "mostly near the low of the range";
  if (median < 0.4) return "in the lower part of the range";
  if (median <= 0.6) return "around the middle of the range";
  if (median <= 0.75) return "in the upper part of the range";
  return "mostly near the high of the range";
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Days from the set's release to the purchase (negative: bought before it came out). */
export function ageAtPurchase(
  s: Pick<TimingSample, "tradedOn" | "releasedOn">,
): number | null {
  if (!s.releasedOn) return null;
  const released = Date.parse(`${s.releasedOn}T00:00:00Z`);
  if (!Number.isFinite(released)) return null;
  return Math.floor((s.tradedOn.getTime() - released) / DAY_MS);
}

export type PhaseTiming = {
  phase: Phase;
  label: string;
  n: number;
  /** The middle position in the range, 0 (the low) to 1 (the high). */
  median: number;
  /** The share bought in the highest third of the range. */
  highThird: number;
};

const PHASE_ORDER: ReadonlyArray<Phase> = [
  "upcoming",
  "launch",
  "early",
  "first_year",
  "established",
];

/**
 * Where in its range the price stood, by how old the product was when you bought it.
 * Products tend to cost most around their launch, so this separates "I buy at launch" from
 * "I buy at the top of the market". Bands with fewer than `minBuys` purchases are left
 * out, and so are purchases with no trustworthy release date.
 */
export function timingByPhase(
  samples: ReadonlyArray<TimingSample>,
  minBuys = 3,
): PhaseTiming[] {
  const by = new Map<Phase, number[]>();
  for (const s of foldTrades(samples)) {
    const p = rangePosition(s);
    const age = ageAtPurchase(s);
    if (p == null || age == null) continue;
    const phase = phaseFor(age);
    const list = by.get(phase) ?? [];
    list.push(p);
    by.set(phase, list);
  }
  return PHASE_ORDER.flatMap((phase) => {
    const list = by.get(phase);
    if (!list || list.length < minBuys) return [];
    const sorted = [...list].sort((a, b) => a - b);
    return [
      {
        phase,
        label: PHASE_LABELS[phase],
        n: list.length,
        median: quantile(sorted, 0.5),
        highThird: list.filter((p) => p >= 2 / 3).length / list.length,
      },
    ];
  });
}

/**
 * How the reference price moved over the `AFTER_DAYS` days after the trade: 0.12 is 12% higher,
 * -0.08 is 8% lower. Null when there is no price that far on yet.
 */
export function changeAfter(
  s: Pick<TimingSample, "atBuy" | "later">,
): number | null {
  if (s.later == null || !(s.atBuy > 0) || !(s.later > 0)) return null;
  return s.later / s.atBuy - 1;
}

export type ThirdKey = "low" | "mid" | "high";

export const THIRD_LABELS: Record<ThirdKey, string> = {
  low: "Lowest third of the range",
  mid: "Middle third",
  high: "Highest third of the range",
};

export type Outcome = {
  third: ThirdKey | "all";
  label: string;
  /** Trades with a price `AFTER_DAYS` later to look at. */
  n: number;
  /** The middle change over the following days. */
  median: number;
  /** The share where the price was higher afterwards. */
  higher: number;
};

const thirdOf = (p: number): ThirdKey =>
  p < 1 / 3 ? "low" : p < 2 / 3 ? "mid" : "high";

/**
 * What the price did over the following days, for all the trades and then split by which
 * third of its range it stood in at the time. A band with fewer than `minN` trades that have
 * a later price is left out. The movement is of the product's market price in dollars: it does
 * not depend on exchange rates or on what you paid or got.
 */
export function outcomes(
  samples: ReadonlyArray<TimingSample>,
  minN = 3,
): Outcome[] {
  const all: number[] = [];
  const by: Record<ThirdKey, number[]> = { low: [], mid: [], high: [] };
  for (const s of foldTrades(samples)) {
    const c = changeAfter(s);
    if (c == null) continue;
    all.push(c);
    const p = rangePosition(s);
    if (p != null) by[thirdOf(p)].push(c);
  }
  const make = (
    third: Outcome["third"],
    label: string,
    list: number[],
  ): Outcome[] => {
    if (list.length < minN) return [];
    const sorted = [...list].sort((a, b) => a - b);
    return [
      {
        third,
        label,
        n: list.length,
        median: quantile(sorted, 0.5),
        higher: list.filter((c) => c > 0).length / list.length,
      },
    ];
  };
  return [
    ...make("all", "All of them", all),
    ...make("low", THIRD_LABELS.low, by.low),
    ...make("mid", THIRD_LABELS.mid, by.mid),
    ...make("high", THIRD_LABELS.high, by.high),
  ];
}

/** "+12%", "−8%" or "about the same", for a change like -0.08. */
export function changeText(change: number): string {
  if (!Number.isFinite(change)) return "—";
  const pct = Math.round(Math.abs(change) * 100);
  if (pct === 0) return "about the same";
  return `${change > 0 ? "+" : "−"}${pct}%`;
}

export type ItemPaid = {
  source: string;
  /** Purchases compared. */
  purchases: number;
  /** What you paid over the price: 0.84 is 84%. */
  ratio: number;
};

/**
 * What one item's purchases came to against the market price on the day, for the item's page:
 * TCGplayer's price when it has any comparison, otherwise the source with the most. The ratio is
 * the money-weighted one (what you paid in all over what those units were worth) when the
 * purchases share a currency, else the middle one. Unlike the report there is no minimum count: it
 * says how many purchases it rests on. Null when nothing could be compared.
 */
export function itemPaidVsMarket(
  samples: ReadonlyArray<BuySample>,
): ItemPaid | null {
  const gaps = buyGapsBySource(samples);
  if (gaps.length === 0) return null;
  const g = gaps.find((x) => x.source === "tcgplayer") ?? gaps[0];
  const ratio = Number.isFinite(g.moneyRatio) ? g.moneyRatio : g.median;
  if (!Number.isFinite(ratio)) return null;
  return { source: g.source, purchases: g.n, ratio };
}

/** How many purchases (not rows: a merged run counts each) the rows stand for. */
export function purchaseCount(
  rows: ReadonlyArray<Pick<BuyRow, "buyIds">>,
): number {
  return rows.reduce((n, r) => n + r.buyIds.length, 0);
}

export type TradeRow = {
  /** Stable for the same product and day. */
  key: string;
  itemId: string;
  itemName: string;
  tradedOn: Date;
  /** Units across the trades of that product that day. */
  quantity: number;
  /** How many separate transactions that is. */
  trades: number;
  /** Where in its range the price stood, 0 the low to 1 the high; null when it cannot be placed. */
  position: number | null;
  /** What the price did over the following `AFTER_DAYS` days; null when too recent to know. */
  change: number | null;
};

/**
 * The trades behind the timing figures, newest first, one row per product and day: a run of
 * one-at-a-time trades of one product on one day sees one price, so it is one row with the units
 * added up. At most `limit` rows.
 */
export function tradeRows(
  samples: ReadonlyArray<TimingSample>,
  limit = 15,
): TradeRow[] {
  const at = new Map<string, TradeRow>();
  for (const s of samples) {
    const key = `${s.itemId}|${s.tradedOn.toISOString().slice(0, 10)}`;
    const row = at.get(key);
    if (row) {
      row.quantity += s.quantity;
      row.trades += 1;
    } else {
      at.set(key, {
        key,
        itemId: s.itemId,
        itemName: s.itemName,
        tradedOn: s.tradedOn,
        quantity: s.quantity,
        trades: 1,
        position: rangePosition(s),
        change: changeAfter(s),
      });
    }
  }
  return [...at.values()]
    .sort(
      (a, b) =>
        b.tradedOn.getTime() - a.tradedOn.getTime() ||
        a.itemName.localeCompare(b.itemName),
    )
    .slice(0, limit);
}
