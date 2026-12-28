/**
 * Fetching from CoinGecko's public API (no key needed for light use).
 *
 * Kept small and polite: a fixed host, fixed paths, ids checked before they go in a
 * URL, one request per call, a timeout, and a rate-limit (429) reported as such and
 * never retried around. A free key is optional: set COINGECKO_API_KEY to a *demo* key
 * to get a steadier allowance. The key is only ever sent to CoinGecko, as a header.
 */

import {
  isCoinId,
  parseCoinDetail,
  parseGlobal,
  parseHistory,
  parseMarketDetails,
  parseMarkets,
  parsePrices,
  parseSearch,
  type CoinHit,
  type CoinDetail,
  type CoinPrice,
  type GlobalMarket,
  type MarketCoin,
} from "./calc/coingecko";
import { downsample, isRangeDays, type ChartPoint } from "./calc/crypto_chart";

// Overridable so tests can point at a dead address and prove the app copes with CoinGecko being unreachable.
const ORIGIN = process.env.COINGECKO_API_BASE?.trim() || "https://api.coingecko.com";
const TIMEOUT_MS = 15_000;
/** One request covers this many coins; more would make the URL long for no gain. */
const MAX_IDS = 100;
const USER_AGENT = "poke-investor/0.1 (personal portfolio tracker; low volume)";

/** Whether a CoinGecko API key is set (a free Demo key lifts the limit from about 5 to 100 calls a minute). */
export const hasApiKey = (): boolean => Boolean(process.env.COINGECKO_API_KEY?.trim());

/** What to tell a person when CoinGecko says "too many requests": what happened, and how to stop it. */
export function rateLimitAdvice(): string {
  return hasApiKey()
    ? "CoinGecko is rate-limiting requests even with your API key. Wait a minute and try again."
    : "CoinGecko is rate-limiting requests. A free Demo API key raises the limit from about 5 to 100 calls a minute (set COINGECKO_API_KEY). Wait a minute and try again.";
}

export class CoinGeckoError extends Error {
  constructor(
    message: string,
    public httpStatus?: number,
  ) {
    super(message);
    this.name = "CoinGeckoError";
  }
}

