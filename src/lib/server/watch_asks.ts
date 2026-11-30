/**
 * Reading the SNKRDUNK ask for watch entries that track a card you do not own.
 *
 * A plain module, not "use server": it is called by the actions in
 * `watch_snkrdunk_actions.ts`, by `addWatchlistItem`, and by the scheduled refresh,
 * and must not be reachable from a browser on its own. Every request goes through
 * the polite queue in `lib/snkrdunk.ts` (one at a time, spaced out, honest
 * User-Agent, one fixed product path), so many entries are never a burst.
 *
 * What is stored, and when, is decided by the pure rules in `calc/watch_ask.ts`.
 */

import { and, asc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm";
import { db } from "@/db/client";
import { watchlistItems, type WatchlistItem } from "@/db/schema";
import { formatAmount } from "@/lib/currency";
import { formatMove } from "@/lib/calc/price_guard";
import {
  DEFAULT_SNKRDUNK_GRADE,
  isSnkrdunkGrade,
  type SnkrdunkGradeKey,
} from "@/lib/calc/snkrdunk";
import { planAsk, type AskState } from "@/lib/calc/watch_ask";
import { SnkrdunkError, fetchQuote } from "@/lib/snkrdunk";

/** SNKRDUNK asks move slowly and each read is a request to a small site. */
export const WATCH_ASK_COOLDOWN_MS = 6 * 60 * 60 * 1000;
/** Never read more entries than this in one run. */
export const MAX_WATCH_READS = 60;

export type WatchAskOutcome = {
  entryId: string;
  name: string;
  status: "saved" | "held" | "out_of_stock" | "error" | "cooldown";
  /** The ask stored (for `saved`) or seen but not yet trusted (for `held`). */
  askCents?: number;
  message?: string;
};

export type WatchAskRun = {
  outcomes: WatchAskOutcome[];
  /** Entries left unread because the time ran out. */
  skippedForTime: number;
};

/** The name of another active entry already tracking this card and grade, if any. */
export async function findTrackedDuplicate(
  snkrdunkId: string,
  grade: string,
  exceptId: string | null,
): Promise<string | null> {
  const rows = await db
    .select({ id: watchlistItems.id, name: watchlistItems.name })
    .from(watchlistItems)
    .where(
      and(
        isNull(watchlistItems.hitAt),
        eq(watchlistItems.snkrdunkId, snkrdunkId),
        eq(watchlistItems.snkrdunkGrade, grade),
      ),
    );
  return rows.find((r) => r.id !== exceptId)?.name ?? null;
}

/** What an entry remembers about its ask. */
export function askStateOf(row: WatchlistItem): AskState {
  return {
    askCents: row.askCents,
    askCurrency: row.askCurrency,
    askAt: row.askAt,
    lowCents: row.askLowCents,
    lowAt: row.askLowAt,
    holdCents: row.askHoldCents,
    holdFirstSeenAt: row.askHoldFirstSeenAt,
  };
}

function gradeOf(row: WatchlistItem): SnkrdunkGradeKey {
  return isSnkrdunkGrade(row.snkrdunkGrade ?? "")
    ? (row.snkrdunkGrade as SnkrdunkGradeKey)
    : DEFAULT_SNKRDUNK_GRADE;
}

function holdMessage(
  heldCents: number,
  baselineCents: number,
  currency: string,
): string {
  return (
    `The ask jumped to ${formatAmount(heldCents, currency)} ` +
    `(${formatMove(heldCents / baselineCents)} from ${formatAmount(baselineCents, currency)}). ` +
    `Waiting for a later reading to agree before relying on it.`
  );
}

/** Read one entry's ask now and store what the rules allow. */
async function readOne(row: WatchlistItem): Promise<WatchAskOutcome> {
  const base = { entryId: row.id, name: row.name };
  const now = new Date();

  let quote;
  try {
    quote = await fetchQuote(row.snkrdunkId as string, gradeOf(row));
  } catch (err) {
    const message =
      err instanceof SnkrdunkError ? err.message : "SNKRDUNK fetch failed";
    await db
      .update(watchlistItems)
      .set({ askCheckedAt: now, askMessage: message })
      .where(eq(watchlistItems.id, row.id));
    return { ...base, status: "error", message };
  }

  if (!quote.ok) {
    await db
      .update(watchlistItems)
      .set({
        snkrdunkTitle: quote.title ?? row.snkrdunkTitle,
        askCheckedAt: now,
        askMessage: quote.message,
      })
      .where(eq(watchlistItems.id, row.id));
    return {
      ...base,
      status: quote.reason === "out_of_stock" ? "out_of_stock" : "error",
      message: quote.message,
    };
  }

  const plan = planAsk(askStateOf(row), {
    cents: quote.minor,
    currency: quote.currency,
    at: now,
  });
  const message =
    plan.kind === "held"
      ? holdMessage(quote.minor, plan.baselineCents, quote.currency)
      : null;
  await db
    .update(watchlistItems)
    .set({
      snkrdunkTitle: quote.title ?? row.snkrdunkTitle,
      askCents: plan.next.askCents,
      askCurrency: plan.next.askCurrency,
      askAt: plan.next.askAt,
      askLowCents: plan.next.lowCents,
      askLowAt: plan.next.lowAt,
      askHoldCents: plan.next.holdCents,
      askHoldFirstSeenAt: plan.next.holdFirstSeenAt,
      askCheckedAt: now,
      askMessage: message,
    })
    .where(eq(watchlistItems.id, row.id));
  return plan.kind === "held"
    ? {
        ...base,
        status: "held",
        askCents: quote.minor,
        message: message ?? undefined,
      }
    : { ...base, status: "saved", askCents: quote.minor };
}

/**
 * Read the ask of every active entry that tracks a SNKRDUNK card (or just `ids`),
 * least recently read first. `force` ignores the cooldown (a person asked for it
 * right now); `budgetMs` stops starting new reads after that long.
 */
export async function refreshWatchAsks(
  opts: { ids?: string[]; force?: boolean; budgetMs?: number } = {},
): Promise<WatchAskRun> {
  if (opts.ids && opts.ids.length === 0) {
    return { outcomes: [], skippedForTime: 0 };
  }
  const rows = await db
    .select()
    .from(watchlistItems)
    .where(
      and(
        isNull(watchlistItems.hitAt),
        isNotNull(watchlistItems.snkrdunkId),
        opts.ids ? inArray(watchlistItems.id, opts.ids) : undefined,
      ),
    )
    // Never-read entries first, then the ones read longest ago.
    .orderBy(
      sql`${watchlistItems.askCheckedAt} ASC NULLS FIRST`,
      asc(watchlistItems.addedAt),
    )
    .limit(MAX_WATCH_READS);

  const start = Date.now();
  const outcomes: WatchAskOutcome[] = [];
  let skippedForTime = 0;
  for (const row of rows) {
    if (
      !opts.force &&
      row.askCheckedAt &&
      Date.now() - row.askCheckedAt.getTime() < WATCH_ASK_COOLDOWN_MS
    ) {
      outcomes.push({ entryId: row.id, name: row.name, status: "cooldown" });
      continue;
    }
    if (opts.budgetMs != null && Date.now() - start > opts.budgetMs) {
      skippedForTime += 1;
      continue;
    }
    outcomes.push(await readOne(row));
  }
  return { outcomes, skippedForTime };
}
