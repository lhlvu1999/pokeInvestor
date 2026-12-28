"use server";

/**
 * Server actions for the Crypto page: find a coin, log a buy or sell, delete one,
 * add or remove a price watch, refresh prices. Everything is in US dollars.
 */

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { cryptoTransactions, cryptoWatches } from "@/db/schema";
import { isCoinId, type CoinHit } from "@/lib/calc/coingecko";
import { CoinGeckoError, fetchHistory, searchCoins } from "@/lib/coingecko";
import type { ChartPoint } from "@/lib/calc/crypto_chart";
import { parseAmountLoose } from "@/lib/currency";
import type { ActionResult } from "./items";
import { primeAssetPrice, refreshCryptoPrices, type CryptoRefresh } from "./crypto";
import { ensureAsset } from "./crypto_assets";

const PATH = "/crypto";

const coin = {
  coinId: z.string().trim().refine(isCoinId, "Pick a coin from the search results."),
  symbol: z.string().trim().min(1).max(30),
  name: z.string().trim().min(1).max(120),
};

/** A positive number typed by a person: commas allowed, no exponent form. */
function positive(text: string, label: string): number | string {
  const t = text.trim().replace(/,/g, "");
  if (!/^\d+(\.\d+)?$/.test(t)) return `${label} must be a number above zero.`;
  const n = Number(t);
  if (!Number.isFinite(n) || n <= 0) return `${label} must be above zero.`;
  return n;
}

const first = (e: z.ZodError) => e.issues[0]?.message ?? "Invalid";

export async function searchCryptoCoins(
  query: string,
): Promise<ActionResult<CoinHit[]>> {
  try {
    return { ok: true, data: await searchCoins(query) };
  } catch (err) {
    const error = err instanceof CoinGeckoError ? err.message : "Search failed.";
    return { ok: false, error };
  }
}

const txSchema = z.object({
  ...coin,
  type: z.enum(["buy", "sell"]),
  quantity: z.string(),
  /** Total US dollars paid (fees included) or received (net of fees). */
  amount: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date."),
  note: z.string().trim().max(500).optional(),
});

export async function addCryptoTransaction(
  input: z.input<typeof txSchema>,
): Promise<ActionResult<{ id: string }>> {
  const parsed = txSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: first(parsed.error) };
  const d = parsed.data;

  const quantity = positive(d.quantity, "Quantity");
  if (typeof quantity === "string") return { ok: false, error: quantity };
  let totalCents: number;
  try {
    totalCents = parseAmountLoose(d.amount, "USD");
  } catch {
    return { ok: false, error: "Amount must be US dollars, like 1250.00." };
  }
  if (!(totalCents > 0)) return { ok: false, error: "Amount must be above zero." };
  if (d.date > new Date().toISOString().slice(0, 10)) {
    return { ok: false, error: "That date is in the future." };
  }

  const created = await ensureAsset(d);
  const [row] = await db
    .insert(cryptoTransactions)
    .values({
      assetId: d.coinId,
      type: d.type,
      quantity,
      totalCents,
      occurredOn: d.date,
      note: d.note || null,
    })
    .returning({ id: cryptoTransactions.id });
  if (created) await primeAssetPrice(d.coinId);
  revalidatePath(PATH);
  return { ok: true, data: { id: row.id } };
}

export async function deleteCryptoTransaction(id: string): Promise<ActionResult<null>> {
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Unknown transaction." };
  await db.delete(cryptoTransactions).where(eq(cryptoTransactions.id, id));
  revalidatePath(PATH);
  return { ok: true, data: null };
}

const watchSchema = z.object({
  ...coin,
  direction: z.enum(["below", "above"]),
  target: z.string(),
  note: z.string().trim().max(500).optional(),
});

export async function addCryptoWatch(
  input: z.input<typeof watchSchema>,
): Promise<ActionResult<{ id: string }>> {
  const parsed = watchSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: first(parsed.error) };
  const d = parsed.data;
  const target = positive(d.target, "Target price");
  if (typeof target === "string") return { ok: false, error: target };

  const created = await ensureAsset(d);
  const [row] = await db
    .insert(cryptoWatches)
    .values({ assetId: d.coinId, direction: d.direction, targetUsd: target, note: d.note || null })
    .returning({ id: cryptoWatches.id });
  if (created) await primeAssetPrice(d.coinId);
  revalidatePath(PATH);
  return { ok: true, data: { id: row.id } };
}

export async function deleteCryptoWatch(id: string): Promise<ActionResult<null>> {
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Unknown watch." };
  await db.delete(cryptoWatches).where(eq(cryptoWatches.id, id));
  revalidatePath(PATH);
  return { ok: true, data: null };
}

export async function refreshCryptoPricesNow(): Promise<CryptoRefresh> {
  const res = await refreshCryptoPrices();
  revalidatePath(PATH);
  return res;
}

/** Price history for the monitor chart. Read-only. */
export async function getCoinHistory(
  coinId: string,
  days: number,
): Promise<ActionResult<ChartPoint[]>> {
  try {
    return { ok: true, data: await fetchHistory(coinId, days) };
  } catch (err) {
    const error = err instanceof CoinGeckoError ? err.message : "Could not load the chart.";
    return { ok: false, error };
  }
}
