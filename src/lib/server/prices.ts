"use server";

// The same call, but harmless in a script: price refreshes also run from the command line.
import { revalidatePath } from "./revalidate";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import {
  items,
  marketPrices,
  transactions,
  type MarketPrice,
} from "@/db/schema";
import {
  convertMinor,
  isSupportedCurrency,
  parseAmountLoose,
  type CurrencyCode,
} from "@/lib/currency";
import { fetchProduct, pickBestPriceCents } from "@/lib/pricecharting";
import { fetchEbayEstimate } from "@/lib/ebay";
import { problemUpdate } from "@/lib/calc/price_problem";
import { fetchQuote, SnkrdunkError } from "@/lib/snkrdunk";
import {
  DEFAULT_SNKRDUNK_GRADE,
  isSnkrdunkBasis,
  isSnkrdunkGrade,
  isValuedAtSale,
  parseProductRef,
  parseSoldOn,
  type SnkrdunkGradeKey,
} from "@/lib/calc/snkrdunk";
import {
  looksGraded,
  type EstimateConfidence,
} from "@/lib/calc/price_estimate";
import { getRate } from "@/lib/fx";
import { describeHold } from "@/lib/calc/price_guard";
import { getPriceChartingToken } from "./settings";
import { writeCheckedPrice, type HeldPrice } from "./price_write";
import { applyCatalogPrices, tcgCoveredIds } from "./tcg_prices";
import type { ActionResult } from "./items";

const priceInputSchema = z.object({
  itemId: z.string().uuid(),
  price: z.string().min(1),
  currency: z.string().length(3),
  /** Where the figure came from. Both are typed in by the person. */
  source: z.enum(["manual", "snkrdunk"]).default("manual"),
});

export type SetManualPriceInput = z.input<typeof priceInputSchema>;

export async function setManualPrice(
  input: SetManualPriceInput,
): Promise<ActionResult<MarketPrice>> {
  const parsed = priceInputSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid" };
  }
  const currency = parsed.data.currency.toUpperCase();
  if (!isSupportedCurrency(currency)) {
    return { ok: false, error: `Unsupported currency: ${currency}` };
  }

  // Enforce that market price currency matches the item's transaction currency.
  const [existingTx] = await db
    .select()
    .from(transactions)
    .where(eq(transactions.itemId, parsed.data.itemId))
    .limit(1);
  if (existingTx && existingTx.currency !== currency) {
    return {
      ok: false,
      error: `Item is tracked in ${existingTx.currency}; price must be in the same currency.`,
    };
  }

  let priceCents: number;
  try {
    priceCents = parseAmountLoose(parsed.data.price, currency);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "Invalid price",
    };
  }
  if (priceCents < 0) {
    return { ok: false, error: "Price cannot be negative" };
  }

  const [created] = await db
    .insert(marketPrices)
    .values({
      itemId: parsed.data.itemId,
      priceCents,
      currency,
      source: parsed.data.source,
    })
    .returning();

  revalidatePath("/");
  revalidatePath("/items");
  revalidatePath(`/items/${parsed.data.itemId}`);
  return { ok: true, data: created };
}

/**
 * Fetch the latest USD market price from PriceCharting for an item that has a
 * `pricechartingId`, convert to the item's tracking currency via FX, and write
 * a new row to `market_prices` with source = 'pricecharting'.
 */
export async function refreshPriceFromPriceCharting(itemId: string): Promise<
  ActionResult<{
    priceCents: number;
    currency: CurrencyCode;
    productName: string;
    rawUsdCents: number;
    /** Set when the price moved so much from the last one that it was held, not stored. */
    held: HeldPrice | null;
  }>
