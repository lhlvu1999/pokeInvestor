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

export type MarketCoin = {
  id: string;
  symbol: string;
  name: string;
  rank: number | null;
  priceUsd: number;
  change24hPct: number | null;
  change7dPct: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  /** About a week of prices, oldest first (CoinGecko's sparkline). */
  spark: number[];
};

const num = (v: unknown): number | null => (typeof v === "number" && Number.isFinite(v) ? v : null);

/** The top-coins list (`/coins/markets?sparkline=true&price_change_percentage=24h,7d`). */
export function parseMarkets(json: unknown): MarketCoin[] {
  if (!Array.isArray(json)) return [];
  const out: MarketCoin[] = [];
  for (const c of json) {
    if (!isObj(c)) continue;
    const { id, symbol, name } = c;
    if (typeof id !== "string" || !isCoinId(id)) continue;
    if (typeof symbol !== "string" || typeof name !== "string") continue;
    const priceUsd = num(c.current_price);
    if (priceUsd == null || priceUsd <= 0) continue;
    const sp = isObj(c.sparkline_in_7d) && Array.isArray(c.sparkline_in_7d.price) ? c.sparkline_in_7d.price : [];
    out.push({
      id,
      symbol: symbol.toUpperCase(),
      name,
      rank: num(c.market_cap_rank),
      priceUsd,
      change24hPct: num(c.price_change_percentage_24h_in_currency) ?? num(c.price_change_percentage_24h),
      change7dPct: num(c.price_change_percentage_7d_in_currency),
      marketCapUsd: num(c.market_cap),
      volume24hUsd: num(c.total_volume),
      spark: sp.filter((p): p is number => typeof p === "number" && Number.isFinite(p)),
    });
  }
  return out;
}

/** `/coins/{id}/market_chart` as `[ms, price]` pairs, oldest first; bad pairs are skipped. */
export function parseHistory(json: unknown): { t: number; price: number }[] {
  if (!isObj(json) || !Array.isArray(json.prices)) return [];
  const out: { t: number; price: number }[] = [];
  for (const row of json.prices) {
    if (!Array.isArray(row) || row.length < 2) continue;
    const [t, price] = row;
    if (typeof t === "number" && typeof price === "number" && Number.isFinite(price) && price > 0) {
      out.push({ t, price });
    }
  }
  return out.sort((a, b) => a.t - b.t);
}

// ── Whole-market figures (`/global`) ────────────────────────────────────────

export type GlobalMarket = {
  totalCapUsd: number;
  capChange24hPct: number | null;
  volume24hUsd: number | null;
  btcDominancePct: number | null;
  ethDominancePct: number | null;
  /** CoinGecko's fear-and-greed reading (0 extreme fear to 100 extreme greed), when it gives one. */
  fearGreed: { value: number; sentiment: string } | null;
};

export function parseGlobal(json: unknown): GlobalMarket | null {
  if (!isObj(json) || !isObj(json.data)) return null;
  const d = json.data;
  const cap = isObj(d.total_market_cap) ? num(d.total_market_cap.usd) : null;
  if (cap == null || cap <= 0) return null;
  const share = isObj(d.market_cap_percentage) ? d.market_cap_percentage : {};
  const fg = isObj(d.fear_and_greed_index) ? d.fear_and_greed_index : null;
  const fgValue = fg ? num(fg.value) : null;
  return {
    totalCapUsd: cap,
    capChange24hPct: num(d.market_cap_change_percentage_24h_usd),
    volume24hUsd: isObj(d.total_volume) ? num(d.total_volume.usd) : null,
    btcDominancePct: num(share.btc),
    ethDominancePct: num(share.eth),
    fearGreed:
      fgValue != null && fgValue >= 0 && fgValue <= 100
        ? { value: fgValue, sentiment: typeof fg?.sentiment === "string" ? fg.sentiment.replace(/_/g, " ") : "" }
        : null,
  };
}

// ── One coin's details (`/coins/{id}`) ─────────────────────────────────────

export type CoinDetail = {
  id: string;
  symbol: string;
  name: string;
  rank: number | null;
  categories: string[];
  /** Plain text, tags removed, cut to a short length. */
  description: string;
  /** An https address only. */
  homepage: string | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  fdvUsd: number | null;
  volume24hUsd: number | null;
  circulating: number | null;
  total: number | null;
  max: number | null;
  athUsd: number | null;
  athChangePct: number | null;
  athDate: string | null;
  atlUsd: number | null;
  atlChangePct: number | null;
  atlDate: string | null;
  changes: { d1: number | null; d7: number | null; d30: number | null; d200: number | null; y1: number | null };
};

