"use server";

/**
 * Server actions for watch entries that track a card on SNKRDUNK: find the card,
 * link it, change the target, read the ask now, stop tracking. The reading itself
 * is `watch_asks.ts`; the rules for what gets stored are `calc/watch_ask.ts`.
 */

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { watchlistItems, type WatchlistItem } from "@/db/schema";
import { parseAmountLoose } from "@/lib/currency";
import {
  DEFAULT_SNKRDUNK_GRADE,
  isSnkrdunkGrade,
  parseProductRef,
  scoreCandidate,
  searchKeywordFor,
  type MatchConfidence,
  type SnkrdunkCandidate,
} from "@/lib/calc/snkrdunk";
import { ASK_CURRENCY } from "@/lib/calc/watch_ask";
import { SnkrdunkError, searchCards } from "@/lib/snkrdunk";
import type { ActionResult } from "./items";
import {
  findTrackedDuplicate,
  refreshWatchAsks,
  type WatchAskOutcome,
} from "./watch_asks";

export type WatchSuggestion = SnkrdunkCandidate & {
  confidence: MatchConfidence;
  /** Whether the card number in the search text appears in the title (null: no number). */
  numberMatch: boolean | null;
};

const RANK: Record<MatchConfidence, number> = {
  strong: 0,
  likely: 1,
  check: 2,
};

const searchSchema = z
  .string()
  .trim()
  .min(1, "Type a card name first.")
  .max(200);

/**
 * Suggest SNKRDUNK cards for what you typed (a name and number, e.g. "Charizard ex
 * 201"). Read-only: nothing is saved, you pick one. One search request per call.
 */
export async function suggestSnkrdunkForWatch(
  text: string,
): Promise<ActionResult<{ keyword: string; suggestions: WatchSuggestion[] }>> {
  const parsed = searchSchema.safeParse(text);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid" };
  }
  const keyword = searchKeywordFor(parsed.data);
  if (keyword === "") {
    return { ok: false, error: "Type the card's name to search for." };
  }
  let found: SnkrdunkCandidate[];
  try {
    found = await searchCards(keyword);
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof SnkrdunkError ? err.message : "SNKRDUNK search failed",
    };
  }
  const suggestions = found
    .map((c) => {
      const { confidence, numberMatch } = scoreCandidate(keyword, c.title);
      return { ...c, confidence, numberMatch };
    })
    .sort((a, b) => RANK[a.confidence] - RANK[b.confidence]);
  return { ok: true, data: { keyword, suggestions } };
}

export type TrackResult = {
  entry: WatchlistItem;
  /** What the first read of the ask came to. */
  read: WatchAskOutcome | null;
};

async function loadEntry(id: string): Promise<WatchlistItem | null> {
  const [row] = await db
    .select()
    .from(watchlistItems)
    .where(eq(watchlistItems.id, id))
    .limit(1);
  return row ?? null;
}

const trackSchema = z.object({
  entryId: z.string().uuid(),
  ref: z
    .string()
    .trim()
    .min(1, "Paste the card page address or pick a result."),
  grade: z.string().trim(),
  /** US dollars, shorthand allowed ("120", "1.5k"). Blank removes the target. */
  targetBuyPrice: z.string().trim(),
});

export type TrackInput = z.input<typeof trackSchema>;

/**
 * Point an entry at a SNKRDUNK card and grade, set its target (in US dollars), and
 * read the ask now. Linking a different card starts the ask history over; changing
 * only the target or re-saving the same card keeps it.
 */