> {
  const [item] = await db
    .select()
    .from(items)
    .where(eq(items.id, itemId))
    .limit(1);
  if (!item) return { ok: false, error: "Item not found" };
  if (!item.pricechartingId) {
    return {
      ok: false,
      error: "No PriceCharting product ID set for this item.",
    };
  }

  const token = await getPriceChartingToken();
  if (!token) {
    return {
      ok: false,
      error: "PriceCharting API token not set. Add it on the Settings page.",
    };
  }

  let product;
  try {
    product = await fetchProduct(item.pricechartingId, token);
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "PriceCharting fetch failed",
    };
  }

  const usdCents = pickBestPriceCents(product);
  if (usdCents == null) {
    return {
      ok: false,
      error: "PriceCharting did not return a usable price for this product.",
    };
  }

  // Determine the item's tracking currency: existing tx currency wins; else
  // the item's prior market price currency; else default to USD (the API's native).
  const [tx] = await db
    .select({ currency: transactions.currency })
    .from(transactions)
    .where(eq(transactions.itemId, itemId))
    .limit(1);
  const targetCurrency = (tx?.currency ?? "USD") as CurrencyCode;

  let priceInTarget = usdCents;
  if (targetCurrency !== "USD") {
    try {
      const { rate } = await getRate("USD" as CurrencyCode, targetCurrency);
      priceInTarget = convertMinor(usdCents, "USD", targetCurrency, rate);
    } catch (err) {
      return {
        ok: false,
        error:
          "FX conversion failed: " +
          (err instanceof Error ? err.message : String(err)),
      };
    }
  }

  const written = await writeCheckedPrice({
    itemId,
    priceCents: priceInTarget,
    currency: targetCurrency,
    source: "pricecharting",
  });

  revalidatePath("/");
  revalidatePath("/items");
  revalidatePath(`/items/${itemId}`);
  return {
    ok: true,
    data: {
      priceCents: priceInTarget,
      currency: targetCurrency,
      productName: product.productName,
      rawUsdCents: usdCents,
      held: written.held,
    },
  };
}

/* ------------------------------------------------------------------ */
/* eBay                                                                */
/* ------------------------------------------------------------------ */

export type EbayRefreshResult = {
  priceCents: number;
  currency: CurrencyCode;
  /** Native eBay price before FX conversion. */
  rawMinor: number;
  rawCurrency: string;
  confidence: EstimateConfidence;
  sampleSize: number;
  trimmedCount: number;
  dispersion: number;
  query: string;
  totalMatching: number;
  /** Cheapest kept listings — lets the UI show *what* was priced. */
  samples: { title: string; totalMinor: number; itemWebUrl: string | null }[];
  /** True when nothing was written because confidence was too low. */
  skipped: boolean;
  /** Set when the price moved so much from the last eBay price that it was held, not stored. */
  held: HeldPrice | null;
};

/**
 * Price an item from eBay active listings.
 *
 * By default a `low` confidence estimate is NOT persisted — eBay
 * full-text search always returns *something*, so a product whose name
 * searches badly yields a plausible-looking but wrong number, and
 * silently writing that would corrupt portfolio valuation. The caller
 * gets the estimate back either way and can force the write.
 *
 * `newOnly` defaults to true (correct for sealed product). Pass false for
 * graded slabs and second-hand items, where condition NEW excludes the
 * actual market.
 */
