"use server";

import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { items } from "@/db/schema";
import {
  scoreCandidate,
  searchKeywordFor,
  type MatchConfidence,
  type SnkrdunkCandidate,
} from "@/lib/calc/snkrdunk";
import { SnkrdunkError, searchCards } from "@/lib/snkrdunk";
import type { ActionResult } from "./items";

export type SnkrdunkSuggestion = SnkrdunkCandidate & {
  confidence: MatchConfidence;
  /** Whether the card number in the slab's name appears in the title (null: no number). */
  numberMatch: boolean | null;
};

const RANK: Record<MatchConfidence, number> = {
  strong: 0,
  likely: 1,
  check: 2,
};

/**
 * Suggest SNKRDUNK cards for a slab, from its name. Read-only: nothing is saved or
 * linked, the person picks one. One search request per call.
 */
export async function suggestSnkrdunkCards(
  itemId: string,
): Promise<
  ActionResult<{ keyword: string; suggestions: SnkrdunkSuggestion[] }>
> {
  const [item] = await db
    .select({ name: items.name })
    .from(items)
    .where(eq(items.id, itemId))
    .limit(1);
  if (!item) return { ok: false, error: "Item not found" };

  const keyword = searchKeywordFor(item.name);
  if (keyword === "")
    return { ok: false, error: "The name has no card name to search for." };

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
    // Best-fitting first; ties keep the search's own ranking (sort is stable).
    .sort((a, b) => RANK[a.confidence] - RANK[b.confidence]);
  return { ok: true, data: { keyword, suggestions } };
}