async function get(path: string, params: Record<string, string>): Promise<unknown> {
  const url = new URL(path, ORIGIN);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  const headers: Record<string, string> = { Accept: "application/json", "User-Agent": USER_AGENT };
  const key = process.env.COINGECKO_API_KEY?.trim();
  if (key) headers["x-cg-demo-api-key"] = key;

  let res: Response;
  try {
    res = await fetch(url, {
      headers,
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new CoinGeckoError("Could not reach CoinGecko. Try again in a minute.");
  }
  if (res.status === 429) {
    throw new CoinGeckoError(rateLimitAdvice(), 429);
  }
  if (!res.ok) throw new CoinGeckoError(`CoinGecko answered ${res.status}.`, res.status);
  try {
    return await res.json();
  } catch {
    throw new CoinGeckoError("CoinGecko sent something that was not JSON.");
  }
}

/** Coins matching what you typed (a name or ticker). */
export async function searchCoins(query: string): Promise<CoinHit[]> {
  const q = query.trim();
  if (q.length === 0 || q.length > 60) return [];
  return parseSearch(await get("/api/v3/search", { query: q })).slice(0, 8);
}

/** Current US-dollar price (and 24h change) for each coin id that has one. */
export async function fetchPrices(ids: string[]): Promise<Map<string, CoinPrice>> {
  const unique = [...new Set(ids)].filter(isCoinId).slice(0, MAX_IDS);
  if (unique.length === 0) return new Map();
  return parsePrices(
    await get("/api/v3/simple/price", {
      ids: unique.join(","),
      vs_currencies: "usd",
      include_24hr_change: "true",
    }),
  );
}

// Lists and charts change slowly and the public API has a small allowance, so repeat
// requests within a few minutes are answered from memory (per server process).
const CACHE_MS = 5 * 60_000;
const MARKETS_TTL_MS = 60_000;
const cache = new Map<string, { at: number; value: unknown }>();

async function cached<T>(key: string, load: () => Promise<T>, ttlMs = CACHE_MS): Promise<T> {
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T;
  const value = await load();
  cache.set(key, { at: Date.now(), value });
  return value;
}

/** The biggest coins by market value, with a week of prices each. */
export function fetchMarkets(count = 100): Promise<MarketCoin[]> {
  const per = String(Math.min(Math.max(Math.trunc(count), 1), 250));
  return cached(`markets:${per}`, async () =>
    parseMarkets(
      await get("/api/v3/coins/markets", {
        vs_currency: "usd",
        order: "market_cap_desc",
        per_page: per,
        page: "1",
        sparkline: "true",
        price_change_percentage: "24h,7d",
      }),
    ),
    // One request a minute at most, however many pages or tabs ask: the fastest
    // refresh the page offers is one minute.
    MARKETS_TTL_MS,
  );
}

/** One coin's US-dollar price history for the last `days` days (1, 7, 30, 90 or 365). */
export async function fetchHistory(id: string, days: number): Promise<ChartPoint[]> {
  if (!isCoinId(id)) throw new CoinGeckoError("Unknown coin.");
  if (!isRangeDays(days)) throw new CoinGeckoError("Unsupported range.");
  return cached(`history:${id}:${days}`, async () =>
    downsample(
      parseHistory(
        await get(`/api/v3/coins/${id}/market_chart`, { vs_currency: "usd", days: String(days) }),
      ),
      240,
    ),
  );
}

/** A year of one price per day (unthinned), for analysis. Oldest first. */
export function fetchDailyYear(id: string): Promise<ChartPoint[]> {
  if (!isCoinId(id)) throw new CoinGeckoError("Unknown coin.");
  return cached(`daily:${id}`, async () =>
    parseHistory(
      await get(`/api/v3/coins/${id}/market_chart`, { vs_currency: "usd", days: "365", interval: "daily" }),
    ),
  );
}

/** Whole-market totals: market cap, volume, Bitcoin and Ethereum dominance. */
export function fetchGlobal(): Promise<GlobalMarket> {
  return cached(
    "global",
    async () => {
      const g = parseGlobal(await get("/api/v3/global", {}));
      if (!g) throw new CoinGeckoError("CoinGecko sent no market totals.");
      return g;
    },
    MARKETS_TTL_MS,
  );
}

/** One coin's size, supply, extremes and description. */
export function fetchCoinDetail(id: string): Promise<CoinDetail> {
  if (!isCoinId(id)) throw new CoinGeckoError("Unknown coin.");
  return cached(`detail:${id}`, async () => {
    const d = parseCoinDetail(
      await get(`/api/v3/coins/${id}`, {
        localization: "false",
        tickers: "false",
        community_data: "false",
        developer_data: "false",
        sparkline: "false",
      }),
    );
    if (!d) throw new CoinGeckoError("CoinGecko sent nothing usable for that coin.");
    return d;
  });
}

/** Headline figures for several coins in one request (at most 10), in the order of `ids` where CoinGecko knows them. */
export function fetchCoinsByIds(ids: string[]): Promise<CoinDetail[]> {
  const unique = [...new Set(ids)].filter(isCoinId).slice(0, 10);
  if (unique.length === 0) return Promise.resolve([]);
  return cached(
    `byids:${[...unique].sort().join(",")}`,
    async () => {
      const rows = parseMarketDetails(
        await get("/api/v3/coins/markets", {
          vs_currency: "usd",
          ids: unique.join(","),
          price_change_percentage: "24h,7d,30d,200d,1y",
          per_page: "10",
          page: "1",
        }),
      );
      const order = new Map(unique.map((id, i) => [id, i]));
      return rows.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
    },
    MARKETS_TTL_MS,
  );
}