export async function refreshPriceFromEbay(
  itemId: string,
  opts: { acceptLowConfidence?: boolean; newOnly?: boolean } = {},
): Promise<ActionResult<EbayRefreshResult>> {
  const [item] = await db
    .select()
    .from(items)
    .where(eq(items.id, itemId))
    .limit(1);
  if (!item) return { ok: false, error: "Item not found" };

  // Graded slabs are never listed as condition NEW, so the default
  // sealed-product filter would return nothing for them. Auto-detect
  // from name/tags unless the caller was explicit.
  const newOnly = opts.newOnly ?? !looksGraded(item.name, item.tags);

  let result;
  try {
    result = await fetchEbayEstimate(item.name, {
      queryOverride: item.ebayQuery,
      newOnly,
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : "eBay fetch failed",
    };
  }

  if (!result) {
    return {
      ok: false,
      error:
        "Not enough comparable eBay listings to price this item. Try setting a custom eBay search query on the item.",
    };
  }

  const { estimate, currency: rawCurrency, query, totalMatching } = result;
  const samples = result.samples.map((s) => ({
    title: s.title,
    totalMinor: s.totalMinor,
    itemWebUrl: s.itemWebUrl,
  }));

  // Item's tracking currency: existing tx currency wins, else eBay's.
  const [tx] = await db
    .select({ currency: transactions.currency })
    .from(transactions)
    .where(eq(transactions.itemId, itemId))
    .limit(1);
  const targetCurrency = (tx?.currency ?? rawCurrency) as CurrencyCode;

  let priceInTarget = estimate.priceMinor;
  if (targetCurrency !== rawCurrency) {
    try {
      const { rate } = await getRate(
        rawCurrency as CurrencyCode,
        targetCurrency,
      );
      priceInTarget = convertMinor(
        estimate.priceMinor,
        rawCurrency,
        targetCurrency,
        rate,
      );
    } catch (err) {
      return {
        ok: false,
        error:
          "FX conversion failed: " +
          (err instanceof Error ? err.message : String(err)),
      };
    }
  }

  const base: EbayRefreshResult = {
    priceCents: priceInTarget,
    currency: targetCurrency,
    rawMinor: estimate.priceMinor,
    rawCurrency,
    confidence: estimate.confidence,
    sampleSize: estimate.sampleSize,
    trimmedCount: estimate.trimmedCount,
    dispersion: estimate.dispersion,
    query,
    totalMatching,
    samples,
    skipped: false,
    held: null,
  };

  if (estimate.confidence === "low" && !opts.acceptLowConfidence) {
    return { ok: true, data: { ...base, skipped: true } };
  }

  const written = await writeCheckedPrice({
    itemId,
    priceCents: priceInTarget,
    currency: targetCurrency,
    source: "ebay",
  });
  base.held = written.held;

  // Fill in a missing picture from the listings we just priced from. Only
  // when the price was accepted (so a low-confidence, possibly mismatched
  // search can't supply the photo) and never over one the user set.
  if (!item.imageUrl && result.imageUrl) {
    await db
      .update(items)
      .set({ imageUrl: result.imageUrl })
      .where(and(eq(items.id, itemId), isNull(items.imageUrl)));
  }

  revalidatePath("/");
  revalidatePath("/items");
  revalidatePath(`/items/${itemId}`);
  return { ok: true, data: base };
}

/** Set or clear the per-item eBay search override. */
export async function setEbayQuery(
  itemId: string,
  query: string | null,
): Promise<ActionResult<null>> {
  const trimmed = query?.trim() ?? "";
  await db
    .update(items)
    .set({ ebayQuery: trimmed.length > 0 ? trimmed : null })
    .where(eq(items.id, itemId));
  revalidatePath(`/items/${itemId}`);
  return { ok: true, data: null };
}

/* ------------------------------------------------------------------ */
/* SNKRDUNK                                                            */
/* ------------------------------------------------------------------ */

export type SnkrdunkRefreshResult = {
  priceCents: number;
  currency: CurrencyCode;
  /** The ask as SNKRDUNK shows it (US cents) before FX conversion. */
  rawMinor: number;
  grade: SnkrdunkGradeKey;
  /** The card's title on the SNKRDUNK page: the quick way to spot a wrong link. */
  title: string | null;
  /**
   * False when the ask was read but not stored, because the slab is valued at the
   * last sale you entered (see `setSnkrdunkSale`).
   */
  saved: boolean;
  /** Set when the ask moved so much from the last SNKRDUNK price that it was held, not stored. */
  held: HeldPrice | null;
};

/**
 * An amount in the item's tracking currency (its first transaction's, else the
 * amount's own), converted at today's rate.
 */
async function toTrackingCurrency(
  itemId: string,
  minor: number,
  from: CurrencyCode,
): Promise<
  | { ok: true; currency: CurrencyCode; minor: number }
  | { ok: false; error: string }
> {
  const [tx] = await db
    .select({ currency: transactions.currency })
    .from(transactions)
    .where(eq(transactions.itemId, itemId))
    .limit(1);
  const target = (tx?.currency ?? from) as CurrencyCode;
  if (target === from) return { ok: true, currency: target, minor };
  try {
    const { rate } = await getRate(from, target);
    return {
      ok: true,
      currency: target,
      minor: convertMinor(minor, from, target, rate),
    };
  } catch (err) {
    return {
      ok: false,
      error:
        "FX conversion failed: " +
        (err instanceof Error ? err.message : String(err)),
    };
  }
}

/**
 * Point an item at a SNKRDUNK product and grade. `input` is the pasted page
 * address or the bare id; empty clears the link (the item goes back to
 * TCGplayer / eBay pricing).
 */
export async function setSnkrdunkLink(
  itemId: string,
  input: string,
  grade: string,
): Promise<ActionResult<null>> {
  const text = input.trim();
  if (text === "") {
    await db
      .update(items)
      .set({ snkrdunkId: null, snkrdunkGrade: null, snkrdunkTitle: null })
      .where(eq(items.id, itemId));
  } else {
    const id = parseProductRef(text);
    if (!id) {
      return {
        ok: false,
        error:
          "Paste the SNKRDUNK card page address (…/trading-cards/12345) or just its number.",
      };
    }
    const g = grade === "" ? DEFAULT_SNKRDUNK_GRADE : grade;
    if (!isSnkrdunkGrade(g)) return { ok: false, error: "Unknown grade." };
    const [before] = await db
      .select({ snkrdunkId: items.snkrdunkId })
      .from(items)
      .where(eq(items.id, itemId))
      .limit(1);
    await db
      .update(items)
      .set({
        snkrdunkId: id,
        snkrdunkGrade: g,
        // A different card has a different title: forget the old one until it is read.
        ...(before?.snkrdunkId === id ? {} : { snkrdunkTitle: null }),
      })
      .where(eq(items.id, itemId));
  }
  revalidatePath(`/items/${itemId}`);
  revalidatePath("/items");
  return { ok: true, data: null };
}

/**
 * Price an item from its SNKRDUNK page: the lowest ask for the chosen grade,
 * converted to the item's tracking currency. Nothing is written when there is no
 * ask (grade out of stock) or the page can't be read, so a gap never turns into a
 * wrong price.
 */
export async function refreshPriceFromSnkrdunk(
  itemId: string,
): Promise<ActionResult<SnkrdunkRefreshResult>> {
  const [item] = await db
    .select()
    .from(items)
    .where(eq(items.id, itemId))
    .limit(1);
  if (!item) return { ok: false, error: "Item not found" };
  if (!item.snkrdunkId)
    return { ok: false, error: "No SNKRDUNK link set for this item." };
  const grade = isSnkrdunkGrade(item.snkrdunkGrade ?? "")
    ? (item.snkrdunkGrade as SnkrdunkGradeKey)
    : DEFAULT_SNKRDUNK_GRADE;

  let quote;
  try {
    quote = await fetchQuote(item.snkrdunkId, grade);
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof SnkrdunkError ? err.message : "SNKRDUNK fetch failed",
    };
  }
  // The page's title is kept whether or not it had a price: it is how the link is checked.
  if (quote.title && quote.title !== item.snkrdunkTitle) {
    await db
      .update(items)
      .set({ snkrdunkTitle: quote.title })
      .where(eq(items.id, itemId));
  }
  if (!quote.ok) return { ok: false, error: quote.message };

  const converted = await toTrackingCurrency(
    itemId,
    quote.minor,
    quote.currency,
  );
  if (!converted.ok) return { ok: false, error: converted.error };
  const targetCurrency = converted.currency;
  const priceInTarget = converted.minor;

  // A slab valued at your last sale keeps that price: the ask is shown, not stored.
  const valuedAtSale = isValuedAtSale(item);
  let held: HeldPrice | null = null;
  if (!valuedAtSale) {
    held = (
      await writeCheckedPrice({
        itemId,
        priceCents: priceInTarget,
        currency: targetCurrency,
        source: "snkrdunk",
      })
    ).held;
  }

  revalidatePath("/");
  revalidatePath("/items");
  revalidatePath(`/items/${itemId}`);
  return {
    ok: true,
    data: {
      priceCents: priceInTarget,
      currency: targetCurrency,
      rawMinor: quote.minor,
      grade,
      title: quote.title,
      saved: !valuedAtSale && !held,
      held,
    },
  };
}

