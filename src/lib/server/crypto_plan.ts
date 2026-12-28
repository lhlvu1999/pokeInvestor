/**
 * Loads the Plan page: your targets against what you hold, and your own notes. A plain module
 * (not "use server"). Everything shown is something you entered, plus today's values.
 */

import { asc, eq } from "drizzle-orm";
import { db } from "@/db/client";
import { cryptoAssets, cryptoPlans, cryptoTargets } from "@/db/schema";
import { allocationDrift, type DriftReport } from "@/lib/calc/crypto_targets";
import { reviewStatus, type ReviewStatus } from "@/lib/calc/crypto_plan";
import { getCryptoOverview } from "./crypto";

export type PlanView = {
  assetId: string;
  symbol: string;
  name: string;
  horizon: string;
  thesis: string;
  exitIf: string;
  reviewOn: string | null;
  review: ReviewStatus;
  updatedAt: Date;
  held: boolean;
};

export type PlanPage = {
  report: DriftReport;
  plans: PlanView[];
  /** Prices are missing for these held coins, so their value is not in the shares. */
  unpriced: number;
};

export const todayIso = () => new Date().toISOString().slice(0, 10);

/** Existing targets as percent by coin id (for checking the 100% total). */
export async function targetPcts(): Promise<Map<string, number>> {
  const rows = await db.select().from(cryptoTargets);
  return new Map(rows.map((r) => [r.assetId, r.targetPct]));
}

export async function loadPlanPage(today = todayIso()): Promise<PlanPage> {
  const [o, targetRows, planRows] = await Promise.all([
    getCryptoOverview(),
    db
      .select({ pct: cryptoTargets.targetPct, id: cryptoAssets.id, symbol: cryptoAssets.symbol, name: cryptoAssets.name })
      .from(cryptoTargets)
      .innerJoin(cryptoAssets, eq(cryptoAssets.id, cryptoTargets.assetId)),
    db
      .select({
        assetId: cryptoPlans.assetId,
        horizon: cryptoPlans.horizon,
        thesis: cryptoPlans.thesis,
        exitIf: cryptoPlans.exitIf,
        reviewOn: cryptoPlans.reviewOn,
        updatedAt: cryptoPlans.updatedAt,
        symbol: cryptoAssets.symbol,
        name: cryptoAssets.name,
      })
      .from(cryptoPlans)
      .innerJoin(cryptoAssets, eq(cryptoAssets.id, cryptoPlans.assetId))
      .orderBy(asc(cryptoPlans.reviewOn)),
  ]);

  const heldIds = new Set(o.holdings.map((h) => h.asset.id));
  const report = allocationDrift(
    o.holdings.map((h) => ({
      id: h.asset.id,
      symbol: h.asset.symbol,
      name: h.asset.name,
      valueCents: h.valued.valueCents ?? 0,
    })),
    new Map(targetRows.map((t) => [t.id, { pct: t.pct, symbol: t.symbol, name: t.name }])),
  );

  const plans: PlanView[] = planRows
    .map((p) => ({
      assetId: p.assetId,
      symbol: p.symbol,
      name: p.name,
      horizon: p.horizon,
      thesis: p.thesis,
      exitIf: p.exitIf,
      reviewOn: p.reviewOn,
      review: reviewStatus(p.reviewOn, today),
      updatedAt: p.updatedAt,
      held: heldIds.has(p.assetId),
    }))
    // Overdue first, then soonest; notes with no date last.
    .sort((a, b) => (a.review?.days ?? Infinity) - (b.review?.days ?? Infinity) || a.name.localeCompare(b.name));

  return { report, plans, unpriced: o.totals.unpriced };
}

/** Your note on one coin, if any (for the research page). */
export async function planFor(assetId: string, today = todayIso()): Promise<PlanView | null> {
  const [row] = await db
    .select({
      assetId: cryptoPlans.assetId,
      horizon: cryptoPlans.horizon,
      thesis: cryptoPlans.thesis,
      exitIf: cryptoPlans.exitIf,
      reviewOn: cryptoPlans.reviewOn,
      updatedAt: cryptoPlans.updatedAt,
      symbol: cryptoAssets.symbol,
      name: cryptoAssets.name,
    })
    .from(cryptoPlans)
    .innerJoin(cryptoAssets, eq(cryptoAssets.id, cryptoPlans.assetId))
    .where(eq(cryptoPlans.assetId, assetId));
  if (!row) return null;
  return { ...row, review: reviewStatus(row.reviewOn, today), held: false };
}
