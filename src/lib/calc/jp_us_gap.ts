/**
 * Japan versus US asking prices for the same graded card (pure: no database, no network).
 *
 * A slab linked to SNKRDUNK is priced from SNKRDUNK's lowest ask, and only from it, so
 * the app has no US price for it to compare. A separate, comparison-only lookup of eBay's
 * asking prices fills that in (kept apart from valuation: it never becomes a slab's
 * market price). This module turns the two into a gap per card.
 *
 * The gap is the US ask over the Japan ask: +30% means the US ask is 30% above Japan's.
 * Both are lowest-ask style prices, before shipping to the US, import duty, platform fees
 * and the exchange-rate spread, so the gap is where to look, not what a trade would
 * earn. It is not a recommendation.
 */

import type { EstimateConfidence } from "./price_estimate";
import type { SnkrdunkGradeKey } from "./snkrdunk";

/** Each side must have been read within this many days to be compared. */
export const MAX_AGE_DAYS = 14;
/** Within this much either way, the two are "about the same". */
export const SIMILAR_WITHIN = 0.05;
const DAY_MS = 86_400_000;

/**
 * What a row is: a slab you have an item for (it may be held or not), or a card you
 * are only watching on SNKRDUNK (the watchlist), where "Japan" is the entry's own ask.
 */
export type GapKind = "item" | "watch";

export type GapInput = {
  kind: GapKind;
  /** The item's id, or the watchlist entry's id for a watched card. */
  itemId: string;
  name: string;
  /** Units held now (0 for a slab only being followed, and always for a watched card). */
  held: number;
  /** SNKRDUNK's lowest ask as stored for the item (item currency, converted when read). */
  jp: { cents: number; currency: string; at: Date } | null;
  /** The US comparison: eBay's asking price (item currency, converted when read). */
  us: {
    cents: number;
    currency: string;
    at: Date;
    confidence: EstimateConfidence;
    /** Listings the price was taken from. */
    sampleSize: number;
    /** Listings eBay said matched the search. */
    totalMatching: number;
    query: string;
  } | null;
};

export type GapStatus =
  /** Both prices, recent, in one currency, and the US match is good enough to trust. */
  | "compared"
  /** Both prices, but the US search match is weak (`low` confidence): shown, not counted. */
  | "weak"
  /** No SNKRDUNK ask stored yet. */
  | "no_jp"
  /** No US lookup done yet. */
  | "no_us"
  /** One of the two is older than `MAX_AGE_DAYS`. */
  | "stale"
  /** The two are in different currencies, so they cannot be set side by side. */
  | "mismatch";

export type Verdict = "jp_cheaper" | "us_cheaper" | "similar";

export type GapRow = GapInput & {
  status: GapStatus;
  /** US ask over Japan ask, minus 1: +0.3 = US 30% above. Null unless both prices are usable. */
  gap: number | null;
  verdict: Verdict | null;
};

const ageDays = (d: Date, now: Date) => (now.getTime() - d.getTime()) / DAY_MS;

export function verdictOf(gap: number): Verdict {
  if (gap > SIMILAR_WITHIN) return "jp_cheaper";
  if (gap < -SIMILAR_WITHIN) return "us_cheaper";
  return "similar";
}

/** Set one card's Japan and US prices side by side. */
export function gapRow(input: GapInput, now: Date): GapRow {
  const { jp, us } = input;
  const none = { gap: null, verdict: null } as const;
  if (!jp || !(jp.cents > 0)) return { ...input, status: "no_jp", ...none };
  if (!us || !(us.cents > 0)) return { ...input, status: "no_us", ...none };
  if (jp.currency !== us.currency) {
    return { ...input, status: "mismatch", ...none };
  }
  if (
    ageDays(jp.at, now) > MAX_AGE_DAYS ||
    ageDays(us.at, now) > MAX_AGE_DAYS
  ) {
    return { ...input, status: "stale", ...none };
  }
  const gap = us.cents / jp.cents - 1;
  return {
    ...input,
    status: us.confidence === "low" ? "weak" : "compared",
    gap,
    verdict: verdictOf(gap),
  };
}