/**
 * Record the last sale price you saw in SNKRDUNK's Trading History (it is shown to
 * logged-in users only, so it is typed in) and choose which number values the slab:
 *  - "ask":  the lowest ask from the page (the default). The sale is kept for
 *            reference. Switching back from "sold" re-reads the ask right away.
 *  - "sold": the slab is valued at the sale price. A price row is written now, and
 *            the ask refresh stops overwriting it until you switch back.
 * An empty price clears the sale and goes back to "ask".
 */
export async function setSnkrdunkSale(
  itemId: string,
  input: { price: string; currency: string; soldOn: string; basis: string },
): Promise<ActionResult<{ priced: boolean; note?: string }>> {
  const [item] = await db
    .select()
    .from(items)
    .where(eq(items.id, itemId))
    .limit(1);
  if (!item) return { ok: false, error: "Item not found" };
  if (!item.snkrdunkId)
    return { ok: false, error: "Link the SNKRDUNK card first." };
  const wasSold = item.snkrdunkPriceBasis === "sold";
  const clearing = input.price.trim() === "";
  const basis = clearing ? "ask" : input.basis;
  if (!isSnkrdunkBasis(basis))
    return { ok: false, error: "Unknown valuation basis." };

  let soldMinor: number | null = null;
  let currency: CurrencyCode | null = null;
  let soldOn: string | null = null;
  if (!clearing) {
    const code = input.currency.toUpperCase();
    if (!isSupportedCurrency(code))
      return { ok: false, error: `Unsupported currency: ${code}` };
    currency = code;
    try {
      soldMinor = parseAmountLoose(input.price, code);
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : "Invalid price",
      };
    }
    if (soldMinor <= 0)
      return { ok: false, error: "The sale price must be more than zero." };
    const date = parseSoldOn(input.soldOn, new Date());
    if (!date.ok) return { ok: false, error: date.error };
    soldOn = date.iso;
  }

  await db
    .update(items)
    .set({
      snkrdunkSoldCents: soldMinor,
      snkrdunkSoldCurrency: currency,
      snkrdunkSoldOn: soldOn,
      snkrdunkPriceBasis: clearing ? null : basis,
    })
    .where(eq(items.id, itemId));

  let priced = false;
  let note: string | undefined;
  if (basis === "sold" && soldMinor != null && currency) {
    const converted = await toTrackingCurrency(itemId, soldMinor, currency);
    if (!converted.ok) {
      note = `Saved, but the price was not updated: ${converted.error}`;
    } else {
      await db.insert(marketPrices).values({
        itemId,
        priceCents: converted.minor,
        currency: converted.currency,
        source: "snkrdunk_sold",
      });
      priced = true;
    }
  } else if (wasSold) {
    // Back to the ask: the newest stored price is still the sale, so re-read the ask.
    const res = await refreshPriceFromSnkrdunk(itemId);
    priced = res.ok;
    if (!res.ok)
      note = `Switched to the lowest ask, but it could not be read yet: ${res.error}`;
  }

  revalidatePath("/");
  revalidatePath("/items");
  revalidatePath(`/items/${itemId}`);
  return { ok: true, data: { priced, note } };
}

