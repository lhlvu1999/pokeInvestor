import { describe, expect, it } from "vitest";
import { isCoinId, parsePrices, parseSearch } from "./coingecko";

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
