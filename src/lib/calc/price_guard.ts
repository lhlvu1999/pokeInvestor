/**
 * The price outlier guard (pure: no database).
 *
 * Prices come from scraped or estimated sources, and one bad parse, a thin listing
 * or a mismatched search can swing a price (and the whole portfolio value) by a lot.
 * So an automated reading that is very different from the last reading from the
 * SAME source is held for review instead of being stored. Sources are compared with
 * themselves, not with each other: SNKRDUNK (a Japanese asking price) and TCGplayer
 * (a US market price) legitimately differ.
 *
 *  - A reading that moved by 1.5x or more (up 50%, or down a third) is held.
 *  - If the next reading from that source agrees with the held one (within 15%, at
 *    least half an hour later), the move is real: it is stored and the hold closes.
 *  - If the next reading is back near the old price, it was a blip: it is stored and
 *    the hold is dismissed.
 *  - You can also approve or reject a held price yourself.
 *
 * Typed-in prices are never held: you know what you meant.
 */

import { formatAmount } from "@/lib/currency";

/** Sources read by a program. `manual` and `snkrdunk_sold` are typed in. */
export const GUARDED_SOURCES = [
  "tcgplayer",
  "ebay",
  "pricecharting",
  "snkrdunk",
] as const;
export type GuardedSource = (typeof GUARDED_SOURCES)[number];

export function isGuardedSource(source: string): source is GuardedSource {
  return (GUARDED_SOURCES as readonly string[]).includes(source);
}

const MINUTE_MS = 60_000;
const DAY_MS = 86_400_000;

/** Held when the new price is this many times the last one, or its inverse. */
export const HOLD_RATIO = 1.5;
/** Two readings this close agree with each other. */
export const CONFIRM_RATIO = 1.15;
/** The earlier reading is not trusted to judge a new one after this long. */
export const BASELINE_MAX_AGE_MS = 14 * DAY_MS;
/** A second reading counts as a separate look only if it is this much later. */
export const CONFIRM_MIN_GAP_MS = 30 * MINUTE_MS;

/** A price read from a source, about to be stored. */
export type Reading = {
  itemId: string;
  source: string;
  /** Minor units of `currency`. */
  cents: number;
  currency: string;
  at: Date;
};

/** The last stored price from the same source. */
export type Baseline = { cents: number; currency: string; at: Date };

/** A held price still waiting for a decision. */
export type PendingHold = {
  id: string;
  cents: number;
  currency: string;
  firstSeenAt: Date;
};

/** How far apart two prices are, as a factor of at least 1 (Infinity if either is not positive). */
export function spread(a: number, b: number): number {
  if (!(a > 0) || !(b > 0)) return Infinity;
  return a >= b ? a / b : b / a;
}

export type Decision =
  | {
      action: "accept";
      /** A hold this reading settles, and how. */
      resolve: { id: string; status: "confirmed" | "dismissed" } | null;
    }
  | {
      action: "hold";
      /** New price over the old one: 2 = doubled, 0.5 = halved. */
      ratio: number;
      baselineCents: number;
      /** When this price was first seen (kept from the hold it repeats). */
      firstSeenAt: Date;
    };

/** Decide what to do with one reading. */
export function judgeReading(
  reading: Reading,
  baseline: Baseline | null,
  pending: PendingHold | null,
): Decision {
  const settle = (status: "confirmed" | "dismissed") => ({
    action: "accept" as const,
    resolve: pending ? { id: pending.id, status } : null,
  });

  if (!isGuardedSource(reading.source))
    return { action: "accept", resolve: null };

  // Nothing comparable: a first reading from this source, another currency, or an old
  // one. Accept it; it becomes the baseline for the next.
  const age = baseline
    ? reading.at.getTime() - baseline.at.getTime()
    : Infinity;
  if (
    !baseline ||
    !(baseline.cents > 0) ||
    baseline.currency !== reading.currency ||
    age > BASELINE_MAX_AGE_MS
  ) {
    return settle("dismissed");
  }

  if (spread(reading.cents, baseline.cents) < HOLD_RATIO)
    return settle("dismissed");

  // A big move. A hold for the same price from an earlier look makes it real.
  if (
    pending &&
    pending.currency === reading.currency &&
    spread(reading.cents, pending.cents) <= CONFIRM_RATIO
  ) {
    if (
      reading.at.getTime() - pending.firstSeenAt.getTime() >=
      CONFIRM_MIN_GAP_MS
    ) {
      return settle("confirmed");
    }
    return {
      action: "hold",
      ratio: reading.cents / baseline.cents,
      baselineCents: baseline.cents,
      firstSeenAt: pending.firstSeenAt,
    };
  }
  return {
    action: "hold",
    ratio: reading.cents / baseline.cents,
    baselineCents: baseline.cents,
    firstSeenAt: reading.at,
  };
}

