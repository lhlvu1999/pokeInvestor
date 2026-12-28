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
  parsePrices,
  parseSearch,
  type CoinHit,
  type CoinPrice,
} from "./calc/coingecko";

const ORIGIN = "https://api.coingecko.com";
const TIMEOUT_MS = 15_000;
/** One request covers this many coins; more would make the URL long for no gain. */
const MAX_IDS = 100;
const USER_AGENT = "poke-investor/0.1 (personal portfolio tracker; low volume)";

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
    throw new CoinGeckoError("CoinGecko is rate-limiting requests. Wait a minute and try again.", 429);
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
