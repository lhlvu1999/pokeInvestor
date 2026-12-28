import { EbayError, getAppToken } from "@/lib/ebay";
import { DEFAULTS, runRefresh, withCooledDown, type RefreshSummary } from "@/lib/calc/refresh_run";
import { listPriceRefreshTargets, refreshPricesForItems } from "./prices";
import { summarizeWatchRun } from "@/lib/calc/watch_ask";
import { refreshWatchAsks } from "./watch_asks";
import { refreshCryptoPrices, type CryptoRefresh } from "./crypto";
import { warmCryptoHistory, type WarmResult } from "./crypto_history";

/**
 * The scheduled price refresh: the same thing the "Update all prices" button does
 * (held items only, the one-hour cooldown, low-confidence estimates reported but
 * not saved), driven by a loop with a time budget instead of by a person.
 *
 * Plain module, not "use server": it is reached only from the cron route.
 */

let running = false;

/** What the pass over watched SNKRDUNK cards did (see `watch_asks.ts`). */
export type WatchPass = ReturnType<typeof summarizeWatchRun> | { failed: string };

export type ScheduledResult =
  | { ok: true; summary: RefreshSummary; watch: WatchPass; crypto: CryptoRefresh; history: WarmResult }
  | { ok: false; status: 503 | 409; error: string };

/** Reading the cards you only watch is small and comes first: the alerts job runs after. */
const WATCH_BUDGET_MS = 45_000;

async function readWatchedCards(): Promise<WatchPass> {
  try {
    return summarizeWatchRun(await refreshWatchAsks({ budgetMs: WATCH_BUDGET_MS }));
  } catch (err) {
    // Never let this stop the item refresh below.
    return { failed: err instanceof Error ? err.message : "Could not read watched cards." };
  }
}

export async function runScheduledRefresh(): Promise<ScheduledResult> {
  if (running) return { ok: false, status: 409, error: "A refresh is already running." };
  running = true;
  try {
    const watch = await readWatchedCards();
    // One CoinGecko request for every coin held or watched; never throws, never blocks the rest.
    const crypto = await refreshCryptoPrices();
    // Bring saved daily prices up to date, paced to CoinGecko's limit, so crypto pages open on saved data.
    const history = await warmCryptoHistory({ budgetMs: 90_000 });
    const { eligible, onCooldown, tcg, snkrdunk } = await listPriceRefreshTargets(true);

    // Items the catalogue can price use TCGplayer's market price and need no eBay
    // call, so they are done first and do not depend on eBay being reachable.
    // Fail fast and clearly if eBay cannot be reached with the keys we have,
    // instead of reporting a hundred identical per-item errors.
    let ebayWhy: string | null = null;
    if (eligible.length > 0) {
      try {
        await getAppToken();
      } catch (err) {
        ebayWhy = err instanceof EbayError ? err.message : "Could not reach eBay.";
      }
    }
    if (ebayWhy && tcg.length === 0 && snkrdunk.length === 0) {
      return { ok: false, status: 503, error: ebayWhy };
    }

    // Items linked to SNKRDUNK are priced from its page first (they fall back to
    // TCGplayer or eBay only when it has no price, and that fallback needs eBay).
    const queue = ebayWhy ? [...tcg, ...snkrdunk] : [...tcg, ...snkrdunk, ...eligible];
    const done = await runRefresh(queue, (ids) => refreshPricesForItems(ids), {
      ...DEFAULTS,
      now: Date.now,
    });
    // The catalogue prices were still applied; the run is reported as failed so a
    // scheduler shows that the eBay part did not happen.
    const summary = ebayWhy ? { ...done, stopped: "error" as const, firstError: ebayWhy } : done;
    return { ok: true, summary: withCooledDown(summary, onCooldown.length), watch, crypto, history };
  } finally {
    running = false;
  }
}
