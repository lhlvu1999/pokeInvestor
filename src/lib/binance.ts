/**
 * Fetching daily candles from Binance's public market-data API (no key, no account). The
 * market-data host is tried first, then the main one. A refusal because of the visitor's country
 * (HTTP 451, or 403) is reported as that, never retried around. Only a fixed host, a fixed path and
 * a symbol from our own list ever go in a request.
 */

import { KLINES_PAGE, mergeDaily, pairFor, parseKlines } from "./calc/binance";
import type { DailyPoint } from "./calc/crypto_analysis";

const HOSTS = (process.env.BINANCE_API_BASE?.trim() ? [process.env.BINANCE_API_BASE.trim()] : ["https://data-api.binance.vision", "https://api.binance.com"]) as string[];
const TIMEOUT_MS = 15_000;
const DAY = 86_400_000;

export class BinanceError extends Error {
  constructor(
    message: string,
    public kind: "blocked" | "rate-limited" | "unreachable" | "unsupported" | "other",
  ) {
    super(message);
    this.name = "BinanceError";
  }
}

async function page(symbol: string, params: Record<string, string>): Promise<DailyPoint[]> {
  let last: BinanceError | null = null;
  for (const host of HOSTS) {
    const url = new URL("/api/v3/klines", host);
    url.searchParams.set("symbol", symbol);
    url.searchParams.set("interval", "1d");
    url.searchParams.set("limit", String(KLINES_PAGE));
    for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
    let res: Response;
    try {
      res = await fetch(url, { cache: "no-store", redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) });
    } catch {
      last = new BinanceError("Could not reach Binance.", "unreachable");
      continue;
    }
    if (res.status === 451 || res.status === 403) {
      last = new BinanceError("Binance does not serve this region from this server.", "blocked");
      continue;
    }
    if (res.status === 429 || res.status === 418) throw new BinanceError("Binance is rate-limiting requests. Try again in a minute.", "rate-limited");
    if (!res.ok) {
      last = new BinanceError(`Binance answered ${res.status}.`, "other");
      continue;
    }
    try {
      return parseKlines(await res.json());
    } catch {
      last = new BinanceError("Binance sent something that was not JSON.", "other");
    }
  }
  throw last ?? new BinanceError("Could not reach Binance.", "unreachable");
}

/**
 * Daily closes for a coin from its first day, up to `maxPages` pages of 1,000 days, oldest first.
 * Pages are read backwards from today, stopping when one comes back short (the coin's first day).
 */
export async function fetchFullHistory(coinId: string, maxPages = 5): Promise<DailyPoint[]> {
  const symbol = pairFor(coinId);
  if (!symbol) throw new BinanceError("That coin is not in the simulator's list.", "unsupported");
  let all: DailyPoint[] = [];
  let endTime: number | null = null;
  for (let i = 0; i < maxPages; i++) {
    const got = await page(symbol, endTime == null ? {} : { endTime: String(endTime) });
    if (got.length === 0) break;
    all = mergeDaily(got, all);
    if (got.length < KLINES_PAGE) break;
    endTime = got[0].t - 1;
  }
  if (all.length < 2) throw new BinanceError("Binance returned no history for that coin.", "other");
  return all;
}

/** The newest `days` daily closes (to top up saved history), oldest first. */
export async function fetchRecent(coinId: string, days = 10): Promise<DailyPoint[]> {
  const symbol = pairFor(coinId);
  if (!symbol) throw new BinanceError("That coin is not in the simulator's list.", "unsupported");
  const got = await page(symbol, { limit: String(Math.min(Math.max(days, 2), KLINES_PAGE)), startTime: String(Date.now() - (days + 1) * DAY) });
  if (got.length === 0) throw new BinanceError("Binance returned no recent prices.", "other");
  return got;
}
