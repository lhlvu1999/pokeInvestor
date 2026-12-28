"use server";

import { MAX_TAG_LENGTH, MAX_TAGS_PER_ITEM } from "@/lib/calc/set_tags";
import {
  DEFAULT_SNKRDUNK_GRADE,
  isSnkrdunkGrade,
  parseProductRef,
} from "@/lib/calc/snkrdunk";
import { revalidatePath } from "next/cache";
import { and, asc, desc, eq, ne, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import {
  items,
  marketPrices,
  transactions,
  type Item,
  type MarketPrice,
  type Transaction,
} from "@/db/schema";
import {
  computeHoldings,
  oldestHeldAt,
  valueHoldings,
  type ItemValuation,
} from "@/lib/calc/holdings";
import { parsePopulation } from "@/lib/calc/psa_pop";
import { itemMatchKey } from "@/lib/import";
import { populationColumns } from "./psa_population";
import { getCostMethod } from "./settings";
import {
  attachCatalogProduct,
  findConfidentSealed,
  type LinkSummary,
} from "./catalog_attach";

const itemSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(200),
  setCode: z.string().trim().max(50).optional().or(z.literal("")),
  cardNumber: z.string().trim().max(50).optional().or(z.literal("")),
  imageUrl: z.string().trim().url().optional().or(z.literal("")),
  sourceUrl: z.string().trim().url().optional().or(z.literal("")),
  pricechartingId: z.string().trim().max(50).optional().or(z.literal("")),
  note: z.string().trim().max(2000).optional().or(z.literal("")),
  /** The PSA certificate number of a slab (digits), from the PSA lookup. */
  psaCert: z
    .string()
    .trim()
    .regex(/^\d{6,10}$/, "That is not a PSA certificate number.")
    .optional()
    .or(z.literal("")),
  /** PSA's population for the slab, from the same lookup (checked before it is stored). */
  psaPopulation: z.unknown().optional(),
  /** Tags to start the item with (e.g. "slab"). */
  tags: z
    .array(z.string().trim().toLowerCase().min(1).max(MAX_TAG_LENGTH))
    .max(MAX_TAGS_PER_ITEM)
    .optional(),
  /** Link a SNKRDUNK card and grade now, so a slab is priced from its lowest ask. */
  snkrdunk: z
    .object({ ref: z.string().trim(), grade: z.string().trim() })
    .optional(),
  /** A catalogue product or card the person picked: the item is linked to it. */
  catalogProductId: z.number().int().positive().optional(),
  /**
   * With no product picked, link the item when its name is clearly one sealed
   * product (the same rule as the daily sync). Off for a person who unlinked it.
   */
  autoLink: z.boolean().optional(),
});

function toNullable(v: string | undefined): string | null {
  return v && v.length > 0 ? v : null;
}

export type CreateItemInput = z.input<typeof itemSchema>;

export type ActionResult<T> =
  { ok: true; data: T } | { ok: false; error: string };