export type HoldToSave = {
  itemId: string;
  source: string;
  cents: number;
  currency: string;
  baselineCents: number;
  firstSeenAt: Date;
  lastSeenAt: Date;
};

export type WriteOutcome =
  | { status: "saved" }
  | { status: "held"; heldCents: number; baselineCents: number; ratio: number };

export type WritePlan = {
  /** Readings to store as prices. */
  accept: Reading[];
  /** Held prices to create or refresh (one per item and source). */
  holds: HoldToSave[];
  /** Holds these readings settled. */
  resolves: { id: string; status: "confirmed" | "dismissed" }[];
  /** One per reading, in the order given. */
  outcomes: WriteOutcome[];
};

export const writeKey = (itemId: string, source: string) =>
  `${itemId}|${source}`;

/** What to do with a batch of readings, given the last price and any hold for each. */
export function planWrites(
  readings: ReadonlyArray<Reading>,
  baselines: ReadonlyMap<string, Baseline>,
  pendings: ReadonlyMap<string, PendingHold>,
): WritePlan {
  const accept: Reading[] = [];
  const holdsByKey = new Map<string, HoldToSave>();
  const resolves = new Map<string, "confirmed" | "dismissed">();
  const outcomes: WriteOutcome[] = [];

  for (const r of readings) {
    const key = writeKey(r.itemId, r.source);
    const d = judgeReading(
      r,
      baselines.get(key) ?? null,
      pendings.get(key) ?? null,
    );
    if (d.action === "accept") {
      accept.push(r);
      if (d.resolve) resolves.set(d.resolve.id, d.resolve.status);
      outcomes.push({ status: "saved" });
    } else {
      holdsByKey.set(key, {
        itemId: r.itemId,
        source: r.source,
        cents: r.cents,
        currency: r.currency,
        baselineCents: d.baselineCents,
        firstSeenAt: d.firstSeenAt,
        lastSeenAt: r.at,
      });
      outcomes.push({
        status: "held",
        heldCents: r.cents,
        baselineCents: d.baselineCents,
        ratio: d.ratio,
      });
    }
  }
  return {
    accept,
    holds: [...holdsByKey.values()],
    resolves: [...resolves].map(([id, status]) => ({ id, status })),
    outcomes,
  };
}

/** "+85%" or "−40%": how far a price moved, for people. */
export function formatMove(ratio: number): string {
  const pct = Math.round((ratio - 1) * 100);
  if (pct === 0) return "0%";
  return `${pct > 0 ? "+" : "−"}${Math.abs(pct)}%`;
}

const SOURCE_LABELS: Record<string, string> = {
  tcgplayer: "TCGplayer",
  ebay: "eBay",
  pricecharting: "PriceCharting",
  snkrdunk: "SNKRDUNK",
};

/** The name of a price source for people ("eBay", "SNKRDUNK"). */
export function sourceLabel(source: string): string {
  return SOURCE_LABELS[source] ?? source;
}

/** One line saying what was held and why, e.g. for a refresh result. */
export function describeHold(
  source: string,
  currency: string,
  held: { heldCents: number; baselineCents: number; ratio: number },
): string {
  return (
    `Held for review: ${sourceLabel(source)} price ${formatAmount(held.heldCents, currency)} ` +
    `is ${formatMove(held.ratio)} from its last price ${formatAmount(held.baselineCents, currency)}.`
  );
}
