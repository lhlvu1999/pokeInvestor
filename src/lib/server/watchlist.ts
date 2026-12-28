"use server";

/**
 * Watchlist — server actions + list loader with signal joins.
 *
 * A watchlist entry either points at a known item (`item_id`) or floats
 * as a free-form name until the user links or creates it. Signal counts
 * (bullish / bearish mentions in the last 30d) are joined per-entry so
 * the UI can highlight "creators just turned bullish on this" in one
 * glance.
 */

import { revalidatePath } from "next/cache";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db, pgClient } from "@/db/client";
import { items, watchlistItems, type WatchlistItem } from "@/db/schema";
import { isSupportedCurrency, parseAmountLoose } from "@/lib/currency";
import {
  DEFAULT_SNKRDUNK_GRADE,
  isSnkrdunkGrade,
  parseProductRef,
} from "@/lib/calc/snkrdunk";
import { ASK_CURRENCY, ASK_MAX_AGE_DAYS } from "@/lib/calc/watch_ask";
import type { ActionResult } from "./items";
import { writeCheckedPrice } from "./price_write";
import { findTrackedDuplicate, refreshWatchAsks } from "./watch_asks";
import { findCatalogDuplicate, findSealedProduct } from "./watch_catalog";

const SIGNAL_WINDOW_DAYS = 30;

const addSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  itemId: z.string().uuid().optional().or(z.literal("")),
  /** Buy trigger in major units as a string ("2m", "12.5"). Optional. */
  targetBuyPrice: z.string().trim().optional().or(z.literal("")),
  currency: z.string().length(3),
  note: z.string().trim().max(1000).optional().or(z.literal("")),
  /** Tell me when it reaches the age earlier launches typically bottomed. */
  stageAlert: z.boolean().optional(),
  /**
   * Track a card you do not own on SNKRDUNK: its page address (or number) and grade.
   * The target is then in US dollars, whatever `currency` says.
   */
  snkrdunk: z
    .object({ ref: z.string().trim(), grade: z.string().trim() })
    .optional(),
  /**
   * Follow a sealed product from the catalogue (its TCGplayer market price, kept daily).
   * The target is then in US dollars. Not combined with `snkrdunk`.
   */
  catalogProductId: z.number().int().positive().optional(),
});

export type AddWatchlistInput = z.input<typeof addSchema>;

export type WatchlistRow = {
  entry: WatchlistItem;
  /** Non-null when `itemId` was set. */
  linkedItemName: string | null;
  /** Bullish/bearish counts within SIGNAL_WINDOW_DAYS. Matches by
   * `item_id` when the entry is linked; otherwise fuzzy-matches by
   * lower-cased raw_name. */
  bullish: number;
  bearish: number;
  neutral: number;
  lastMentionedAt: Date | null;
  /**
   * For an entry that follows a sealed product in the catalogue: the product and its
   * latest TCGplayer prices (US dollars), kept daily by the catalogue sync. Null when
   * the entry follows no product, or the product has no price.
   */
  catalog: CatalogWatch | null;
};

export type CatalogWatch = {
  productId: number;
  name: string;
  setName: string;
  imageUrl: string | null;
  /** TCGplayer's market price and lowest listing, in US cents, and the day they are for. */
  marketCents: number | null;
  lowCents: number | null;
  day: Date | null;
  /** The market price about 30 days before `day`, when the catalogue goes back that far. */
  marketCents30dAgo: number | null;
};

function nullable(s: string | undefined): string | null {
  const v = (s ?? "").trim();
  return v.length > 0 ? v : null;
}