export async function createItem(
  input: CreateItemInput,
): Promise<ActionResult<Item & { link: LinkSummary | null }>> {
  const parsed = itemSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid" };
  }

  // A SNKRDUNK card to link now: an address or number, and a grade (PSA 10 if blank).
  let snkrdunkId: string | null = null;
  let snkrdunkGrade: string | null = null;
  if (parsed.data.snkrdunk && parsed.data.snkrdunk.ref !== "") {
    snkrdunkId = parseProductRef(parsed.data.snkrdunk.ref);
    if (!snkrdunkId) {
      return {
        ok: false,
        error:
          "Paste the SNKRDUNK card page address (…/trading-cards/12345) or just its number.",
      };
    }
    snkrdunkGrade = parsed.data.snkrdunk.grade || DEFAULT_SNKRDUNK_GRADE;
    if (!isSnkrdunkGrade(snkrdunkGrade)) {
      return { ok: false, error: "Unknown SNKRDUNK grade." };
    }
  }

  const [created] = await db
    .insert(items)
    .values({
      name: parsed.data.name,
      setCode: toNullable(parsed.data.setCode),
      cardNumber: toNullable(parsed.data.cardNumber),
      imageUrl: toNullable(parsed.data.imageUrl),
      sourceUrl: toNullable(parsed.data.sourceUrl),
      pricechartingId: toNullable(parsed.data.pricechartingId),
      note: toNullable(parsed.data.note),
      psaCert: toNullable(parsed.data.psaCert),
      // Only with a certificate: a population belongs to a slab that has one.
      ...(toNullable(parsed.data.psaCert)
        ? populationColumns(parsePopulation(parsed.data.psaPopulation))
        : {}),
      ...(parsed.data.tags ? { tags: [...new Set(parsed.data.tags)] } : {}),
      snkrdunkId,
      snkrdunkGrade,
    })
    .returning();

  // Link to the catalogue now, so the item counts in its set's analytics straight
  // away. A failure here never loses the item: it is just left unlinked.
  let link: LinkSummary | null = null;
  try {
    if (parsed.data.catalogProductId != null) {
      link = await attachCatalogProduct(
        created.id,
        parsed.data.catalogProductId,
        "picked",
      );
    } else if (parsed.data.autoLink) {
      const productId = await findConfidentSealed(created.name, created.tags);
      if (productId != null)
        link = await attachCatalogProduct(created.id, productId, "auto");
    }
  } catch (err) {
    console.error("createItem: catalogue link failed", err);
  }

  revalidatePath("/items");
  revalidatePath("/catalog", "layout");
  revalidatePath("/analytics", "layout");
  revalidatePath("/");
  return { ok: true, data: { ...created, link } };
}

export async function deleteItem(id: string): Promise<ActionResult<Item>> {
  const [existing] = await db
    .select()
    .from(items)
    .where(eq(items.id, id))
    .limit(1);
  if (!existing) return { ok: false, error: "Item not found" };
  await db.delete(items).where(eq(items.id, id));
  revalidatePath("/items");
  revalidatePath("/");
  return { ok: true, data: existing };
}

/**
 * Merge `sourceId` into `targetId`: move every transaction, market
 * price, insight-mention, and alias from source to target, then delete
 * source. Refuses if the two items don't share a currency (would
 * corrupt holdings math). Wrapped in a single transaction so a
 * partial-merge can't leave the DB inconsistent.
 */
export async function mergeItems(
  sourceId: string,
  targetId: string,
): Promise<ActionResult<{ targetId: string }>> {
  if (sourceId === targetId) {
    return { ok: false, error: "Source and target must differ." };
  }
  const [source] = await db
    .select()
    .from(items)
    .where(eq(items.id, sourceId))
    .limit(1);
  const [target] = await db
    .select()
    .from(items)
    .where(eq(items.id, targetId))
    .limit(1);
  if (!source || !target) return { ok: false, error: "Item not found." };

  // Currency check: gather distinct currencies across both items' txs.
  const allTxs = await db
    .select()
    .from(transactions)
    .where(sql`item_id in (${sourceId}, ${targetId})`);
  const currencies = new Set(allTxs.map((t) => t.currency));
  if (currencies.size > 1) {
    return {
      ok: false,
      error: `Currency mismatch: ${Array.from(currencies).join(" vs ")}. Items must share a currency to merge.`,
    };
  }

  // Alias merge — dedupe case-insensitively. The source's name becomes
  // an alias on the target so future mentions of the old name still
  // resolve. Skip if it's already an alias or matches the target name.
  const existingAliases = new Set(
    (target.aliases ?? []).map((a) => a.toLowerCase()),
  );
  const nextAliases = [...(target.aliases ?? [])];
  const push = (a: string) => {
    const key = a.trim().toLowerCase();
    if (!key || key === target.name.toLowerCase() || existingAliases.has(key))
      return;
    existingAliases.add(key);
    nextAliases.push(a.trim());
  };
  push(source.name);
  for (const a of source.aliases ?? []) push(a);

  // Tag merge — union.
  const nextTags = Array.from(
    new Set([...(target.tags ?? []), ...(source.tags ?? [])]),
  );

  try {
    await db.transaction(async (tx) => {
      await tx.execute(
        sql`update transactions set item_id = ${targetId} where item_id = ${sourceId}`,
      );
      await tx.execute(
        sql`update market_prices set item_id = ${targetId} where item_id = ${sourceId}`,
      );
      await tx.execute(
        sql`update youtube_insight_mentions set item_id = ${targetId} where item_id = ${sourceId}`,
      );
      await tx
        .update(items)
        .set({ aliases: nextAliases, tags: nextTags })
        .where(eq(items.id, targetId));
      await tx.delete(items).where(eq(items.id, sourceId));
    });
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error ? `Merge failed: ${err.message}` : "Merge failed",
    };
  }

  revalidatePath("/items");
  revalidatePath("/");
  revalidatePath(`/items/${targetId}`);
  return { ok: true, data: { targetId } };
}