const ORDER: Record<GapStatus, number> = {
  compared: 0,
  weak: 1,
  stale: 2,
  no_us: 3,
  mismatch: 4,
  no_jp: 5,
};

/**
 * Every card as a row: the compared ones first, widest gap (US above Japan) at the top,
 * then the rest in order of how close they are to being comparable, held cards first.
 */
export function gapRows(inputs: ReadonlyArray<GapInput>, now: Date): GapRow[] {
  return inputs
    .map((i) => gapRow(i, now))
    .sort(
      (a, b) =>
        ORDER[a.status] - ORDER[b.status] ||
        (b.gap ?? 0) - (a.gap ?? 0) ||
        Number(b.held > 0) - Number(a.held > 0) ||
        a.name.localeCompare(b.name),
    );
}

export type GapSummary = {
  /** Cards with a trustworthy comparison. */
  compared: number;
  /** The middle gap among them; null when none. */
  median: number | null;
  jpCheaper: number;
  usCheaper: number;
  similar: number;
  /** Cards with both prices but a weak US match (not in the figures above). */
  weak: number;
  /** Cards still missing a US lookup, or whose prices are too old to compare. */
  needLookup: number;
};

export function summarize(rows: ReadonlyArray<GapRow>): GapSummary {
  const compared = rows.filter((r) => r.status === "compared");
  const gaps = compared.map((r) => r.gap as number).sort((a, b) => a - b);
  const mid = Math.floor(gaps.length / 2);
  const median =
    gaps.length === 0
      ? null
      : gaps.length % 2
        ? gaps[mid]
        : (gaps[mid - 1] + gaps[mid]) / 2;
  const count = (v: Verdict) => compared.filter((r) => r.verdict === v).length;
  return {
    compared: compared.length,
    median,
    jpCheaper: count("jp_cheaper"),
    usCheaper: count("us_cheaper"),
    similar: count("similar"),
    weak: rows.filter((r) => r.status === "weak").length,
    needLookup: rows.filter((r) => r.status === "no_us" || r.status === "stale")
      .length,
  };
}

/** "+32%" / "−12%" / "0%". */
export function gapText(gap: number): string {
  const pct = Math.round(gap * 100);
  if (pct === 0) return "0%";
  return `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`;
}

/** "US 32% above Japan" / "US 12% below Japan" / "about the same". */
export function gapSentence(gap: number): string {
  const pct = Math.round(Math.abs(gap) * 100);
  if (Math.abs(gap) <= SIMILAR_WITHIN || pct === 0) return "about the same";
  return `US ${pct}% ${gap > 0 ? "above" : "below"} Japan`;
}

export const STATUS_TEXT: Record<GapStatus, string> = {
  compared: "",
  weak: "Weak US match: not counted",
  no_us: "No US price yet",
  no_jp: "No SNKRDUNK ask yet",
  stale: "A price is too old to compare",
  mismatch: "Prices are in different currencies",
};

/**
 * What to search eBay for. A watched card is named by the person ("Charizard ex 201"),
 * and without its grade the search would match raw cards and every other grade. So when
 * the name does not already say who graded it, the grade SNKRDUNK is being asked about
 * is added. Buckets that cover a range ("PSA 8 or under") and "other grader" have no
 * single grade to search for, so the name is used as it is.
 */
const GRADE_SEARCH: Partial<Record<SnkrdunkGradeKey, string>> = {
  psa_10: "PSA 10",
  psa_9: "PSA 9",
  bgs_10_black: "BGS 10 Black Label",
  bgs_10_gold: "BGS 10 Pristine",
  bgs_9_5: "BGS 9.5",
  ars_10_plus: "ARS 10",
  ars_10: "ARS 10",
  ars_9: "ARS 9",
};

export function usSearchName(name: string, grade: string | null): string {
  const text = name.trim();
  if (/\b(psa|bgs|cgc|sgc|ars)\s*\d/i.test(text)) return text;
  const add = grade ? GRADE_SEARCH[grade as SnkrdunkGradeKey] : undefined;
  return add ? `${text} ${add}` : text;
}
