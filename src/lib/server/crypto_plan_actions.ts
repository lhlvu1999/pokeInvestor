"use server";

/**
 * Server actions for the Plan page: set or remove a target share, save or delete a note on a
 * coin. All of it is your own input; nothing is suggested.
 */

import { revalidatePath } from "next/cache";
import { eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db/client";
import { cryptoPlans, cryptoTargets } from "@/db/schema";
import { isCoinId } from "@/lib/calc/coingecko";
import { cleanNote, isHorizon } from "@/lib/calc/crypto_plan";
import { checkSum, parsePercent } from "@/lib/calc/crypto_targets";
import type { ActionResult } from "./items";
import { ensureAsset } from "./crypto_assets";
import { targetPcts } from "./crypto_plan";

const PATH = "/crypto/plan";

const coin = {
  coinId: z.string().trim().refine(isCoinId, "Pick a coin from the search results."),
  symbol: z.string().trim().min(1).max(30),
  name: z.string().trim().min(1).max(120),
};

const first = (e: z.ZodError) => e.issues[0]?.message ?? "Invalid";

const targetSchema = z.object({ ...coin, pct: z.string() });

export async function setCryptoTarget(input: z.input<typeof targetSchema>): Promise<ActionResult<null>> {
  const parsed = targetSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: first(parsed.error) };
  const d = parsed.data;
  const pct = parsePercent(d.pct);
  if (typeof pct === "string") return { ok: false, error: pct };

  const others = [...(await targetPcts())].filter(([id]) => id !== d.coinId).map(([, v]) => v);
  const over = checkSum(others, pct);
  if (over) return { ok: false, error: over };

  await ensureAsset(d);
  await db
    .insert(cryptoTargets)
    .values({ assetId: d.coinId, targetPct: pct })
    .onConflictDoUpdate({ target: cryptoTargets.assetId, set: { targetPct: pct, updatedAt: new Date() } });
  revalidatePath(PATH);
  return { ok: true, data: null };
}

export async function removeCryptoTarget(coinId: string): Promise<ActionResult<null>> {
  if (!isCoinId(coinId)) return { ok: false, error: "Unknown coin." };
  await db.delete(cryptoTargets).where(eq(cryptoTargets.assetId, coinId));
  revalidatePath(PATH);
  return { ok: true, data: null };
}

const planSchema = z.object({
  ...coin,
  horizon: z.string().refine(isHorizon, "Pick a time horizon."),
  thesis: z.string(),
  exitIf: z.string(),
  /** YYYY-MM-DD, or empty for no review date. */
  reviewOn: z.string().regex(/^(\d{4}-\d{2}-\d{2})?$/, "Pick a valid review date."),
});

export async function saveCryptoPlan(input: z.input<typeof planSchema>): Promise<ActionResult<null>> {
  const parsed = planSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: first(parsed.error) };
  const d = parsed.data;
  const thesis = cleanNote(d.thesis);
  const exitIf = cleanNote(d.exitIf);
  if (!thesis && !exitIf) return { ok: false, error: "Write something in your reason or in what would change your mind." };
  if (d.reviewOn && Number.isNaN(Date.parse(`${d.reviewOn}T00:00:00Z`))) return { ok: false, error: "Pick a valid review date." };

  await ensureAsset(d);
  const values = { horizon: d.horizon, thesis, exitIf, reviewOn: d.reviewOn || null };
  await db
    .insert(cryptoPlans)
    .values({ assetId: d.coinId, ...values })
    .onConflictDoUpdate({ target: cryptoPlans.assetId, set: { ...values, updatedAt: new Date() } });
  revalidatePath(PATH);
  revalidatePath(`/crypto/coin/${d.coinId}`);
  return { ok: true, data: null };
}

export async function deleteCryptoPlan(coinId: string): Promise<ActionResult<null>> {
  if (!isCoinId(coinId)) return { ok: false, error: "Unknown coin." };
  await db.delete(cryptoPlans).where(eq(cryptoPlans.assetId, coinId));
  revalidatePath(PATH);
  revalidatePath(`/crypto/coin/${coinId}`);
  return { ok: true, data: null };
}
