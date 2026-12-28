/**
 * The Japan vs US view's data: each SNKRDUNK-linked slab's SNKRDUNK ask, and each card
 * you are only watching on SNKRDUNK, beside a US asking price looked up from eBay only
 * for this comparison.
 *
 * A plain module, not "use server": the actions in `price_compare_actions.ts` are the
 * way in from a browser. The US prices go in `price_comparisons`, never in
 * `market_prices`, so they cannot change what a slab is valued at. See
 * `calc/jp_us_gap.ts` for how the two prices are set side by side.
 */

import { and, eq, sql, type SQL } from "drizzle-orm";
import { db } from "@/db/client";
import { items, priceComparisons, watchlistItems } from "@/db/schema";
import { EbayError, fetchEbayEstimate } from "@/lib/ebay";
import {
  looksGraded,
  type EstimateConfidence,
} from "@/lib/calc/price_estimate";
import {
  usSearchName,
  type GapInput,
  type GapKind,
} from "@/lib/calc/jp_us_gap";
import {
  convertMinor,
  isSupportedCurrency,
  type CurrencyCode,
} from "@/lib/currency";
import { getRate } from "@/lib/fx";

/** A lookup is a search on eBay, so a card looked up this recently is not looked up again. */
export const COMPARISON_COOLDOWN_MS = 6 * 60 * 60 * 1000;
const SOURCE = "ebay";

type Row = {
  id: string;
  name: string;
  held: number | string | null;
  jp_cents: string | number | null;
  jp_currency: string | null;
  jp_at: Date | string | null;
  us_cents: string | number | null;
  us_currency: string | null;
  us_at: Date | string | null;
  confidence: string | null;
  sample_size: number | null;
  total_matching: number | null;
  query: string | null;
};

const asConfidence = (c: string | null): EstimateConfidence =>
  c === "high" || c === "medium" ? c : "low";

function toInput(kind: GapKind, r: Row): GapInput {
  return {
    kind,
    itemId: r.id,
    name: r.name,
    held: Math.max(0, Number(r.held ?? 0)),
    jp:
      r.jp_cents != null && r.jp_currency && r.jp_at
        ? {
            cents: Number(r.jp_cents),
            currency: r.jp_currency,
            at: new Date(r.jp_at),
          }
        : null,
    us:
      r.us_cents != null && r.us_currency && r.us_at
        ? {
            cents: Number(r.us_cents),
            currency: r.us_currency,
            at: new Date(r.us_at),
            confidence: asConfidence(r.confidence),
            sampleSize: r.sample_size ?? 0,
            totalMatching: r.total_matching ?? 0,
            query: r.query ?? "",
          }
        : null,
  };
}

/**
 * Every slab linked to SNKRDUNK, and every card on the watchlist tracked there (not yet
 * bought), with the prices to compare. With `itemId`, just that one item.
 */
export async function listGapInputs(
  opts: { itemId?: string } = {},
): Promise<GapInput[]> {
  const only = opts.itemId ? sql`AND i.id = ${opts.itemId}::uuid` : sql``;
  const itemRows = await db.execute<Row>(sql`
    SELECT i.id::text AS id, i.name,
           COALESCE(h.held, 0) AS held,
           j.price_cents AS jp_cents, j.currency AS jp_currency, j.fetched_at AS jp_at,
           c.price_cents AS us_cents, c.currency AS us_currency, c.fetched_at AS us_at,
           c.confidence, c.sample_size, c.total_matching, c.query
    FROM items i
    LEFT JOIN (
      SELECT item_id,
             SUM(CASE WHEN type = 'buy' THEN quantity ELSE -quantity END) AS held
      FROM transactions GROUP BY item_id
    ) h ON h.item_id = i.id
    LEFT JOIN LATERAL (
      SELECT price_cents, currency, fetched_at
      FROM market_prices m
      WHERE m.item_id = i.id AND m.source = 'snkrdunk'
      ORDER BY m.fetched_at DESC LIMIT 1
    ) j ON true
    LEFT JOIN price_comparisons c ON c.item_id = i.id AND c.source = ${SOURCE}
    WHERE i.snkrdunk_id IS NOT NULL ${only}
    ORDER BY i.name
  `);
  // One item asked for: there is no watched card to add.
  if (opts.itemId) {
    return Array.from(itemRows).map((r) => toInput("item", r));
  }
  // A watched card's "Japan" price is the ask kept on the entry itself.
  const watchRows = await db.execute<Row>(sql`
    SELECT w.id::text AS id, w.name, 0 AS held,
           w.ask_cents AS jp_cents, w.ask_currency AS jp_currency, w.ask_at AS jp_at,
           c.price_cents AS us_cents, c.currency AS us_currency, c.fetched_at AS us_at,
           c.confidence, c.sample_size, c.total_matching, c.query
    FROM watchlist_items w
    LEFT JOIN price_comparisons c ON c.watch_id = w.id AND c.source = ${SOURCE}
    WHERE w.snkrdunk_id IS NOT NULL AND w.hit_at IS NULL
    ORDER BY w.name
  `);
  return [
    ...Array.from(itemRows).map((r) => toInput("item", r)),
    ...Array.from(watchRows).map((r) => toInput("watch", r)),
  ];
}

export type ComparisonTarget = { id: string; kind: GapKind };

export type ComparisonOutcome = {
  itemId: string;
  name: string;
  status: "saved" | "no_data" | "cooldown" | "error";
  message?: string;
};

export type ComparisonRun = {
  outcomes: ComparisonOutcome[];
  /** True when eBay cannot be used right now (no keys, refused, rate limited): stop asking. */
  stop: boolean;
};

