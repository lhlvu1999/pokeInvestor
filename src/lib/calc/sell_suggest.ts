/**
 * Ready-made sell targets (pure: no network, no database).
 *
 * A sell target is a price you name; the daily check tells you when the market price
 * reaches it. Starting from an empty box is the hard part (nobody has set one on any of
 * 135 items), so the item page offers anchors taken from facts about the item: what it
 * cost you, the highest price it has had lately, and a step above today's price. They only
 * fill the box. They describe the numbers; none of them is advice about where to sell.
 *
 * Only prices still ahead of the market are offered: a target at or below today's price
 * would be "reached" at once. Candidates are tried in a fixed order of preference, and a
 * later one within 2% of an earlier one is left out, so the chips are not near-copies.
 */

export type SellSuggestion = {
  key: "cost25" | "cost50" | "high" | "above10" | "above25";
  label: string;
  /** In minor units of the item's currency. */
  cents: number;
};

/** A target must be at least this far above today's price to be offered. */
const MIN_RISE = 0.02;
/** Two suggestions closer than this to each other count as the same one. */
const SAME_WITHIN = 0.02;
/** The recent high needs at least this many readings to mean anything. */
const MIN_READINGS = 7;
/** How far back "recent" reaches, from the latest reading. */
export const HIGH_WINDOW_DAYS = 90;
const DAY_MS = 86_400_000;

/** Round to three significant digits: 2,625,000 stays, 2,631,457 becomes 2,630,000. */
export function roundSig3(cents: number): number {
  if (!Number.isFinite(cents) || cents <= 0) return 0;
  const digits = Math.floor(Math.log10(cents)) + 1;
  const step = 10 ** Math.max(0, digits - 3);
  return Math.round(cents / step) * step;
}

export type PriceReading = {
  fetchedAt: Date;
  priceCents: number;
  source?: string;
};

/**
 * The highest price among the readings from the latest reading's source over the last
 * `HIGH_WINDOW_DAYS`, with how many days they span; null with too few readings. Prices from
 * another source are left out: a different method is not the same market.
 */
export function recentHigh(
  history: ReadonlyArray<PriceReading>,
): { cents: number; spanDays: number } | null {
  if (history.length === 0) return null;
  let latest = history[0];
  for (const p of history)
    if (p.fetchedAt.getTime() > latest.fetchedAt.getTime()) latest = p;
  const cutoff = latest.fetchedAt.getTime() - HIGH_WINDOW_DAYS * DAY_MS;
  const usable = history.filter(
    (p) =>
      p.priceCents > 0 &&
      p.fetchedAt.getTime() >= cutoff &&
      (latest.source == null || p.source === latest.source),
  );
  if (usable.length < MIN_READINGS) return null;
  const first = Math.min(...usable.map((p) => p.fetchedAt.getTime()));
  return {
    cents: Math.max(...usable.map((p) => p.priceCents)),
    spanDays: Math.max(
      1,
      Math.round((latest.fetchedAt.getTime() - first) / DAY_MS),
    ),
  };
}

export function suggestSellTargets(input: {
  /** What a held unit cost you on average; null or 0 when you hold none. */
  avgCostCents: number | null;
  marketCents: number | null;
  history?: ReadonlyArray<PriceReading>;
}): SellSuggestion[] {
  const { avgCostCents, marketCents, history = [] } = input;
  if (marketCents == null || !(marketCents > 0)) return [];

  const candidates: SellSuggestion[] = [];
  if (avgCostCents != null && avgCostCents > 0) {
    candidates.push({
      key: "cost25",
      label: "Cost +25%",
      cents: roundSig3(avgCostCents * 1.25),
    });
    candidates.push({
      key: "cost50",
      label: "Cost +50%",
      cents: roundSig3(avgCostCents * 1.5),
    });
  }
  const high = recentHigh(history);
  if (high) {
    candidates.push({
      key: "high",
      label: `${high.spanDays}-day high`,
      cents: roundSig3(high.cents),
    });
  }
  candidates.push({
    key: "above10",
    label: "10% above now",
    cents: roundSig3(marketCents * 1.1),
  });
  candidates.push({
    key: "above25",
    label: "25% above now",
    cents: roundSig3(marketCents * 1.25),
  });

  const kept: SellSuggestion[] = [];
  for (const c of candidates) {
    if (c.cents < marketCents * (1 + MIN_RISE)) continue;
    if (kept.some((k) => Math.abs(c.cents - k.cents) / k.cents <= SAME_WITHIN))
      continue;
    kept.push(c);
  }
  return kept.sort((a, b) => a.cents - b.cents);
}
