/**
 * Your target mix against what you hold (pure).
 *
 * The targets are numbers you enter; nothing here chooses them or says they are right. It only
 * shows how far each coin is from the share you set, and the dollar amount that would close the
 * gap at today's prices, before fees.
 */

/** Within this many percentage points of its target a coin counts as on target. */
export const BAND_PTS = 5;

/** Float noise allowance when comparing a drift with the band (5.000000000000001 is 5). */
const EPS = 1e-9;

/** Small slack so targets typed as 33.3, 33.3 and 33.4 are accepted as 100. */
const SUM_SLACK = 0.0001;

export type HoldingValue = { id: string; symbol: string; name: string; valueCents: number };

export type DriftRow = {
  id: string;
  symbol: string;
  name: string;
  /** Share of your portfolio's value today, in percent (0 if you hold none). */
  currentPct: number;
  /** Your target share in percent, or null when you have not set one for this coin. */
  targetPct: number | null;
  /** Current minus target, in percentage points; null with no target. */
  driftPts: number | null;
  /** "over" / "under" the target by more than the band, "on" within it; null with no target. */
  status: "over" | "under" | "on" | null;
  /** US cents to buy (positive) or sell (negative) at today's value to land on the target; null with no target. */
  deltaCents: number | null;
  valueCents: number;
};

export type DriftReport = {
  rows: DriftRow[];
  totalCents: number;
  /** Sum of your targets, in percent. */
  targetSum: number;
  /** Percent of the portfolio your targets leave unassigned (never below 0). */
  unassignedPct: number;
};

export function allocationDrift(
  holdings: ReadonlyArray<HoldingValue>,
  targets: ReadonlyMap<string, { pct: number; symbol: string; name: string }>,
): DriftReport {
  const totalCents = holdings.reduce((s, h) => s + (h.valueCents > 0 ? h.valueCents : 0), 0);
  const byId = new Map(holdings.map((h) => [h.id, h]));
  const ids = new Set([...byId.keys(), ...targets.keys()]);

  const rows: DriftRow[] = [...ids].map((id) => {
    const h = byId.get(id);
    const t = targets.get(id);
    const valueCents = h && h.valueCents > 0 ? h.valueCents : 0;
    const currentPct = totalCents > 0 ? (valueCents / totalCents) * 100 : 0;
    const targetPct = t ? t.pct : null;
    const driftPts = targetPct == null ? null : currentPct - targetPct;
    return {
      id,
      symbol: (h?.symbol ?? t?.symbol) as string,
      name: (h?.name ?? t?.name) as string,
      currentPct,
      targetPct,
      driftPts,
      status: driftPts == null ? null : Math.abs(driftPts) <= BAND_PTS + EPS ? "on" : driftPts > 0 ? "over" : "under",
      deltaCents: targetPct == null || totalCents <= 0 ? null : (targetPct / 100) * totalCents - valueCents,
      valueCents,
    };
  });

  // Coins with a target first (biggest target first), then the rest by value.
  rows.sort((a, b) => {
    if ((a.targetPct == null) !== (b.targetPct == null)) return a.targetPct == null ? 1 : -1;
    return (b.targetPct ?? 0) - (a.targetPct ?? 0) || b.valueCents - a.valueCents || a.name.localeCompare(b.name);
  });
  const targetSum = [...targets.values()].reduce((s, t) => s + t.pct, 0);
  return { rows, totalCents, targetSum, unassignedPct: Math.max(0, 100 - targetSum) };
}

/** A percentage typed by a person ("25", "12.5", "30%"): above 0 and at most 100. Returns the number or a message. */
export function parsePercent(text: string): number | string {
  const t = text.trim().replace(/%$/, "").replace(/,/g, ".");
  if (!/^\d+(\.\d+)?$/.test(t)) return "Enter a percentage like 25 or 12.5.";
  const n = Number(t);
  if (!(n > 0)) return "A target must be above 0%. To drop a target, remove it.";
  if (n > 100) return "A target cannot be above 100%.";
  return n;
}

/** Whether `others` plus one more target of `pct` stays within 100%. Returns a message when it does not. */
export function checkSum(others: ReadonlyArray<number>, pct: number): string | null {
  const total = others.reduce((s, x) => s + x, 0) + pct;
  return total > 100 + SUM_SLACK
    ? `Your targets would add up to ${total.toFixed(1).replace(/\.0$/, "")}%, over 100%. Lower another target first.`
    : null;
}