/**
 * Re-insert a previously deleted item. Called by the toast "Undo"
 * handler within a few seconds of `deleteItem`. Preserves the original
 * `id` so any orphaned mentions (which are `on delete set null`) can
 * theoretically re-link if the row didn't have transactions — in
 * practice cascade-deleted transactions and market_prices are gone.
 */
export async function restoreItem(item: Item): Promise<ActionResult<Item>> {
  try {
    await db.insert(items).values(item);
  } catch (err) {
    return {
      ok: false,
      error:
        err instanceof Error
          ? `Could not restore: ${err.message}`
          : "Could not restore item",
    };
  }
  revalidatePath("/items");
  revalidatePath("/");
  return { ok: true, data: item };
}

/**
 * Replace an item's tags. Tags are normalized: trimmed, lowercased,
 * deduplicated, max 40 chars per tag (set names run long), max 12 tags per item.
 */
export async function setItemTags(
  id: string,
  rawTags: string[],
): Promise<ActionResult<string[]>> {
  if (!Array.isArray(rawTags)) {
    return { ok: false, error: "Invalid tags" };
  }
  const normalized = Array.from(
    new Set(
      rawTags
        .map((t) => t.trim().toLowerCase())
        .filter((t) => t.length > 0 && t.length <= MAX_TAG_LENGTH),
    ),
  ).slice(0, MAX_TAGS_PER_ITEM);

  await db.update(items).set({ tags: normalized }).where(eq(items.id, id));
  revalidatePath("/items");
  revalidatePath("/");
  revalidatePath(`/items/${id}`);
  return { ok: true, data: normalized };
}

/** Normalize one alias string: trim, lowercase, collapse whitespace. */
function normalizeAlias(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+/g, " ");
}

/**
 * Replace an item's aliases. Aliases are normalized: trimmed, lowercased,
 * whitespace-collapsed, deduplicated, max 120 chars per alias, max 30 per
 * item. Aliases that coincide with the item's name are silently dropped
 * (no point storing what the matcher already checks against).
 */
export async function setItemAliases(
  id: string,
  rawAliases: string[],
): Promise<ActionResult<string[]>> {
  if (!Array.isArray(rawAliases)) {
    return { ok: false, error: "Invalid aliases" };
  }
  // Need the item's canonical name to skip self-aliases.
  const [item] = await db
    .select({ name: items.name })
    .from(items)
    .where(eq(items.id, id))
    .limit(1);
  if (!item) return { ok: false, error: "Item not found" };
  const canonical = normalizeAlias(item.name);

  const normalized = Array.from(
    new Set(
      rawAliases
        .map(normalizeAlias)
        .filter((s) => s.length > 0 && s.length <= 120 && s !== canonical),
    ),
  ).slice(0, 30);

  await db.update(items).set({ aliases: normalized }).where(eq(items.id, id));
  revalidatePath("/items");
  revalidatePath("/");
  revalidatePath(`/items/${id}`);
  revalidatePath("/admin/mentions");
  revalidatePath("/insights");
  return { ok: true, data: normalized };
}

/**
 * Append one alias to an item (idempotent — duplicates are dropped).
 * Used by /admin/mentions when the user opts to "remember this raw name as
 * an alias" while linking an unmatched mention. Returns the resulting
 * alias list.
 */
