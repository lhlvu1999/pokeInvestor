import { describe, expect, it } from "vitest";
import { isCoinId, parseCoinDetail, parseGlobal, parseHistory, parseMarketDetails, parseMarkets, parsePrices, parseSearch, plainText } from "./coingecko";

describe("parseSearch", () => {
  it("returns hits best-ranked first, unranked last, symbols upper-cased", () => {
    const hits = parseSearch({
      coins: [
        { id: "bitcoin-cash", name: "Bitcoin Cash", symbol: "bch", market_cap_rank: 20 },
        { id: "tiny-btc", name: "Tiny BTC", symbol: "tbtc", market_cap_rank: null },
        { id: "bitcoin", name: "Bitcoin", symbol: "btc", market_cap_rank: 1 },
      ],
    });
    expect(hits.map((h) => h.id)).toEqual(["bitcoin", "bitcoin-cash", "tiny-btc"]);
    expect(hits[0]).toEqual({ id: "bitcoin", symbol: "BTC", name: "Bitcoin", rank: 1 });
  });

  it("skips malformed entries and bad ids", () => {
    expect(
      parseSearch({
        coins: [null, { id: 5 }, { id: "Bad Id!", name: "x", symbol: "x" }, { id: "ok", name: "Ok" }],
      }),
    ).toEqual([]);
  });

  it("is empty for anything that is not a search reply", () => {
    expect(parseSearch(null)).toEqual([]);
    expect(parseSearch({ error: "rate limited" })).toEqual([]);
  });
});

describe("parsePrices", () => {
  it("reads price and 24h change", () => {
    const m = parsePrices({ bitcoin: { usd: 64000.5, usd_24h_change: -1.25 } });
    expect(m.get("bitcoin")).toEqual({ priceUsd: 64000.5, change24hPct: -1.25 });
  });

  it("keeps a price with no change figure", () => {
    expect(parsePrices({ dogecoin: { usd: 0.12 } }).get("dogecoin")).toEqual({
      priceUsd: 0.12,
      change24hPct: null,
    });
  });

  it("drops zero, missing and non-numeric prices instead of treating them as 0", () => {
    const m = parsePrices({ a: { usd: 0 }, b: {}, c: { usd: "5" }, d: null, e: { usd: 1 } });
    expect([...m.keys()]).toEqual(["e"]);
  });

  it("is empty for a rate-limit reply", () => {
    expect(parsePrices({ status: { error_code: 429 } }).size).toBe(0);
  });
});

describe("isCoinId", () => {
  it("accepts CoinGecko ids and rejects anything that could change a URL", () => {
    expect(isCoinId("usd-coin")).toBe(true);
    expect(isCoinId("bitcoin,ethereum")).toBe(false);
    expect(isCoinId("../x")).toBe(false);
    expect(isCoinId("")).toBe(false);
  });
});

describe("parseMarkets", () => {
  it("reads price, rank, changes and sparkline", () => {
    const [c] = parseMarkets([
      {
        id: "bitcoin",
        symbol: "btc",
        name: "Bitcoin",
        market_cap_rank: 1,
        current_price: 64000,
        price_change_percentage_24h_in_currency: -1.5,
        price_change_percentage_7d_in_currency: 4.2,
        sparkline_in_7d: { price: [1, 2, "x", 3] },
      },
    ]);
    expect(c).toMatchObject({ id: "bitcoin", symbol: "BTC", rank: 1, priceUsd: 64000, change24hPct: -1.5, change7dPct: 4.2 });
    expect(c.spark).toEqual([1, 2, 3]);
  });

  it("skips coins with no usable price or a bad id, and non-lists", () => {
    expect(parseMarkets([{ id: "a", symbol: "a", name: "A", current_price: null }, { id: "B d", symbol: "b", name: "B", current_price: 1 }])).toEqual([]);
    expect(parseMarkets({ error: "x" })).toEqual([]);
  });

  it("tolerates a missing sparkline", () => {
    expect(parseMarkets([{ id: "a", symbol: "a", name: "A", current_price: 1 }])[0].spark).toEqual([]);
  });
});

describe("parseHistory", () => {
  it("returns time-ordered points and drops bad pairs", () => {
    expect(parseHistory({ prices: [[2000, 3], [1000, 2], [3000, null], "x", [4000, 0]] })).toEqual([
      { t: 1000, price: 2 },
      { t: 2000, price: 3 },
    ]);
  });
  it("is empty for anything else", () => {
    expect(parseHistory(null)).toEqual([]);
    expect(parseHistory({})).toEqual([]);
  });
});

describe("parseMarkets: size fields", () => {
  it("reads market cap and volume", () => {
    const [c] = parseMarkets([{ id: "a", symbol: "a", name: "A", current_price: 1, market_cap: 1000, total_volume: 50 }]);
    expect(c.marketCapUsd).toBe(1000);
    expect(c.volume24hUsd).toBe(50);
  });
});

describe("parseGlobal", () => {
  const ok = {
    data: {
      total_market_cap: { usd: 1.75e12 },
      total_volume: { usd: 4.9e10 },
      market_cap_change_percentage_24h_usd: -5.5,
      market_cap_percentage: { btc: 55.2, eth: 10.7 },
      fear_and_greed_index: { value: 18, sentiment: "extreme_fear" },
    },
  };

  it("reads totals, dominance and fear and greed", () => {
    expect(parseGlobal(ok)).toEqual({
      totalCapUsd: 1.75e12,
      capChange24hPct: -5.5,
      volume24hUsd: 4.9e10,
      btcDominancePct: 55.2,
      ethDominancePct: 10.7,
      fearGreed: { value: 18, sentiment: "extreme fear" },
    });
  });

  it("leaves fear and greed out when it is missing or out of range", () => {
    const rest: Record<string, unknown> = { ...ok.data };
    delete rest.fear_and_greed_index;
    expect(parseGlobal({ data: rest })?.fearGreed).toBeNull();
    expect(parseGlobal({ data: { ...rest, fear_and_greed_index: { value: 500 } } })?.fearGreed).toBeNull();
  });

  it("is null without a usable total", () => {
    expect(parseGlobal({ data: {} })).toBeNull();
    expect(parseGlobal(null)).toBeNull();
    expect(parseGlobal({ data: { total_market_cap: { usd: 0 } } })).toBeNull();
  });
});