const fatal = (err: unknown) =>
  err instanceof EbayError &&
  (/credentials missing/i.test(err.message) ||
    err.httpStatus === 401 ||
    err.httpStatus === 403 ||
    err.httpStatus === 429);

/** What one target is searched for, and the currency its Japan price is kept in. */
type Subject = {
  name: string;
  searchName: string;
  queryOverride: string | null;
  newOnly: boolean;
  /** The currency of the Japan price, so the US price is kept in the same one. */
  jpCurrency: string | null;
};

async function loadSubject(t: ComparisonTarget): Promise<Subject | null> {
  if (t.kind === "watch") {
    const [w] = await db
      .select({
        name: watchlistItems.name,
        grade: watchlistItems.snkrdunkGrade,
        currency: watchlistItems.askCurrency,
      })
      .from(watchlistItems)
      .where(eq(watchlistItems.id, t.id))
      .limit(1);
    if (!w) return null;
    return {
      name: w.name,
      // The grade is part of what is being priced: add it when the name leaves it out.
      searchName: usSearchName(w.name, w.grade),
      queryOverride: null,
      newOnly: false,
      jpCurrency: w.currency,
    };
  }
  const [item] = await db
    .select({ name: items.name, tags: items.tags, ebayQuery: items.ebayQuery })
    .from(items)
    .where(eq(items.id, t.id))
    .limit(1);
  if (!item) return null;
  const [jp] = (await db.execute<{ currency: string }>(sql`
    SELECT currency FROM market_prices
    WHERE item_id = ${t.id} AND source = 'snkrdunk'
    ORDER BY fetched_at DESC LIMIT 1
  `)) as unknown as { currency: string }[];
  return {
    name: item.name,
    searchName: item.name,
    queryOverride: item.ebayQuery,
    // Slabs are never listed as new; the sealed-product filter would find nothing.
    newOnly: !looksGraded(item.name, item.tags),
    jpCurrency: jp?.currency ?? null,
  };
}

const owner = (t: ComparisonTarget): SQL =>
  t.kind === "watch"
    ? eq(priceComparisons.watchId, t.id)
    : eq(priceComparisons.itemId, t.id);

/**
 * Look up eBay's asking price for these cards and keep it for comparison. One eBay
 * search per card, one after another. `force` ignores the cooldown (a person asked for
 * this very card). Nothing here touches `market_prices`.
 */
export async function refreshUsComparisons(
  targets: ComparisonTarget[],
  opts: { force?: boolean } = {},
): Promise<ComparisonRun> {
  const outcomes: ComparisonOutcome[] = [];
  for (const t of targets) {
    const subject = await loadSubject(t);
    if (!subject) {
      outcomes.push({
        itemId: t.id,
        name: "(removed)",
        status: "error",
        message: "Not found",
      });
      continue;
    }
    const base = { itemId: t.id, name: subject.name };

    const [last] = await db
      .select({ at: priceComparisons.fetchedAt })
      .from(priceComparisons)
      .where(and(owner(t), eq(priceComparisons.source, SOURCE)))
      .limit(1);
    if (
      !opts.force &&
      last &&
      Date.now() - last.at.getTime() < COMPARISON_COOLDOWN_MS
    ) {
      outcomes.push({ ...base, status: "cooldown" });
      continue;
    }

    let found;
    try {
      found = await fetchEbayEstimate(subject.searchName, {
        queryOverride: subject.queryOverride,
        newOnly: subject.newOnly,
      });
    } catch (err) {
      outcomes.push({
        ...base,
        status: "error",
        message: err instanceof Error ? err.message : "eBay lookup failed",
      });
      if (fatal(err)) return { outcomes, stop: true };
      continue;
    }
    if (!found) {
      outcomes.push({
        ...base,
        status: "no_data",
        message: "Not enough comparable eBay listings.",
      });
      continue;
    }

    // Keep it in the currency the Japan price is stored in, so the two compare directly.
    const rawCurrency = found.currency;
    const target = subject.jpCurrency ?? rawCurrency;
    let cents = found.estimate.priceMinor;
    if (target !== rawCurrency) {
      if (!isSupportedCurrency(target) || !isSupportedCurrency(rawCurrency)) {
        outcomes.push({
          ...base,
          status: "error",
          message: `Unsupported currency: ${target}`,
        });
        continue;
      }
      try {
        const { rate } = await getRate(
          rawCurrency as CurrencyCode,
          target as CurrencyCode,
        );
        cents = convertMinor(cents, rawCurrency, target as CurrencyCode, rate);
      } catch (err) {
        outcomes.push({
          ...base,
          status: "error",
          message:
            "FX conversion failed: " +
            (err instanceof Error ? err.message : String(err)),
        });
        continue;
      }
    }

    const values = {
      priceCents: cents,
      currency: target,
      rawCents: found.estimate.priceMinor,
      rawCurrency,
      confidence: found.estimate.confidence,
      sampleSize: found.estimate.sampleSize,
      totalMatching: found.totalMatching,
      query: found.query,
      fetchedAt: new Date(),
    };
    await db
      .insert(priceComparisons)
      .values(
        t.kind === "watch"
          ? { watchId: t.id, source: SOURCE, ...values }
          : { itemId: t.id, source: SOURCE, ...values },
      )
      .onConflictDoUpdate({
        target:
          t.kind === "watch"
            ? [priceComparisons.watchId, priceComparisons.source]
            : [priceComparisons.itemId, priceComparisons.source],
        set: values,
      });
    outcomes.push({ ...base, status: "saved" });
  }
  return { outcomes, stop: false };
}