export async function addItemAlias(
  id: string,
  rawAlias: string,
): Promise<ActionResult<string[]>> {
  const alias = normalizeAlias(rawAlias);
  if (alias.length === 0) return { ok: false, error: "Empty alias" };
  if (alias.length > 120) return { ok: false, error: "Alias too long" };

  const [item] = await db
    .select({ name: items.name, aliases: items.aliases })
    .from(items)
    .where(eq(items.id, id))
    .limit(1);
  if (!item) return { ok: false, error: "Item not found" };
  if (alias === normalizeAlias(item.name)) {
    // The matcher already covers the canonical name — no-op.
    return { ok: true, data: item.aliases };
  }
  if (item.aliases.includes(alias)) return { ok: true, data: item.aliases };
  if (item.aliases.length >= 30) {
    return { ok: false, error: "Alias limit reached (30)" };
  }
  const next = [...item.aliases, alias];
  await db.update(items).set({ aliases: next }).where(eq(items.id, id));
  revalidatePath(`/items/${id}`);
  revalidatePath("/admin/mentions");
  revalidatePath("/insights");
  return { ok: true, data: next };
}

/**
 * Returns every distinct tag in the system, sorted alphabetically.
 * Cheap enough for an MVP at the user's scale.
 */
export async function listAllTags(): Promise<string[]> {
  const rows = await db.select({ tags: items.tags }).from(items);
  const set = new Set<string>();
  for (const r of rows) {
    for (const t of r.tags) set.add(t);
  }
  return Array.from(set).sort();
}

const renameSchema = z.object({
  id: z.string().uuid(),
  newName: z.string().trim().min(1, "Name cannot be empty").max(200),
});

export type RenameItemInput = z.input<typeof renameSchema>;
export type RenameItemResult = {
  /** ID of the resulting item (may differ from input.id when merged into another). */
  itemId: string;
  /** True when the rename merged into an existing item with the same case-insensitive name. */
  merged: boolean;
};

/**
 * Rename an item. If the new name matches another item case-insensitively
 * (after trimming + Unicode normalization), this merges the source item's
 * transactions and prices into the target and deletes the source.
 *
 * Currency invariant: rejects merges that would put two currencies on one item.
 */
export async function renameItem(
  input: RenameItemInput,
): Promise<ActionResult<RenameItemResult>> {
  const parsed = renameSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid" };
  }
  const { id, newName } = parsed.data;
  const newKey = itemMatchKey(newName);

  return db.transaction(async (tx) => {
    const [source] = await tx
      .select()
      .from(items)
      .where(eq(items.id, id))
      .limit(1);
    if (!source) return { ok: false as const, error: "Item not found" };

    if (itemMatchKey(source.name) === newKey) {
      // Same key; just update the display string (e.g. capitalisation tweak).
      if (source.name === newName) {
        return { ok: true as const, data: { itemId: id, merged: false } };
      }
      await tx.update(items).set({ name: newName }).where(eq(items.id, id));
      revalidatePath("/items");
      revalidatePath("/");
      revalidatePath(`/items/${id}`);
      return { ok: true as const, data: { itemId: id, merged: false } };
    }

    // Look for another item with the matching key.
    const allOthers = await tx.select().from(items).where(ne(items.id, id));
    const target = allOthers.find((it) => itemMatchKey(it.name) === newKey);

    if (!target) {
      // Plain rename, no merge.
      await tx.update(items).set({ name: newName }).where(eq(items.id, id));
      revalidatePath("/items");
      revalidatePath("/");
      revalidatePath(`/items/${id}`);
      return { ok: true as const, data: { itemId: id, merged: false } };
    }

    // Merge: enforce currency consistency before moving transactions.
    const [sourceCur] = await tx
      .select({ currency: transactions.currency })
      .from(transactions)
      .where(eq(transactions.itemId, id))
      .limit(1);
    const [targetCur] = await tx
      .select({ currency: transactions.currency })
      .from(transactions)
      .where(eq(transactions.itemId, target.id))
      .limit(1);
    if (sourceCur && targetCur && sourceCur.currency !== targetCur.currency) {
      return {
        ok: false as const,
        error: `Cannot merge: source is in ${sourceCur.currency}, target is in ${targetCur.currency}.`,
      };
    }

    // Reparent transactions and prices, then delete the source item.
    await tx
      .update(transactions)
      .set({ itemId: target.id })
      .where(eq(transactions.itemId, id));
    await tx
      .update(marketPrices)
      .set({ itemId: target.id })
      .where(and(eq(marketPrices.itemId, id)));
    await tx.delete(items).where(eq(items.id, id));

    revalidatePath("/items");
    revalidatePath("/");
    revalidatePath(`/items/${target.id}`);
    return {
      ok: true as const,
      data: { itemId: target.id, merged: true },
    };
  });
}