/** SNKRDUNK asks move slowly and each refresh is a request to a small site. */
const SNKRDUNK_COOLDOWN_MS = 6 * 60 * 60 * 1000;

/* ------------------------------------------------------------------ */
/* Bulk eBay refresh                                                   */
/* ------------------------------------------------------------------ */

export type BulkPriceOutcome = {
  itemId: string;
  itemName: string;
  status: "saved" | "skipped" | "no_data" | "error" | "cooldown" | "held";
  /** Where a saved price came from. TCGplayer is used for catalogue-linked items. */
  source?: "tcgplayer" | "ebay" | "snkrdunk";
  priceCents?: number;
  currency?: string;
  confidence?: EstimateConfidence;
  sampleSize?: number;
  /** Cheapest matched listing — the fastest way to eyeball a bad match. */
  topSampleTitle?: string;
  message?: string;
};

/** Items eligible for a bulk price refresh. */
export type PriceRefreshTarget = { id: string; name: string };

/**
 * How recently an item must have been priced for a bulk run to skip it.
 * Guards the eBay quota against repeated "Update all prices" clicks —
 * asking prices don't move meaningfully inside an hour, so re-fetching
 * is pure waste.
 *
 * Deliberately NOT exported: this is a `"use server"` module, and Next
 * only permits async-function exports from those (a non-function export
 * fails the whole route with "can only export async functions"). The UI
 * doesn't need the raw number — it renders the cooldown from the counts
 * and messages the server returns.
 */
const PRICE_REFRESH_COOLDOWN_MS = 60 * 60 * 1000;

export type RefreshTargets = {
  /** Needs an eBay call and is eligible for a bulk run right now. */
  eligible: PriceRefreshTarget[];
  /** Needs eBay, but was priced within the cooldown window. */
  onCooldown: PriceRefreshTarget[];
  /**
   * Held items the catalogue can price (TCGplayer's market price follows recent
   * sales, so it is used instead of eBay asking prices). No eBay call, no cooldown.
   */
  tcg: PriceRefreshTarget[];
  /**
   * Held items linked to a SNKRDUNK page: priced from its asking price, and only when
   * SNKRDUNK has none from TCGplayer or eBay. The cooldown is applied when they are
   * refreshed.
   */
  snkrdunk: PriceRefreshTarget[];
};

/** Latest market-price timestamp per item. */
async function latestPricedAtByItem(): Promise<Map<string, Date>> {
  const rows = await db.execute<{ item_id: string; last_at: Date }>(sql`
    SELECT item_id::text AS item_id, MAX(fetched_at) AS last_at
    FROM market_prices
    GROUP BY item_id
  `);
  const out = new Map<string, Date>();
  for (const r of Array.from(rows)) out.set(r.item_id, new Date(r.last_at));
  return out;
}

/** Which of these items are linked to a SNKRDUNK page. */
async function snkrdunkLinkedIds(itemIds: string[]): Promise<Set<string>> {
  if (itemIds.length === 0) return new Set();
  const rows = await db
    .select({ id: items.id })
    .from(items)
    .where(
      and(inArray(items.id, itemIds), sql`${items.snkrdunkId} IS NOT NULL`),
    );
  return new Set(rows.map((r) => r.id));
}