export async function addWatchlistItem(
  input: AddWatchlistInput,
): Promise<ActionResult<WatchlistItem>> {
  const parsed = addSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid" };
  }
  const tracked = parsed.data.snkrdunk;
  let snkrdunkId: string | null = null;
  let snkrdunkGrade: string | null = null;
  if (tracked) {
    snkrdunkId = parseProductRef(tracked.ref);
    if (!snkrdunkId) {
      return {
        ok: false,
        error:
          "Paste the SNKRDUNK card page address (…/trading-cards/12345) or just its number.",
      };
    }
    snkrdunkGrade = tracked.grade === "" ? DEFAULT_SNKRDUNK_GRADE : tracked.grade;
    if (!isSnkrdunkGrade(snkrdunkGrade)) {
      return { ok: false, error: "Unknown grade." };
    }
    const dup = await findTrackedDuplicate(snkrdunkId, snkrdunkGrade, null);
    if (dup) {
      return { ok: false, error: `Already watching this card and grade: "${dup}".` };
    }
  }

  const catalogId = parsed.data.catalogProductId ?? null;
  if (catalogId != null) {
    if (tracked) {
      return {
        ok: false,
        error: "An entry follows one price: SNKRDUNK or the catalogue, not both.",
      };
    }
    if (!(await findSealedProduct(catalogId))) {
      return { ok: false, error: "That is not a sealed product in the catalogue." };
    }
    const dup = await findCatalogDuplicate(catalogId, null);
    if (dup) return { ok: false, error: `Already watching this product: "${dup}".` };
  }

  // SNKRDUNK and TCGplayer prices are in US dollars, so such an entry's target is too.
  const currency =
    tracked || catalogId != null
      ? ASK_CURRENCY
      : parsed.data.currency.toUpperCase();
  if (!isSupportedCurrency(currency)) {
    return { ok: false, error: `Unsupported currency: ${currency}` };
  }

  let targetCents: number | null = null;
  if (parsed.data.targetBuyPrice && parsed.data.targetBuyPrice.trim() !== "") {
    try {
      targetCents = parseAmountLoose(parsed.data.targetBuyPrice, currency);
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Invalid target price",
      };
    }
    if (targetCents <= 0) {
      return { ok: false, error: "Target price must be positive." };
    }
  }

  const [created] = await db
    .insert(watchlistItems)
    .values({
      name: parsed.data.name,
      itemId: nullable(parsed.data.itemId),
      targetBuyPriceCents: targetCents,
      currency,
      note: nullable(parsed.data.note),
      stageAlert: parsed.data.stageAlert === true,
      snkrdunkId,
      snkrdunkGrade,
      catalogProductId: catalogId,
    })
    .returning();

  // Read the first ask now, so the entry shows its price (or why there is none).
  // A failed read is kept on the entry; it never fails the add.
  let entry = created;
  if (snkrdunkId) {
    await refreshWatchAsks({ ids: [created.id], force: true });
    const [fresh] = await db
      .select()
      .from(watchlistItems)
      .where(eq(watchlistItems.id, created.id))
      .limit(1);
    if (fresh) entry = fresh;
  }

  revalidatePath("/watchlist");
  revalidatePath("/");
  return { ok: true, data: entry };
}

export async function removeWatchlistItem(
  id: string,
): Promise<ActionResult<WatchlistItem>> {
  const [existing] = await db
    .select()
    .from(watchlistItems)
    .where(eq(watchlistItems.id, id))
    .limit(1);
  if (!existing) return { ok: false, error: "Not found" };
  await db.delete(watchlistItems).where(eq(watchlistItems.id, id));
  revalidatePath("/watchlist");
  return { ok: true, data: existing };
}

/** Restore for the toast undo path. */
export async function restoreWatchlistItem(
  entry: WatchlistItem,
): Promise<ActionResult<WatchlistItem>> {
  try {
    await db.insert(watchlistItems).values(entry);
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error ? `Could not restore: ${err.message}` : "Failed",
    };
  }
  revalidatePath("/watchlist");
  return { ok: true, data: entry };
}

/**
 * Mark a watchlist entry as fulfilled without deleting it. Preserves the history so
 * the user can look back at "what did I actually buy off my watchlist last quarter".
 *
 * Returns the item the purchase should be logged on, when there is one. A card
 * tracked on SNKRDUNK has no item yet, so one is made for it now, carrying the
 * SNKRDUNK link and the last ask, so it is priced from the day you own it. An entry
 * already linked to an item gets the SNKRDUNK link too, unless that item has its own.
 */