export async function trackOnSnkrdunk(
  input: TrackInput,
): Promise<ActionResult<TrackResult>> {
  const parsed = trackSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid" };
  }
  const { entryId, ref, targetBuyPrice } = parsed.data;
  const id = parseProductRef(ref);
  if (!id) {
    return {
      ok: false,
      error:
        "Paste the SNKRDUNK card page address (…/trading-cards/12345) or just its number.",
    };
  }
  const grade =
    parsed.data.grade === "" ? DEFAULT_SNKRDUNK_GRADE : parsed.data.grade;
  if (!isSnkrdunkGrade(grade)) return { ok: false, error: "Unknown grade." };

  const entry = await loadEntry(entryId);
  if (!entry) return { ok: false, error: "Not found" };
  if (entry.hitAt)
    return { ok: false, error: "This entry is already marked as bought." };

  const dup = await findTrackedDuplicate(id, grade, entryId);
  if (dup)
    return {
      ok: false,
      error: `Already watching this card and grade: "${dup}".`,
    };

  let targetCents: number | null = null;
  if (targetBuyPrice !== "") {
    try {
      targetCents = parseAmountLoose(targetBuyPrice, ASK_CURRENCY);
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Invalid target price",
      };
    }
    if (targetCents <= 0)
      return { ok: false, error: "Target price must be positive." };
  }

  const sameCard = entry.snkrdunkId === id && entry.snkrdunkGrade === grade;
  const targetChanged =
    entry.currency !== ASK_CURRENCY ||
    entry.targetBuyPriceCents !== targetCents;
  await db
    .update(watchlistItems)
    .set({
      snkrdunkId: id,
      snkrdunkGrade: grade,
      currency: ASK_CURRENCY,
      targetBuyPriceCents: targetCents,
      // A new target alerts afresh; so does a new card.
      ...(targetChanged || !sameCard ? { targetAlertedAt: null } : {}),
      ...(sameCard
        ? {}
        : {
            snkrdunkTitle: null,
            askCents: null,
            askCurrency: null,
            askAt: null,
            askLowCents: null,
            askLowAt: null,
            askHoldCents: null,
            askHoldFirstSeenAt: null,
            askCheckedAt: null,
            askMessage: null,
          }),
    })
    .where(eq(watchlistItems.id, entryId));

  const run = await refreshWatchAsks({ ids: [entryId], force: true });
  revalidatePath("/watchlist");
  revalidatePath("/");
  const fresh = (await loadEntry(entryId)) ?? entry;
  return { ok: true, data: { entry: fresh, read: run.outcomes[0] ?? null } };
}

/** Read the ask of one tracked entry now (ignores the cooldown). */
export async function refreshWatchAskNow(
  entryId: string,
): Promise<ActionResult<WatchAskOutcome>> {
  if (!z.string().uuid().safeParse(entryId).success) {
    return { ok: false, error: "Not found" };
  }
  const entry = await loadEntry(entryId);
  if (!entry) return { ok: false, error: "Not found" };
  if (!entry.snkrdunkId)
    return { ok: false, error: "This entry is not tracked on SNKRDUNK." };
  const run = await refreshWatchAsks({ ids: [entryId], force: true });
  revalidatePath("/watchlist");
  revalidatePath("/");
  const outcome = run.outcomes[0];
  if (!outcome) return { ok: false, error: "Nothing to read." };
  return { ok: true, data: outcome };
}

/**
 * Stop tracking on SNKRDUNK: the link and everything read from it is cleared. The
 * target stays as you set it (in US dollars).
 */
export async function stopTrackingOnSnkrdunk(
  entryId: string,
): Promise<ActionResult<WatchlistItem>> {
  const [updated] = await db
    .update(watchlistItems)
    .set({
      snkrdunkId: null,
      snkrdunkGrade: null,
      snkrdunkTitle: null,
      askCents: null,
      askCurrency: null,
      askAt: null,
      askLowCents: null,
      askLowAt: null,
      askHoldCents: null,
      askHoldFirstSeenAt: null,
      askCheckedAt: null,
      askMessage: null,
      targetAlertedAt: null,
    })
    .where(eq(watchlistItems.id, entryId))
    .returning();
  if (!updated) return { ok: false, error: "Not found" };
  revalidatePath("/watchlist");
  revalidatePath("/");
  return { ok: true, data: updated };
}
