/**
 * Reading CoinGecko's public API responses. Pure: the fetching is in `lib/coingecko.ts`.
 *
 * Only two endpoints are used:
 *   GET /search?query=…                                   → `parseSearch`
 *   GET /simple/price?ids=…&vs_currencies=usd&include_24hr_change=true → `parsePrices`
 */

export type CoinHit = { id: string; symbol: string; name: string; rank: number | null };

export type CoinPrice = { priceUsd: number; change24hPct: number | null };

const isObj = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A CoinGecko id: lowercase letters, digits and dashes (e.g. "bitcoin", "usd-coin"). */
export const isCoinId = (v: string): boolean => /^[a-z0-9][a-z0-9-]{0,99}$/.test(v);

/** Search hits, best-known first (CoinGecko ranks by market cap; unranked coins last). */
export function parseSearch(json: unknown): CoinHit[] {
  if (!isObj(json) || !Array.isArray(json.coins)) return [];
  const hits: CoinHit[] = [];
  for (const c of json.coins) {
    if (!isObj(c)) continue;
    const { id, symbol, name } = c;
    if (typeof id !== "string" || !isCoinId(id)) continue;
    if (typeof symbol !== "string" || typeof name !== "string") continue;
    const rank = typeof c.market_cap_rank === "number" ? c.market_cap_rank : null;
    hits.push({ id, symbol: symbol.toUpperCase(), name, rank });
  }
  return hits.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
}

/** Prices by coin id. A coin with no usable USD price is left out, never set to 0. */
export function parsePrices(json: unknown): Map<string, CoinPrice> {
  const out = new Map<string, CoinPrice>();
  if (!isObj(json)) return out;
  for (const [id, v] of Object.entries(json)) {
    if (!isObj(v)) continue;
    const usd = v.usd;
    if (typeof usd !== "number" || !Number.isFinite(usd) || usd <= 0) continue;
    const ch = v.usd_24h_change;
    out.set(id, {
      priceUsd: usd,
      change24hPct: typeof ch === "number" && Number.isFinite(ch) ? ch : null,
    });
  }
  return out;
}