/**
 * The newest stored price of every item, by one index lookup per item (the (item, time)
 * index answers "newest row for this item" without reading the rest), so the cost does not
 * grow with the price history, which gains a row per item per refresh. It used to read the
 * whole history on most pages and keep the first row per item.
 */
async function getLatestPricesByItem(): Promise<Map<string, MarketPrice>> {
  const latest = db
    .select()
    .from(marketPrices)
    .where(eq(marketPrices.itemId, items.id))
    .orderBy(desc(marketPrices.fetchedAt))
    .limit(1)
    .as("latest");
  const rows = await db
    .select({
      id: latest.id,
      itemId: latest.itemId,
      priceCents: latest.priceCents,
      currency: latest.currency,
      source: latest.source,
      fetchedAt: latest.fetchedAt,
    })
    .from(items)
    .innerJoinLateral(latest, sql`true`);
  return new Map(rows.map((r) => [r.itemId, r]));
}

export type ItemWithValuation = {
  item: Item;
  valuation: ItemValuation;
  latestPrice: MarketPrice | null;
  /** Timestamp of the most recent transaction, or null if none. Feeds
   * the "recently-touched first" default sort on the items list. */
  lastTxAt: Date | null;
  /** When the oldest unit still held was bought; null when nothing is held. */
  oldestHeldAt: Date | null;
};

export async function listItemsWithValuations(): Promise<ItemWithValuation[]> {
  const allItems = await db.select().from(items).orderBy(asc(items.name));
  if (allItems.length === 0) return [];

  const allTxs = await db.select().from(transactions);
  const byItem = new Map<string, Transaction[]>();
  for (const tx of allTxs) {
    const list = byItem.get(tx.itemId) ?? [];
    list.push(tx);
    byItem.set(tx.itemId, list);
  }

  const latestPrices = await getLatestPricesByItem();
  const method = await getCostMethod();

  return allItems.map((item) => {
    const itemTxs = byItem.get(item.id) ?? [];
    const snap = computeHoldings(itemTxs, method);
    const latestPrice = latestPrices.get(item.id) ?? null;
    const lastTxAt =
      itemTxs.length === 0
        ? null
        : new Date(Math.max(...itemTxs.map((t) => t.occurredAt.getTime())));
    return {
      item,
      valuation: valueHoldings(snap, latestPrice?.priceCents ?? null),
      latestPrice,
      lastTxAt,
      oldestHeldAt: oldestHeldAt(itemTxs, method),
    };
  });
}

export type ItemDetail = ItemWithValuation & {
  transactions: Transaction[];
};

export async function getItemDetail(id: string): Promise<ItemDetail | null> {
  const [item] = await db.select().from(items).where(eq(items.id, id)).limit(1);
  if (!item) return null;

  const itemTxs = await db
    .select()
    .from(transactions)
    .where(eq(transactions.itemId, id))
    .orderBy(desc(transactions.occurredAt));

  const [latestPrice = null] = await db
    .select()
    .from(marketPrices)
    .where(eq(marketPrices.itemId, id))
    .orderBy(desc(marketPrices.fetchedAt))
    .limit(1);

  const method = await getCostMethod();
  const snap = computeHoldings(itemTxs, method);
  const valuation = valueHoldings(snap, latestPrice?.priceCents ?? null);
  const lastTxAt =
    itemTxs.length === 0
      ? null
      : new Date(Math.max(...itemTxs.map((t) => t.occurredAt.getTime())));

  return {
    item,
    valuation,
    latestPrice,
    lastTxAt,
    oldestHeldAt: oldestHeldAt(itemTxs, method),
    transactions: itemTxs,
  };
}