const DESCRIPTION_MAX = 600;

/** Text from CoinGecko's HTML description: tags removed, a few entities decoded, shortened at a word. */
export function plainText(html: string, max = DESCRIPTION_MAX): string {
  const text = html
    .replace(/<[^>]*>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max);
  return cut.slice(0, Math.max(cut.lastIndexOf(" "), max / 2)).trimEnd() + "…";
}

const usdOf = (v: unknown): number | null => (isObj(v) ? num(v.usd) : null);
const dateOf = (v: unknown): string | null => {
  const s = isObj(v) && typeof v.usd === "string" ? v.usd : null;
  return s && !Number.isNaN(Date.parse(s)) ? s.slice(0, 10) : null;
};

export function parseCoinDetail(json: unknown): CoinDetail | null {
  if (!isObj(json)) return null;
  const { id, symbol, name } = json;
  if (typeof id !== "string" || !isCoinId(id) || typeof symbol !== "string" || typeof name !== "string") return null;
  const m = isObj(json.market_data) ? json.market_data : {};
  const desc = isObj(json.description) && typeof json.description.en === "string" ? json.description.en : "";
  const home = isObj(json.links) && Array.isArray(json.links.homepage) ? json.links.homepage.find((h) => typeof h === "string" && /^https:\/\//i.test(h)) : null;
  return {
    id,
    symbol: symbol.toUpperCase(),
    name,
    rank: num(json.market_cap_rank),
    categories: Array.isArray(json.categories) ? json.categories.filter((c): c is string => typeof c === "string").slice(0, 6) : [],
    description: plainText(desc),
    homepage: typeof home === "string" ? home : null,
    priceUsd: usdOf(m.current_price),
    marketCapUsd: usdOf(m.market_cap),
    fdvUsd: usdOf(m.fully_diluted_valuation),
    volume24hUsd: usdOf(m.total_volume),
    circulating: num(m.circulating_supply),
    total: num(m.total_supply),
    max: num(m.max_supply),
    athUsd: usdOf(m.ath),
    athChangePct: usdOf(m.ath_change_percentage),
    athDate: dateOf(m.ath_date),
    atlUsd: usdOf(m.atl),
    atlChangePct: usdOf(m.atl_change_percentage),
    atlDate: dateOf(m.atl_date),
    changes: {
      d1: num(m.price_change_percentage_24h),
      d7: num(m.price_change_percentage_7d),
      d30: num(m.price_change_percentage_30d),
      d200: num(m.price_change_percentage_200d),
      y1: num(m.price_change_percentage_1y),
    },
  };
}

/**
 * Several coins' headline figures from one `/coins/markets?ids=…` reply, in the same shape as a
 * full coin detail (description, categories and homepage are left empty: this reply has none).
 */
export function parseMarketDetails(json: unknown): CoinDetail[] {
  if (!Array.isArray(json)) return [];
  const out: CoinDetail[] = [];
  for (const c of json) {
    if (!isObj(c)) continue;
    const { id, symbol, name } = c;
    if (typeof id !== "string" || !isCoinId(id) || typeof symbol !== "string" || typeof name !== "string") continue;
    const when = (v: unknown) => (typeof v === "string" && !Number.isNaN(Date.parse(v)) ? v.slice(0, 10) : null);
    const change = (key: string) => num(c[`price_change_percentage_${key}_in_currency`]) ?? num(c[`price_change_percentage_${key}`]);
    out.push({
      id,
      symbol: symbol.toUpperCase(),
      name,
      rank: num(c.market_cap_rank),
      categories: [],
      description: "",
      homepage: null,
      priceUsd: num(c.current_price),
      marketCapUsd: num(c.market_cap),
      fdvUsd: num(c.fully_diluted_valuation),
      volume24hUsd: num(c.total_volume),
      circulating: num(c.circulating_supply),
      total: num(c.total_supply),
      max: num(c.max_supply),
      athUsd: num(c.ath),
      athChangePct: num(c.ath_change_percentage),
      athDate: when(c.ath_date),
      atlUsd: num(c.atl),
      atlChangePct: num(c.atl_change_percentage),
      atlDate: when(c.atl_date),
      changes: { d1: change("24h"), d7: change("7d"), d30: change("30d"), d200: change("200d"), y1: change("1y") },
    });
  }
  return out;
}
