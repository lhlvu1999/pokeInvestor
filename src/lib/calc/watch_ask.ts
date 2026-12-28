/**
 * Watching a card you do not own, on SNKRDUNK (pure: no network, no database).
 *
 * A watch entry keeps its own lowest ask (there is no item to hold prices) and a
 * buy target in the same currency, US dollars, so the two compare directly with no
 * exchange rate. Two rules live here:
 *
 *  - `planAsk`: what to do with a new reading. A reading that jumped a lot from the
 *    last good one is not trusted yet (the same rule as for item prices, see
 *    `price_guard.ts`): a later reading has to agree with it first. This matters more
 *    here than anywhere, because a "reached your target" message sent on one bad
 *    reading is exactly the false alarm the rule exists to prevent.
 *  - `watchStanding`: where the ask stands against the target, today.
 */

import { judgeReading } from "./price_guard";

/** SNKRDUNK shows US dollars; the target of a tracked entry is in this currency too. */
export const ASK_CURRENCY = "USD";

/** An ask this old is not used to say "reached your target": it may no longer be there. */
export const ASK_MAX_AGE_DAYS = 3;
const DAY_MS = 86_400_000;

/** What an entry remembers about its ask. */
export type AskState = {
  askCents: number | null;
  askCurrency: string | null;
  askAt: Date | null;
  lowCents: number | null;
  lowAt: Date | null;
  holdCents: number | null;
  holdFirstSeenAt: Date | null;
};

export const NO_ASK: AskState = {
  askCents: null,
  askCurrency: null,
  askAt: null,
  lowCents: null,
  lowAt: null,
  holdCents: null,
  holdFirstSeenAt: null,
};

export type AskPlan =
  | {
      kind: "stored";
      next: AskState;
      /** A held ask that this reading confirmed (the move was real). */
      confirmedHold: boolean;
    }
  | {
      kind: "held";
      next: AskState;
      /** New ask over the last good one: 0.5 = halved. */
      ratio: number;
      baselineCents: number;
    };

/** Decide what a new ask reading does to the entry's remembered state. */
export function planAsk(
  state: AskState,
  reading: { cents: number; currency: string; at: Date },
): AskPlan {
  const baseline =
    state.askCents != null && state.askCurrency != null && state.askAt != null
      ? { cents: state.askCents, currency: state.askCurrency, at: state.askAt }
      : null;
  const pending =
    state.holdCents != null && state.holdFirstSeenAt != null
      ? {
          id: "hold",
          cents: state.holdCents,
          currency: reading.currency,
          firstSeenAt: state.holdFirstSeenAt,
        }
      : null;

  const decision = judgeReading(
    {
      itemId: "watch",
      source: "snkrdunk",
      cents: reading.cents,
      currency: reading.currency,
      at: reading.at,
    },
    baseline,
    pending,
  );

  if (decision.action === "hold") {
    return {
      kind: "held",
      ratio: decision.ratio,
      baselineCents: decision.baselineCents,
      next: {
        ...state,
        holdCents: reading.cents,
        holdFirstSeenAt: decision.firstSeenAt,
      },
    };
  }

  const newLow =
    state.lowCents == null ||
    reading.cents < state.lowCents ||
    state.askCurrency !== reading.currency;
  return {
    kind: "stored",
    confirmedHold: decision.resolve?.status === "confirmed",
    next: {
      askCents: reading.cents,
      askCurrency: reading.currency,
      askAt: reading.at,
      lowCents: newLow ? reading.cents : state.lowCents,
      lowAt: newLow ? reading.at : state.lowAt,
      holdCents: null,
      holdFirstSeenAt: null,
    },
  };
}

export type Standing =
  /** No buy target set: the ask is shown, nothing is compared. */
  | { state: "no_target" }
  /** There is no usable ask: none read yet, or the target is in another currency. */
  | { state: "no_ask" }
  /** The ask is older than `ASK_MAX_AGE_DAYS`, so it says nothing about today. */
  | { state: "stale"; ageDays: number }
  /** The ask is at or below the target; `belowBy` 0.1 = 10% below it. */
  | { state: "reached"; belowBy: number }
  /** The ask is above the target; `aboveBy` 0.1 = 10% above it. */
  | { state: "above"; aboveBy: number };

