/**
 * Why an item's price is not updating (pure: no network, no database).
 *
 * The daily refresh already knows, item by item, why it did not give one a price: eBay
 * found too few comparable listings, the estimate was too uncertain to keep, an error.
 * That went into a summary nobody saw and was lost, so an item could sit on an 84-day-old
 * price with no hint of what was wrong or what to do. The last failure is kept on the item
 * and shown wherever its stale price is.
 */


const MAX_NOTE = 300;

export type ProblemOutcome = {
  status: "saved" | "skipped" | "no_data" | "error" | "cooldown" | "held";
  message?: string;
  confidence?: "high" | "medium" | "low";
  sampleSize?: number;
};

export type ProblemUpdate =
  | { kind: "set"; note: string }
  /** Nothing to record: the refresh did not try, or it worked. */
  | { kind: "none" };

const clip = (s: string) =>
  s.length <= MAX_NOTE ? s : `${s.slice(0, MAX_NOTE - 1).trimEnd()}…`;

/** What a refresh result says about the item: a reason to keep, or nothing. */
export function problemUpdate(o: ProblemOutcome): ProblemUpdate {
  switch (o.status) {
    case "no_data":
    case "error": {
      const message = o.message?.trim();
      return {
        kind: "set",
        note: clip(
          message ||
            (o.status === "no_data"
              ? "Not enough comparable listings to price this item."
              : "The price could not be read."),
        ),
      };
    }
    case "skipped": {
      const n = o.sampleSize != null ? ` (${o.sampleSize} matching listing${o.sampleSize === 1 ? "" : "s"})` : "";
      return {
        kind: "set",
        note: `The eBay estimate was too uncertain to keep${o.confidence ? `: ${o.confidence} confidence` : ""}${n}. Set a price by hand, or give the item a better eBay search.`,
      };
    }
    // Saved or held: the item has a (new) price, so there is no problem to record.
    // Cooldown: the refresh did not try, so what it knew before still stands.
    default:
      return { kind: "none" };
  }
}

/**
 * The problem to show for an item, or null. It counts only while nothing has been stored
 * since the failed attempt: a price that arrived later (a manual one, a SNKRDUNK read, the
 * next good refresh) makes it moot without anything having to clear it.
 */
export function activeProblem(
  note: string | null | undefined,
  at: Date | null | undefined,
  latestPriceAt: Date | null | undefined,
): { note: string; at: Date } | null {
  if (!note || !at) return null;
  if (latestPriceAt && latestPriceAt.getTime() >= at.getTime()) return null;
  return { note, at };
}

