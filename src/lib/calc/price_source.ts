/**
 * Prices from different places are not the same measurement (pure: no network, no database).
 *
 * An item's market price can come from eBay (a low percentile of asking prices), TCGplayer
 * (its market price), SNKRDUNK (the lowest ask), PriceCharting, or a number you typed. When
 * an item's price starts coming from a different place, the new number can sit far from the
 * old one without anything having happened in the market: a slab priced from eBay for
 * months and from SNKRDUNK today can "fall 50%" overnight just because the method changed.
 *
 * So a change measured across two sources is kept apart from a change within one source.
 * This file holds the small shared pieces: how to name a source, and how to keep only the
 * part of a price history that is comparable with its latest price.
 */

const LABELS: Record<string, string> = {
  ebay: "eBay",
  tcgplayer: "TCGplayer",
  snkrdunk: "SNKRDUNK",
  snkrdunk_sold: "a SNKRDUNK sale",
  pricecharting: "PriceCharting",
  manual: "a typed price",
};

/** How a price source reads in a sentence; an unknown source is shown as it is stored. */
export function sourceLabel(source: string): string {
  return LABELS[source] ?? source;
}

/** "eBay → TCGplayer". */
export function switchLabel(from: string, to: string): string {
  return `${sourceLabel(from)} → ${sourceLabel(to)}`;
}

/**
 * The prices that were measured the way the latest one is: the series cut down to the
 * points from the latest point's source. A series with no source recorded on its latest
 * point is returned whole (nothing is known, so nothing is cut).
 */
export function sameSourceHistory<
  T extends { fetchedAt: Date; source?: string },
>(history: ReadonlyArray<T>): T[] {
  let latest: T | null = null;
  for (const p of history) {
    if (!latest || p.fetchedAt.getTime() > latest.fetchedAt.getTime()) latest = p;
  }
  if (!latest || latest.source == null) return [...history];
  const source = latest.source;
  return history.filter((p) => p.source === source);
}

export type SourceSwitch = {
  /** When the first price from the new source was taken. */
  at: Date;
  from: string;
  to: string;
  /** The last price from the old source, and the first from the new one. */
  fromCents: number;
  toCents: number;
};

/**
 * The most recent time a series changed source, or null if it never did (or no source is
 * recorded). Only the neighbouring pair is looked at: the last price from the old source
 * and the first from the new one.
 */
export function lastSourceSwitch(
  history: ReadonlyArray<{ fetchedAt: Date; priceCents: number; source?: string }>,
): SourceSwitch | null {
  const sorted = [...history].sort(
    (a, b) => a.fetchedAt.getTime() - b.fetchedAt.getTime(),
  );
  for (let i = sorted.length - 1; i > 0; i--) {
    const prev = sorted[i - 1];
    const cur = sorted[i];
    if (prev.source != null && cur.source != null && prev.source !== cur.source) {
      return {
        at: cur.fetchedAt,
        from: prev.source,
        to: cur.source,
        fromCents: prev.priceCents,
        toCents: cur.priceCents,
      };
    }
  }
  return null;
}