describe("plainText", () => {
  it("removes tags and decodes entities", () => {
    expect(plainText('A <a href="x">link</a> &amp; more &quot;text&quot;')).toBe('A link & more "text"');
  });
  it("shortens at a word with an ellipsis", () => {
    const t = plainText("word ".repeat(200), 50);
    expect(t.endsWith("…")).toBe(true);
    expect(t.length).toBeLessThanOrEqual(51);
  });
});

describe("parseCoinDetail", () => {
  const raw = {
    id: "solana",
    symbol: "sol",
    name: "Solana",
    market_cap_rank: 7,
    categories: ["Layer 1 (L1)", null, "Solana Ecosystem"],
    description: { en: "<p>Fast chain.</p>" },
    links: { homepage: ["http://insecure.example", "https://solana.com"] },
    market_data: {
      current_price: { usd: 58.6 },
      market_cap: { usd: 3.5e10 },
      fully_diluted_valuation: { usd: 3.75e10 },
      total_volume: { usd: 1.6e9 },
      circulating_supply: 596.7e6,
      total_supply: 640e6,
      max_supply: null,
      ath: { usd: 293.3 },
      ath_change_percentage: { usd: -80 },
      ath_date: { usd: "2025-01-19T00:00:00.000Z" },
      atl: { usd: 0.5 },
      atl_change_percentage: { usd: 11605 },
      atl_date: { usd: "2020-05-11T00:00:00.000Z" },
      price_change_percentage_24h: -3,
      price_change_percentage_7d: -1,
      price_change_percentage_30d: -17,
      price_change_percentage_200d: -40,
      price_change_percentage_1y: -52,
    },
  };

  it("reads the fields we show", () => {
    const d = parseCoinDetail(raw)!;
    expect(d).toMatchObject({
      id: "solana",
      symbol: "SOL",
      rank: 7,
      description: "Fast chain.",
      priceUsd: 58.6,
      marketCapUsd: 3.5e10,
      fdvUsd: 3.75e10,
      max: null,
      athDate: "2025-01-19",
      athChangePct: -80,
    });
    expect(d.changes).toEqual({ d1: -3, d7: -1, d30: -17, d200: -40, y1: -52 });
    expect(d.categories).toEqual(["Layer 1 (L1)", "Solana Ecosystem"]);
  });

  it("keeps only an https homepage", () => {
    expect(parseCoinDetail(raw)!.homepage).toBe("https://solana.com");
    expect(parseCoinDetail({ ...raw, links: { homepage: ["http://x.example"] } })!.homepage).toBeNull();
  });

  it("copes with missing market data", () => {
    const d = parseCoinDetail({ id: "x", symbol: "x", name: "X" })!;
    expect(d.priceUsd).toBeNull();
    expect(d.changes.y1).toBeNull();
  });

  it("rejects a bad id or shape", () => {
    expect(parseCoinDetail({ id: "Bad Id", symbol: "x", name: "X" })).toBeNull();
    expect(parseCoinDetail(null)).toBeNull();
  });
});

describe("parseMarketDetails", () => {
  const row = {
    id: "bitcoin",
    symbol: "btc",
    name: "Bitcoin",
    market_cap_rank: 1,
    current_price: 48262,
    market_cap: 9.7e11,
    fully_diluted_valuation: 1.01e12,
    total_volume: 2.2e10,
    circulating_supply: 20.1e6,
    total_supply: 20.1e6,
    max_supply: 21e6,
    ath: 126080,
    ath_change_percentage: -61.7,
    ath_date: "2025-10-06T10:57:42.000Z",
    atl: 67.81,
    atl_change_percentage: 71072,
    atl_date: "2013-07-05T16:00:00.000Z",
    price_change_percentage_24h: -3.1,
    price_change_percentage_24h_in_currency: -3.2,
    price_change_percentage_7d_in_currency: 4.9,
    price_change_percentage_1y_in_currency: -35,
  };

  it("maps a markets row to the coin-detail shape", () => {
    const [d] = parseMarketDetails([row]);
    expect(d).toMatchObject({ id: "bitcoin", symbol: "BTC", rank: 1, priceUsd: 48262, fdvUsd: 1.01e12, max: 21e6, athDate: "2025-10-06", athChangePct: -61.7 });
    expect(d.changes).toEqual({ d1: -3.2, d7: 4.9, d30: null, d200: null, y1: -35 });
    expect(d.description).toBe("");
  });

  it("falls back to the plain 24h figure and skips bad rows", () => {
    const [d] = parseMarketDetails([{ ...row, price_change_percentage_24h_in_currency: undefined }, null, { id: "Bad Id", symbol: "x", name: "X" }]);
    expect(d.changes.d1).toBe(-3.1);
    expect(parseMarketDetails([null, { id: "Bad Id", symbol: "x", name: "X" }])).toEqual([]);
  });

  it("is empty for anything but a list", () => {
    expect(parseMarketDetails({ status: { error_code: 429 } })).toEqual([]);
  });
});