export async function markWatchlistHit(
  id: string,
): Promise<ActionResult<{ itemId: string | null }>> {
  const [existing] = await db
    .select()
    .from(watchlistItems)
    .where(eq(watchlistItems.id, id))
    .limit(1);
  if (!existing) return { ok: false, error: "Not found" };

  let itemId = existing.itemId;
  if (existing.snkrdunkId) {
    if (itemId) {
      await db
        .update(items)
        .set({
          snkrdunkId: existing.snkrdunkId,
          snkrdunkGrade: existing.snkrdunkGrade,
        })
        .where(and(eq(items.id, itemId), isNull(items.snkrdunkId)));
    } else {
      const [created] = await db
        .insert(items)
        .values({
          name: existing.name,
          note: existing.note,
          snkrdunkId: existing.snkrdunkId,
          snkrdunkGrade: existing.snkrdunkGrade,
        })
        .returning({ id: items.id });
      itemId = created.id;
      // The last ask, if it is recent, so the new item has a price straight away.
      if (
        existing.askCents != null &&
        existing.askCurrency != null &&
        existing.askAt != null &&
        Date.now() - existing.askAt.getTime() <= ASK_MAX_AGE_DAYS * 86_400_000
      ) {
        await writeCheckedPrice({
          itemId,
          priceCents: existing.askCents,
          currency: existing.askCurrency,
          source: "snkrdunk",
          fetchedAt: existing.askAt,
        });
      }
      revalidatePath("/items");
      revalidatePath("/");
    }
  }

  await db
    .update(watchlistItems)
    .set({ hitAt: new Date(), ...(itemId !== existing.itemId ? { itemId } : {}) })
    .where(eq(watchlistItems.id, id));
  revalidatePath("/watchlist");
  return { ok: true, data: { itemId } };
}

/**
 * List active watchlist entries (hit_at null) with joined signal
 * aggregates. One SQL round-trip via `db.execute` — Drizzle's ORM path
 * would need N+1 for the sentiment counts.
 */
