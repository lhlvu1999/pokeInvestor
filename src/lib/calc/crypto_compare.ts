/**
 * Putting several coins side by side (pure): their moves from one common starting day, which
 * values lead each row, and how closely each pair moves together. Descriptive only.
 */

import { correlation } from "./crypto_research";
import type { DailyPoint } from "./crypto_analysis";

const DAY = 86_400_000;
const dayKey = (t: number) => Math.floor(t / DAY);

export const MAX_COMPARE = 5;
export const MIN_COMPARE = 2;

export type CompareSeries = { id: string; points: ReadonlyArray<DailyPoint> };

export type Rebased = {
  /** One timestamp per common day (UTC midnight), oldest first. */
  t: number[];
  /** Each coin's change since the first common day, in percent (0 on that day). */
  lines: { id: string; values: number[] }[];
};

/**
 * Each coin's change in percent since a shared first day, over the last `days` days. Only days
 * every coin has a price for are used, so a coin that is newer than the range shortens it for
 * all of them rather than being compared from a different start. Null with fewer than 2 such days.
 */
export function alignRebased(series: ReadonlyArray<CompareSeries>, days: number): Rebased | null {
  if (series.length === 0) return null;
  const byDay = series.map((s) => {
    const m = new Map<number, number>();
    for (const p of [...s.points].sort((a, b) => a.t - b.t)) if (p.price > 0 && Number.isFinite(p.price)) m.set(dayKey(p.t), p.price);
    return m;
  });
  const end = Math.max(...byDay.map((m) => Math.max(...m.keys())));
  if (!Number.isFinite(end)) return null;
  const start = end - days;
  const common = [...byDay[0].keys()]
    .filter((k) => k >= start && byDay.every((m) => m.has(k)))
    .sort((a, b) => a - b);
  if (common.length < 2) return null;
  return {
    t: common.map((k) => k * DAY),
    lines: series.map((s, i) => {
      const base = byDay[i].get(common[0]) as number;
      return { id: s.id, values: common.map((k) => ((byDay[i].get(k) as number) / base - 1) * 100) };
    }),
  };
}

/** Indices of the leading value in a row: the highest ("high") or lowest ("low"). Empty with fewer than two values or a tie of all. */
export function leaders(values: ReadonlyArray<number | null>, lead: "high" | "low"): Set<number> {
  const real = values.map((v, i) => ({ v, i })).filter((x): x is { v: number; i: number } => x.v != null && Number.isFinite(x.v));
  if (real.length < 2) return new Set();
  const best = lead === "high" ? Math.max(...real.map((x) => x.v)) : Math.min(...real.map((x) => x.v));
  const hit = real.filter((x) => x.v === best);
  return hit.length === real.length ? new Set() : new Set(hit.map((x) => x.i));
}

/** Pairwise correlation of daily moves over `days` days: rows and columns in the order given, 1 on the diagonal. */
export function correlationMatrix(series: ReadonlyArray<CompareSeries>, days = 90): (number | null)[][] {
  return series.map((a, i) =>
    series.map((b, j) => (i === j ? 1 : correlation(a.points as DailyPoint[], b.points as DailyPoint[], days))),
  );
}

/** Wording for a correlation value. */
export function correlationWords(c: number | null): string {
  if (c == null) return "not enough data";
  const a = Math.abs(c);
  if (c < -0.2) return a >= 0.5 ? "mostly opposite" : "slightly opposite";
  if (a < 0.2) return "mostly independent";
  return a >= 0.7 ? "move closely together" : a >= 0.4 ? "partly together" : "loosely together";
}

/** Parse `?coins=a,b,c` into up to MAX_COMPARE unique valid ids, in order. */
export function parseCompareIds(raw: string | undefined, isValid: (id: string) => boolean): string[] {
  if (!raw) return [];
  const out: string[] = [];
  for (const part of raw.split(",")) {
    const id = part.trim();
    if (id && isValid(id) && !out.includes(id)) out.push(id);
    if (out.length === MAX_COMPARE) break;
  }
  return out;
}