/** Where the ask stands against the buy target. */
export function watchStanding(input: {
  targetCents: number | null;
  targetCurrency: string;
  askCents: number | null;
  askCurrency: string | null;
  askAt: Date | null;
  now: Date;
}): Standing {
  const { targetCents, targetCurrency, askCents, askCurrency, askAt, now } =
    input;
  if (targetCents == null || !(targetCents > 0)) return { state: "no_target" };
  if (
    askCents == null ||
    askAt == null ||
    askCurrency == null ||
    askCurrency !== targetCurrency
  ) {
    return { state: "no_ask" };
  }
  const ageDays = Math.max(0, (now.getTime() - askAt.getTime()) / DAY_MS);
  if (ageDays > ASK_MAX_AGE_DAYS) {
    return { state: "stale", ageDays: Math.floor(ageDays) };
  }
  if (askCents <= targetCents) {
    return {
      state: "reached",
      belowBy: (targetCents - askCents) / targetCents,
    };
  }
  return { state: "above", aboveBy: (askCents - targetCents) / targetCents };
}

/** "right at your target" / "12% below your target" / "30% above your target". */
export function standingText(s: Standing): string | null {
  if (s.state === "reached") {
    const pct = Math.round(s.belowBy * 100);
    return pct === 0 ? "right at your target" : `${pct}% below your target`;
  }
  if (s.state === "above") {
    const pct = Math.max(1, Math.round(s.aboveBy * 100));
    return `${pct}% above your target`;
  }
  return null;
}

/** The outcome of reading one watched card's ask. */
export type WatchReadStatus =
  | "saved"
  | "held"
  | "out_of_stock"
  | "error"
  | "cooldown";

/** What a pass over the watched cards did, in counts: for a scheduler's log. */
export function summarizeWatchRun(run: {
  outcomes: ReadonlyArray<{ status: WatchReadStatus }>;
  skippedForTime: number;
}): {
  read: number;
  held: number;
  outOfStock: number;
  errors: number;
  cooldown: number;
  skippedForTime: number;
} {
  const count = (s: WatchReadStatus) =>
    run.outcomes.filter((o) => o.status === s).length;
  return {
    // A held ask was still read; it is just not trusted yet.
    read: count("saved") + count("held"),
    held: count("held"),
    outOfStock: count("out_of_stock"),
    errors: count("error"),
    cooldown: count("cooldown"),
    skippedForTime: run.skippedForTime,
  };
}

/* ------------------------------------------------------------------ */
/* Where a watched card or product gets its price                      */
/* ------------------------------------------------------------------ */

/** The fields of a watchlist entry that say where its own price comes from. */
export type WatchPriceFields = {
  /** Tracked on SNKRDUNK: the price is the ask kept on the entry. */
  snkrdunkId: string | null;
  askCents: number | null;
  askCurrency: string | null;
  askAt: Date | null;
  /** Followed in the catalogue: the price is TCGplayer's market price, kept daily. */
  catalogProductId: number | null;
  catalogMarketCents: number | null;
  /** The day that catalogue price is for. */
  catalogDay: Date | null;
};

export type WatchPrice = {
  source: "snkrdunk" | "catalogue";
  cents: number;
  currency: string;
  at: Date;
};

/**
 * The price an entry follows by itself (not through an item): SNKRDUNK's ask for a card
 * tracked there, else TCGplayer's market price for a product followed in the catalogue.
 * Null when it follows neither, or has no price yet. Both are in US dollars.
 */
export function watchPriceOf(e: WatchPriceFields): WatchPrice | null {
  if (e.snkrdunkId != null) {
    return e.askCents != null && e.askCurrency != null && e.askAt != null
      ? { source: "snkrdunk", cents: e.askCents, currency: e.askCurrency, at: e.askAt }
      : null;
  }
  if (e.catalogProductId != null) {
    return e.catalogMarketCents != null && e.catalogMarketCents > 0 && e.catalogDay != null
      ? {
          source: "catalogue",
          cents: e.catalogMarketCents,
          currency: ASK_CURRENCY,
          at: e.catalogDay,
        }
      : null;
  }
  return null;
}

/** True when the entry follows a price of its own (SNKRDUNK or the catalogue). */
export const followsOwnPrice = (e: Pick<WatchPriceFields, "snkrdunkId" | "catalogProductId">) =>
  e.snkrdunkId != null || e.catalogProductId != null;

/**
 * Where an entry's own price stands against its buy target, or null when it follows no
 * price of its own (an entry linked to an item is judged elsewhere).
 */
export function entryStanding(
  e: WatchPriceFields & { targetBuyPriceCents: number | null; currency: string },
  now: Date,
): Standing | null {
  if (!followsOwnPrice(e)) return null;
  const price = watchPriceOf(e);
  return watchStanding({
    targetCents: e.targetBuyPriceCents,
    targetCurrency: e.currency,
    askCents: price?.cents ?? null,
    askCurrency: price?.currency ?? null,
    askAt: price?.at ?? null,
    now,
  });
}
