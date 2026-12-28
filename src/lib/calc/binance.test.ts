import { describe, expect, it } from "vitest";
import { BINANCE_PAIRS, mergeDaily, pairFor, parseKlines, SIM_COIN_NAMES, SIM_COINS } from "./binance";

const k = (t: number, close: string) => [t, "1", "2", "0.5", close, "100", t + 86_399_999, "0", 1, "0", "0", "0"];

describe("parseKlines", () => {
  it("reads open time and close, oldest first", () => {
    expect(parseKlines([k(2000, "3.5"), k(1000, "2.5")])).toEqual([{ t: 1000, price: 2.5 }, { t: 2000, price: 3.5 }]);
  });
  it("skips short rows and unusable closes", () => {
    expect(parseKlines([[1], k(1, "0"), k(2, "abc"), k(3, "4")])).toEqual([{ t: 3, price: 4 }]);
  });
  it("is empty for anything that is not a list", () => {
    expect(parseKlines({ code: -1121, msg: "Invalid symbol." })).toEqual([]);
    expect(parseKlines(null)).toEqual([]);
  });
});

describe("pairs", () => {
  it("matches by CoinGecko id only", () => {
    expect(pairFor("bitcoin")).toBe("BTCUSDT");
    expect(pairFor("near")).toBe("NEARUSDT");
    expect(pairFor("fake-btc")).toBeNull();
    expect(pairFor("constructor")).toBeNull();
    expect(pairFor("__proto__")).toBeNull();
  });
  it("lists every supported coin once with a USDT pair", () => {
    expect(SIM_COINS).toEqual(Object.keys(BINANCE_PAIRS));
    expect(Object.values(BINANCE_PAIRS).every((p) => /^[A-Z0-9]+USDT$/.test(p))).toBe(true);
    expect(new Set(Object.values(BINANCE_PAIRS)).size).toBe(SIM_COINS.length);
  });
});

describe("names", () => {
  it("has a name for every supported coin", () => {
    expect(Object.keys(SIM_COIN_NAMES).sort()).toEqual([...SIM_COINS].sort());
  });
});

describe("mergeDaily", () => {
  it("joins runs, the newer reading winning on a shared day", () => {
    expect(mergeDaily([{ t: 1, price: 1 }, { t: 2, price: 2 }], [{ t: 2, price: 9 }, { t: 3, price: 3 }])).toEqual([
      { t: 1, price: 1 },
      { t: 2, price: 9 },
      { t: 3, price: 3 },
    ]);
  });
});