/** Which of these linked items are valued at the last sale you entered. */
async function snkrdunkSoldBasisIds(itemIds: string[]): Promise<Set<string>> {
  if (itemIds.length === 0) return new Set();
  const rows = await db
    .select({ id: items.id })
    .from(items)
    .where(
      and(
        inArray(items.id, itemIds),
        eq(items.snkrdunkPriceBasis, "sold"),
        sql`${items.snkrdunkId} IS NOT NULL AND ${items.snkrdunkSoldCents} IS NOT NULL`,
      ),
    );
  return new Set(rows.map((r) => r.id));
}

/** Latest SNKRDUNK-sourced price per item (its own cooldown, whatever else priced it). */
async function latestSnkrdunkPricedAt(
  itemIds: string[],
): Promise<Map<string, Date>> {
  const out = new Map<string, Date>();
  if (itemIds.length === 0) return out;
  const rows = await db
    .select({
      id: marketPrices.itemId,
      at: sql<Date>`MAX(${marketPrices.fetchedAt})`,
    })
    .from(marketPrices)
    .where(
      and(
        inArray(marketPrices.itemId, itemIds),
        eq(marketPrices.source, "snkrdunk"),
      ),
    )
    .groupBy(marketPrices.itemId);
  for (const r of rows) out.set(r.id, new Date(r.at));
  return out;
}

/**
 * Items for the bulk refresh, split into eligible vs cooling down.
 *
 * `heldOnly` (the default) restricts to items you currently hold —
 * there's no point spending quota pricing something you fully sold.
 */
export async function listPriceRefreshTargets(
  heldOnly = true,
): Promise<RefreshTargets> {
  const rows = await db
    .select({ id: items.id, name: items.name })
    .from(items)
    .orderBy(items.name);

  let candidates = rows;
  if (heldOnly) {
    // Held = sum(buy qty) - sum(sell qty) > 0. Computed in SQL to avoid
    // pulling every transaction into JS just to filter a list.
    const held = await db.execute<{ item_id: string }>(sql`
      SELECT item_id::text AS item_id
      FROM transactions
      GROUP BY item_id
      HAVING SUM(CASE WHEN type = 'buy' THEN quantity ELSE -quantity END) > 0
    `);
    const heldIds = new Set(Array.from(held).map((r) => r.item_id));
    candidates = rows.filter((r) => heldIds.has(r.id));
  }

  const lastAt = await latestPricedAtByItem();
  const linked = await snkrdunkLinkedIds(candidates.map((c) => c.id));
  const covered = await tcgCoveredIds(
    candidates.filter((c) => !linked.has(c.id)).map((c) => c.id),
  );
  const cutoff = Date.now() - PRICE_REFRESH_COOLDOWN_MS;
  const eligible: PriceRefreshTarget[] = [];
  const onCooldown: PriceRefreshTarget[] = [];
  const tcg: PriceRefreshTarget[] = [];
  const snkrdunk: PriceRefreshTarget[] = [];
  for (const c of candidates) {
    if (linked.has(c.id)) {
      snkrdunk.push(c);
      continue;
    }
    if (covered.has(c.id)) {
      tcg.push(c);
      continue;
    }
    const at = lastAt.get(c.id);
    if (at && at.getTime() > cutoff) onCooldown.push(c);
    else eligible.push(c);
  }
  return { eligible, onCooldown, tcg, snkrdunk };
}

/**
 * An item linked to SNKRDUNK that SNKRDUNK could not price: use TCGplayer's catalogue
 * price if it covers the item, otherwise eBay. The row is written with the source
 * that really priced it, and the message says why SNKRDUNK did not.
 */
