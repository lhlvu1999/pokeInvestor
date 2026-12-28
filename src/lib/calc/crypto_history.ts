/**
 * Saving and reusing daily coin prices (pure). A year of daily prices is saved per coin; past days
 * never change, so only the newest days need refreshing, and then only now and then. When CoinGecko
 * cannot be asked (rate limit, outage) the saved prices are shown instead of nothing.
 */

import type { DailyPoint } from "./crypto_analysis";

const DAY = 86_400_000;
const HOUR = 3_600_000;

/** How long saved prices count as fresh before we try CoinGecko again. */
export const HISTORY_FRESH_MS = 3 * HOUR;

/** At most this many history requests to CoinGecko per window, process-wide, so one page cannot burn the minute. */
export const HISTORY_BUDGET = { max: 4, windowMs: 60_000 } as const;

export type HistoryRow = { day: string; price: number };

const isoDay = (t: number) => new Date(t).toISOString().slice(0, 10);

/** Rows to save: one per UTC day, the latest reading of the day winning; unusable prices are dropped. */
export function toRows(points: ReadonlyArray<DailyPoint>): HistoryRow[] {
  const byDay = new Map<string, number>();
  for (const p of [...points].sort((a, b) => a.t - b.t)) {
    if (Number.isFinite(p.t) && Number.isFinite(p.price) && p.price > 0) byDay.set(isoDay(p.t), p.price);
  }
  return [...byDay].map(([day, price]) => ({ day, price }));
}

/** Saved rows back to points at UTC midnight, oldest first. */
export function fromRows(rows: ReadonlyArray<HistoryRow>): DailyPoint[] {
  return rows
    .filter((r) => r.price > 0 && Number.isFinite(r.price))
    .map((r) => ({ t: Date.parse(`${r.day}T00:00:00Z`), price: r.price }))
    .filter((p) => Number.isFinite(p.t))
    .sort((a, b) => a.t - b.t);
}

/** Whether the saved prices were read recently enough to use without asking again. */
export function isFresh(fetchedAt: Date | null, now: number, freshMs = HISTORY_FRESH_MS): boolean {
  return fetchedAt != null && now - fetchedAt.getTime() < freshMs;
}

/** The oldest day worth keeping for a one-year view (a little over a year, so a 365-day range never comes up short). */
export function keepFrom(now: number): string {
  return isoDay(now - 370 * DAY);
}

/** A tiny allowance counter: `take` says whether another request may go now. */
export class RefreshBudget {
  private used: number[] = [];
  constructor(
    private readonly max: number = HISTORY_BUDGET.max,
    private readonly windowMs: number = HISTORY_BUDGET.windowMs,
  ) {}

  take(now: number): boolean {
    this.used = this.used.filter((t) => now - t < this.windowMs);
    if (this.used.length >= this.max) return false;
    this.used.push(now);
    return true;
  }
}

/** "3 hours ago" style wording for how old saved prices are. */
export function savedAgo(fetchedAt: Date, now: number): string {
  const mins = Math.max(0, Math.floor((now - fetchedAt.getTime()) / 60_000));
  if (mins < 60) return `${mins} minute${mins === 1 ? "" : "s"} ago`;
  const hours = Math.floor(mins / 60);
  return hours < 48 ? `${hours} hour${hours === 1 ? "" : "s"} ago` : `${Math.floor(hours / 24)} days ago`;
}
