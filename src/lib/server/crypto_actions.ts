"use server";

/**
 * Server actions for the Crypto page: find a coin, log a buy or sell, change or delete
 * one, add or remove a price watch, refresh prices. Everything is in US dollars.
 */

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { cryptoTransactions, cryptoWatches } from "@/db/schema";
import { isCoinId, type CoinHit } from "@/lib/calc/coingecko";
import { CoinGeckoError, fetchHistory, searchCoins } from "@/lib/coingecko";
import type { ChartPoint } from "@/lib/calc/crypto_chart";
import { readTrade } from "@/lib/calc/crypto_trade";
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
  /** Whether `money` is US dollars for one coin, or in all: paid (fees included) or received (net of fees). */
  basis: z.enum(["price", "total"]),
  money: z.string(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick a date."),
  note: z.string().trim().max(500).optional(),
});

type TxInput = z.input<typeof txSchema>;

/** The furthest date it can be anywhere: the server may not be in your time zone, and your today is not its future. */
const latestToday = () => new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10);

/** Check what the form sent, for a new trade and for a changed one alike. */
function readTx(input: TxInput) {
  const parsed = txSchema.safeParse(input);
  if (!parsed.success) return { ok: false as const, error: first(parsed.error) };
  const d = parsed.data;
  const read = readTrade(d);
  if (!read.ok) return read;
  if (d.date > latestToday()) return { ok: false as const, error: "That date is in the future." };
  return { ok: true as const, d, values: { assetId: d.coinId, type: d.type, ...read.trade, occurredOn: d.date } };
}

export async function addCryptoTransaction(input: TxInput): Promise<ActionResult<{ id: string }>> {
  const tx = readTx(input);
  if (!tx.ok) return tx;
  const created = await ensureAsset(tx.d);
  const [row] = await db
    .insert(cryptoTransactions)
    .values({ ...tx.values, note: tx.d.note || null })
    .returning({ id: cryptoTransactions.id });
  if (created) await primeAssetPrice(tx.d.coinId);
  revalidatePath(PATH);
  return { ok: true, data: { id: row.id } };
}

/** Replace what was logged for one buy or sell. Its note stays unless a new one is sent. */
export async function updateCryptoTransaction(id: string, input: TxInput): Promise<ActionResult<{ id: string }>> {
  const gone = { ok: false as const, error: "That buy or sell is no longer there. Reload the page." };
  if (!z.string().uuid().safeParse(id).success) return gone;
  const tx = readTx(input);
  if (!tx.ok) return tx;
  const same = eq(cryptoTransactions.id, id);
  // Looked up first, so that changing a deleted trade does not leave a new coin behind.
  if ((await db.select({ id: cryptoTransactions.id }).from(cryptoTransactions).where(same)).length === 0) return gone;
  const created = await ensureAsset(tx.d);
  const rows = await db
    .update(cryptoTransactions)
    .set({ ...tx.values, ...(tx.d.note === undefined ? {} : { note: tx.d.note || null }) })
    .where(same)
    .returning({ id: cryptoTransactions.id });
  if (rows.length === 0) return gone;
  if (created) await primeAssetPrice(tx.d.coinId);
  revalidatePath(PATH);
  return { ok: true, data: { id } };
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
