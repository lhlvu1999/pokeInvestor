import { describe, expect, it } from "vitest";
import { SIM_COIN_NAMES, SIM_COINS } from "./binance";
import { compareSetup, matchCoin, readCompareAnswer, simSetup, simSetupSchema } from "./assistant_setup";
import { parseSimParams } from "./crypto_sim";
import { schedule } from "./crypto_strategies";

const NOW = Date.UTC(2026, 11, 28);
const setup = (raw: unknown) => simSetup(raw, SIM_COIN_NAMES, NOW);
const good = (raw: unknown) => {
  const s = setup(raw);
  if (!s.ok) throw new Error(s.error);
  return { ...s, params: parseSimParams(Object.fromEntries(new URL(s.href, "http://x").searchParams), (id) => SIM_COINS.includes(id)) };
};
const blank = { coin: null, amountUsd: null, amountIs: null, every: null, horizon: null, ways: [], spread: null, upfrontPct: null, dipPct: null, dipParts: null, feePct: null, withBitcoin: null, leftOut: [] };

describe("simulator settings from a sentence", () => {
  it("works out the total for an amount per month, so each buy is that amount", () => {
    const s = good({ ...blank, coin: "ethereum", amountUsd: 200, amountIs: "each", every: "month", horizon: "4y", ways: ["dca", "dip"], dipPct: 30 });
    const buys = schedule(NOW - 1461 * 86_400_000, NOW, "month", null).length;
    expect(s.params).toMatchObject({ coin: "ethereum", budget: 200 * buys, horizon: "4y" });
    expect(s.params.choices).toMatchObject({ keys: ["dca", "dip"], freq: "month", dipPct: 30 });
    expect(s.read.join(" ")).toContain(`$200 every month: ${buys} buys`);
    expect(s.read.join(" ")).not.toContain("assumed");
  });
  it("counts only the buys inside the spread", () => {
    const s = good({ ...blank, coin: "bitcoin", amountUsd: 100, amountIs: "each", every: "month", horizon: "2y", spread: "6", ways: ["dca"] });
    expect(s.params.budget).toBe(600);
    expect(s.params.choices.spread).toBe(6);
  });
  it("adds buying on a schedule when an amount per week came without it", () => {
    expect(good({ ...blank, coin: "bitcoin", amountUsd: 50, amountIs: "each", every: "week", horizon: "1y", ways: ["lump"] }).params.choices.keys).toEqual(["lump", "dca"]);
  });
  it("says what it had to assume", () => {
    const s = good({ ...blank, coin: "solana" });
    expect(s.params).toMatchObject({ coin: "solana", budget: 1000, horizon: "1y" });
    expect(s.read.at(-1)).toBe("assumed, because you did not say: the amount ($1,000), the length of time (1 year), the ways of buying");
  });
  it("ignores values the page does not offer", () => {
    const s = good({ ...blank, coin: "madeupcoin", amountUsd: 500, amountIs: "total", horizon: "9y", ways: ["yolo", "lump"], dipPct: 25, feePct: 90 });
    expect(s.params).toMatchObject({ coin: "bitcoin", budget: 500, horizon: "1y", feePct: 0.1 });
    expect(s.params.choices).toMatchObject({ keys: ["lump"], dipPct: 20 });
    expect(s.read.at(-1)).toContain("the coin (Bitcoin)");
  });
  it("turns down what it cannot use", () => {
    expect(setup(null).ok).toBe(false);
    expect(setup("buy")).toMatchObject({ ok: false });
    expect(setup(blank)).toEqual({ ok: false, error: "That did not mention a coin, an amount, a length of time or a way of buying." });
    expect(setup({ ...blank, leftOut: ["shorting"] })).toEqual({ ok: false, error: "The simulator cannot do that: shorting." });
    expect(setup({ ...blank, coin: "bitcoin", amountUsd: 200, amountIs: "each", horizon: "max" })).toMatchObject({ ok: false });
    expect(setup({ ...blank, amountUsd: 5e9, amountIs: "total" })).toMatchObject({ ok: false });
  });
  it("leaves Bitcoin alongside unless told not to", () => {
    expect(good({ ...blank, coin: "solana" }).params.compareBtc).toBe(true);
    expect(good({ ...blank, coin: "solana", withBitcoin: false }).params.compareBtc).toBe(false);
  });
  it("does not treat an inherited object key as a coin", () => {
    expect(good({ ...blank, coin: "constructor", amountUsd: 5 }).params.coin).toBe("bitcoin");
  });
  it("asks for every setting, so none is silently missing", () => {
    const s = simSetupSchema(SIM_COINS) as { properties: object; required: string[] };
    expect(s.required).toEqual(Object.keys(s.properties));
    expect(Object.keys(s.properties)).toEqual(Object.keys(blank));
  });
});

describe("coins to compare from a sentence", () => {
  const known = [
    { id: "bitcoin", symbol: "BTC", name: "Bitcoin" },
    { id: "ethereum", symbol: "ETH", name: "Ethereum" },
    { id: "solana", symbol: "SOL", name: "Solana" },
    { id: "wrapped-solana", symbol: "SOL", name: "Wrapped SOL" },
  ];
  it("matches by name, then id, then ticker, taking the largest of several", () => {
    expect(matchCoin({ name: "wrapped sol", symbol: "SOL", id: null }, known)?.id).toBe("wrapped-solana");
    expect(matchCoin({ name: "", symbol: "sol", id: null }, known)?.id).toBe("solana");
    expect(matchCoin({ name: "Ether", symbol: "ETH", id: "ethereum" }, known)?.id).toBe("ethereum");
    // An id that belongs to a different ticker was a guess.
    expect(matchCoin({ name: "Something", symbol: "SMT", id: "bitcoin" }, known)).toBeNull();
    expect(matchCoin({ name: "", symbol: "", id: null }, known)).toBeNull();
  });
  it("builds the address and says what it could not find", () => {
    expect(compareSetup([known[0], known[1], known[0]], ["Foo"], ["a price forecast"])).toEqual({
      ok: true,
      href: "/crypto/compare?coins=bitcoin,ethereum",
      read: ["Bitcoin (BTC), Ethereum (ETH)"],
      leftOut: ["no coin found for Foo", "a price forecast"],
    });
    expect(compareSetup([known[0]], [], [])).toEqual({ ok: false, error: "Name at least 2 coins to compare." });
    expect(compareSetup([known[0]], ["Foo"], []).ok).toBe(false);
  });
  it("tidies whatever comes back", () => {
    expect(readCompareAnswer(undefined)).toEqual({ coins: [], leftOut: [] });
    expect(readCompareAnswer({ coins: [{ name: " Bitcoin ", symbol: 5 }, {}], leftOut: ["  a\n b ", 3] })).toEqual({ coins: [{ name: "Bitcoin", symbol: "", id: null }], leftOut: [] });
    expect(readCompareAnswer({ coins: Array.from({ length: 9 }, (_, i) => ({ name: `c${i}`, symbol: "", id: null })) }).coins).toHaveLength(5);
  });
});