async function fallBackFromSnkrdunk(
  itemId: string,
  itemName: string,
  why: string,
  opts: { acceptLowConfidence?: boolean; newOnly?: boolean },
): Promise<BulkPriceOutcome> {
  const because = `SNKRDUNK: ${why}`;

  const tcg = (await applyCatalogPrices([itemId])).get(itemId);
  if (tcg?.status === "saved") {
    return {
      itemId,
      itemName,
      status: "saved",
      source: "tcgplayer",
      priceCents: tcg.priceCents,
      currency: tcg.currency,
      message: `${because} Used TCGplayer instead.`,
    };
  }
  if (tcg?.status === "held") {
    return {
      itemId,
      itemName,
      status: "held",
      source: "tcgplayer",
      priceCents: tcg.priceCents,
      currency: tcg.currency,
      message: `${because} Used TCGplayer instead. ${describeHold("tcgplayer", tcg.currency, tcg.held)}`,
    };
  }
  if (tcg?.status === "uptodate") {
    return {
      itemId,
      itemName,
      status: "cooldown",
      source: "tcgplayer",
      message: "TCGplayer price is already up to date",
    };
  }

  try {
    const e = await refreshPriceFromEbay(itemId, {
      acceptLowConfidence: opts.acceptLowConfidence,
      newOnly: opts.newOnly,
    });
    if (!e.ok) {
      const noData = e.error.startsWith("Not enough comparable");
      return {
        itemId,
        itemName,
        status: noData ? "no_data" : "error",
        source: "ebay",
        message: `${because} eBay: ${e.error}`,
      };
    }
    const e2 = e.data;
    return {
      itemId,
      itemName,
      status: e2.skipped ? "skipped" : e2.held ? "held" : "saved",
      source: "ebay",
      priceCents: e2.priceCents,
      currency: e2.currency,
      confidence: e2.confidence,
      sampleSize: e2.sampleSize,
      topSampleTitle: e2.samples[0]?.title,
      message: `${because} Used eBay instead.${e2.held ? " " + describeHold("ebay", e2.currency, e2.held) : ""}`,
    };
  } catch (err) {
    return {
      itemId,
      itemName,
      status: "error",
      source: "ebay",
      message: `${because} eBay: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

/**
 * Refresh a chunk of items from eBay. Called repeatedly by the client
 * with small slices so the UI can show progress and the work stays well
 * inside any single request budget.
 *
 * Chunk members run concurrently — eBay's Browse quota is 5000/day and a
 * full portfolio is ~160 calls, so throughput is the only constraint.
 * Low-confidence estimates are reported but NOT written unless
 * `acceptLowConfidence` is set.
 */
export async function refreshPricesForItems(
  itemIds: string[],
  opts: {
    acceptLowConfidence?: boolean;
    newOnly?: boolean;
    /** Bypass the 1-hour cooldown. Off by default so a stale client (or
     * a double-click) can't burn quota re-pricing what it just fetched. */
    ignoreCooldown?: boolean;
  } = {},
): Promise<ActionResult<BulkPriceOutcome[]>> {
  if (itemIds.length === 0) return { ok: true, data: [] };
  if (itemIds.length > 25) {
    return { ok: false, error: "Refresh at most 25 items per call." };
  }

  const rows = await db
    .select({ id: items.id, name: items.name })
    .from(items)
    .where(inArray(items.id, itemIds));
  const nameById = new Map(rows.map((r) => [r.id, r.name]));

  // Enforced here, not just in the target list: the client sends ids it
  // computed on page load, which may be minutes stale by the time a long
  // run reaches the last chunk.
  const lastAt = opts.ignoreCooldown
    ? new Map<string, Date>()
    : await latestPricedAtByItem();
  const cutoff = Date.now() - PRICE_REFRESH_COOLDOWN_MS;

  // Items the catalogue can price take TCGplayer's market price (what the product
  // recently sold for) and never reach eBay (what sellers are asking).
  // Items linked to SNKRDUNK are priced from there first, and skip both of those
  // unless SNKRDUNK has no price (see fallBackFromSnkrdunk).
  const linked = await snkrdunkLinkedIds(itemIds);
  const snkrdunkAt = await latestSnkrdunkPricedAt([...linked]);
  const valuedAtSale = await snkrdunkSoldBasisIds([...linked]);
  const tcgOutcomes = await applyCatalogPrices(
    itemIds.filter((id) => !linked.has(id)),
  );

  const outcomes = await Promise.all(
    itemIds.map(async (itemId): Promise<BulkPriceOutcome> => {
      const itemName = nameById.get(itemId) ?? "(unknown)";
      if (linked.has(itemId)) {
        if (valuedAtSale.has(itemId)) {
          return {
            itemId,
            itemName,
            status: "cooldown",
            source: "snkrdunk",
            message: "Valued at your last SNKRDUNK sale",
          };
        }
        // Cooldown: SNKRDUNK priced it within 6 hours, or anything priced it within the
        // hour (which is what a fallback just did, so a slab SNKRDUNK has no ask for
        // is not looked up on SNKRDUNK and eBay again at every refresh).
        const at = opts.ignoreCooldown ? undefined : snkrdunkAt.get(itemId);
        const anyAt = lastAt.get(itemId);
        const freshSnk = at && Date.now() - at.getTime() < SNKRDUNK_COOLDOWN_MS;
        const freshAny = anyAt && anyAt.getTime() > cutoff;
        if (freshSnk || freshAny) {
          return {
            itemId,
            itemName,
            status: "cooldown",
            source: "snkrdunk",
            message: freshSnk
              ? "SNKRDUNK price is already up to date"
              : "Priced recently: try again in a while",
          };
        }
        const res = await refreshPriceFromSnkrdunk(itemId);
        if (res.ok) {
          return {
            itemId,
            itemName,
            status: res.data.held ? "held" : "saved",
            source: "snkrdunk",
            priceCents: res.data.priceCents,
            currency: res.data.currency,
            message: res.data.held
              ? describeHold("snkrdunk", res.data.currency, res.data.held)
              : undefined,
          };
        }
        // SNKRDUNK has no price (out of stock, unreadable, unreachable): fall back to
        // TCGplayer if the catalogue covers the item, then to eBay.
        return fallBackFromSnkrdunk(itemId, itemName, res.error, opts);
      }
      const fromCatalogue = tcgOutcomes.get(itemId);
      if (fromCatalogue) {
        if (fromCatalogue.status === "saved") {
          return {
            itemId,
            itemName,
            status: "saved",
            source: "tcgplayer",
            priceCents: fromCatalogue.priceCents,
            currency: fromCatalogue.currency,
          };
        }
        if (fromCatalogue.status === "held") {
          return {
            itemId,
            itemName,
            status: "held",
            source: "tcgplayer",
            priceCents: fromCatalogue.priceCents,
            currency: fromCatalogue.currency,
            message: describeHold(
              "tcgplayer",
              fromCatalogue.currency,
              fromCatalogue.held,
            ),
          };
        }
        if (fromCatalogue.status === "uptodate") {
          return {
            itemId,
            itemName,
            status: "cooldown",
            source: "tcgplayer",
            message: "TCGplayer price is already up to date",
          };
        }
        return {
          itemId,
          itemName,
          status: "error",
          source: "tcgplayer",
          message: fromCatalogue.message,
        };
      }
      const priced = lastAt.get(itemId);
      if (priced && priced.getTime() > cutoff) {
        const mins = Math.round(
          (PRICE_REFRESH_COOLDOWN_MS - (Date.now() - priced.getTime())) /
            60_000,
        );
        return {
          itemId,
          itemName,
          status: "cooldown",
          message: `Priced recently — retry in ~${Math.max(1, mins)} min`,
        };
      }
      try {
        const res = await refreshPriceFromEbay(itemId, opts);
        if (!res.ok) {
          // "not enough listings" is an expected outcome, not a failure.
          const noData = res.error.startsWith("Not enough comparable");
          return {
            itemId,
            itemName,
            status: noData ? "no_data" : "error",
            message: res.error,
          };
        }
        const d = res.data;
        return {
          itemId,
          itemName,
          status: d.skipped ? "skipped" : d.held ? "held" : "saved",
          source: "ebay",
          priceCents: d.priceCents,
          currency: d.currency,
          confidence: d.confidence,
          sampleSize: d.sampleSize,
          topSampleTitle: d.samples[0]?.title,
          message: d.held
            ? describeHold("ebay", d.currency, d.held)
            : undefined,
        };
      } catch (err) {
        return {
          itemId,
          itemName,
          status: "error",
          message: err instanceof Error ? err.message : String(err),
        };
      }
    }),
  );

  await recordPriceProblems(outcomes);

  revalidatePath("/");
  revalidatePath("/items");
  revalidatePath("/analytics");
  return { ok: true, data: outcomes };
}

/**
 * Keep, on each item the refresh could not price, the reason and the time (see
 * `calc/price_problem.ts`). This is bookkeeping: it can never fail the refresh itself.
 */
async function recordPriceProblems(
  outcomes: BulkPriceOutcome[],
): Promise<void> {
  const now = new Date();
  const failed: { id: string; note: string }[] = [];
  for (const o of outcomes) {
    const u = problemUpdate(o);
    if (u.kind === "set") failed.push({ id: o.itemId, note: u.note });
  }
  if (failed.length === 0) return;
  try {
    await Promise.all(
      failed.map(({ id, note }) =>
        db
          .update(items)
          .set({ priceProblem: note, priceProblemAt: now })
          .where(eq(items.id, id)),
      ),
    );
  } catch (err) {
    console.error(
      "[prices] could not record why a price was not updated:",
      err,
    );
  }
}