export async function listWatchlist(): Promise<WatchlistRow[]> {
  const since = new Date(
    Date.now() - SIGNAL_WINDOW_DAYS * 24 * 60 * 60 * 1000,
  ).toISOString();

  const rows = await pgClient.unsafe<
    Array<{
      id: string;
      name: string;
      item_id: string | null;
      target_buy_price_cents: number | null;
      currency: string;
      note: string | null;
      added_at: Date;
      hit_at: Date | null;
      target_alerted_at: Date | null;
      stage_alert: boolean;
      stage_alerted_at: Date | null;
      snkrdunk_id: string | null;
      snkrdunk_grade: string | null;
      snkrdunk_title: string | null;
      ask_cents: number | null;
      ask_currency: string | null;
      ask_at: Date | null;
      ask_low_cents: number | null;
      ask_low_at: Date | null;
      ask_hold_cents: number | null;
      ask_hold_first_seen_at: Date | null;
      ask_checked_at: Date | null;
      ask_message: string | null;
      catalog_product_id: string | null;
      cat_name: string | null;
      cat_set: string | null;
      cat_image: string | null;
      cat_market: number | null;
      cat_low: number | null;
      cat_day: string | null;
      cat_market_30: number | null;
      linked_item_name: string | null;
      bullish: string;
      bearish: string;
      neutral: string;
      last_mentioned_at: Date | null;
    }>
  >(
    `
    WITH mention_agg AS (
      SELECT
        w.id AS watchlist_id,
        COUNT(*) FILTER (WHERE m.sentiment = 'bullish')::int AS bullish,
        COUNT(*) FILTER (WHERE m.sentiment = 'bearish')::int AS bearish,
        COUNT(*) FILTER (WHERE m.sentiment IN ('neutral', 'mixed'))::int AS neutral,
        MAX(COALESCE(v.published_at, v.discovered_at)) AS last_mentioned_at
      FROM watchlist_items w
      LEFT JOIN youtube_insight_mentions m
        ON (
          -- Linked entries match on item_id (exact).
          (w.item_id IS NOT NULL AND m.item_id = w.item_id)
          OR
          -- Floating entries fuzzy-match on lower(raw_name).
          (w.item_id IS NULL AND lower(m.raw_name) = lower(w.name))
        )
      LEFT JOIN youtube_insights i ON i.id = m.insight_id
      LEFT JOIN youtube_videos v ON v.video_id = i.video_id
      WHERE w.hit_at IS NULL
        AND (m.id IS NULL
             OR COALESCE(v.published_at, v.discovered_at) >= $1)
      GROUP BY w.id
    )
    SELECT
      w.id, w.name, w.item_id::text AS item_id,
      w.target_buy_price_cents, w.currency, w.note, w.added_at, w.hit_at,
      w.target_alerted_at, w.stage_alert, w.stage_alerted_at,
      w.snkrdunk_id, w.snkrdunk_grade, w.snkrdunk_title,
      w.ask_cents, w.ask_currency, w.ask_at, w.ask_low_cents, w.ask_low_at,
      w.ask_hold_cents, w.ask_hold_first_seen_at, w.ask_checked_at, w.ask_message,
      w.catalog_product_id::text AS catalog_product_id,
      cat.name AS cat_name, cs.name AS cat_set, cat.image_url AS cat_image,
      lp.market_cents AS cat_market, lp.low_cents AS cat_low,
      to_char(lp.day, 'YYYY-MM-DD') AS cat_day,
      bp.market_cents AS cat_market_30,
      it.name AS linked_item_name,
      COALESCE(a.bullish, 0)::text AS bullish,
      COALESCE(a.bearish, 0)::text AS bearish,
      COALESCE(a.neutral, 0)::text AS neutral,
      a.last_mentioned_at
    FROM watchlist_items w
    LEFT JOIN items it ON it.id = w.item_id
    LEFT JOIN catalog_products cat ON cat.product_id = w.catalog_product_id
    LEFT JOIN catalog_sets cs ON cs.group_id = cat.group_id
    LEFT JOIN LATERAL (
      SELECT p.market_cents, p.low_cents, p.day
        FROM catalog_prices p
       WHERE p.product_id = w.catalog_product_id AND p.market_cents > 0
       ORDER BY p.day DESC LIMIT 1
    ) lp ON true
    LEFT JOIN LATERAL (
      SELECT p.market_cents
        FROM catalog_prices p
       WHERE p.product_id = w.catalog_product_id AND p.market_cents > 0
         AND lp.day IS NOT NULL AND p.day <= lp.day - interval '30 days'
       ORDER BY p.day DESC LIMIT 1
    ) bp ON true
    LEFT JOIN mention_agg a ON a.watchlist_id = w.id
    WHERE w.hit_at IS NULL
    ORDER BY w.added_at DESC
    `,
    [since],
  );

  return rows.map((r) => ({
    entry: {
      id: r.id,
      name: r.name,
      itemId: r.item_id,
      targetBuyPriceCents: r.target_buy_price_cents,
      currency: r.currency,
      note: r.note,
      addedAt: new Date(r.added_at),
      hitAt: r.hit_at ? new Date(r.hit_at) : null,
      targetAlertedAt: r.target_alerted_at
        ? new Date(r.target_alerted_at)
        : null,
      stageAlert: r.stage_alert,
      stageAlertedAt: r.stage_alerted_at ? new Date(r.stage_alerted_at) : null,
      snkrdunkId: r.snkrdunk_id,
      snkrdunkGrade: r.snkrdunk_grade,
      snkrdunkTitle: r.snkrdunk_title,
      askCents: r.ask_cents,
      askCurrency: r.ask_currency,
      askAt: r.ask_at ? new Date(r.ask_at) : null,
      askLowCents: r.ask_low_cents,
      askLowAt: r.ask_low_at ? new Date(r.ask_low_at) : null,
      askHoldCents: r.ask_hold_cents,
      askHoldFirstSeenAt: r.ask_hold_first_seen_at
        ? new Date(r.ask_hold_first_seen_at)
        : null,
      askCheckedAt: r.ask_checked_at ? new Date(r.ask_checked_at) : null,
      askMessage: r.ask_message,
      catalogProductId: r.catalog_product_id ? Number(r.catalog_product_id) : null,
    },
    linkedItemName: r.linked_item_name,
    bullish: Number(r.bullish),
    bearish: Number(r.bearish),
    neutral: Number(r.neutral),
    lastMentionedAt: r.last_mentioned_at ? new Date(r.last_mentioned_at) : null,
    catalog: r.catalog_product_id
      ? {
          productId: Number(r.catalog_product_id),
          name: r.cat_name ?? "(unknown product)",
          setName: r.cat_set ?? "",
          imageUrl: r.cat_image,
          marketCents: r.cat_market,
          lowCents: r.cat_low,
          // A calendar day: read as midnight UTC so it shows as the same date everywhere.
          day: r.cat_day ? new Date(`${r.cat_day}T00:00:00Z`) : null,
          marketCents30dAgo: r.cat_market_30,
        }
      : null,
  }));
}

// Silence unused-import warnings for imports kept in case future actions land.
void and;
void desc;
void isNull;
void sql;
void items;

/**
 * Turn the "tell me at the usual low point" alert on or off for an entry.
 * Turning it on starts it fresh (any earlier "already told you" is cleared).
 */
export async function setStageAlert(
  id: string,
  on: boolean,
): Promise<ActionResult<WatchlistItem>> {
  const [updated] = await db
    .update(watchlistItems)
    .set({ stageAlert: on, stageAlertedAt: null })
    .where(eq(watchlistItems.id, id))
    .returning();
  if (!updated) return { ok: false, error: "Not found" };
  revalidatePath("/watchlist");
  return { ok: true, data: updated };
}
