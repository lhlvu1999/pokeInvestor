import { describe, expect, it } from "vitest";
import { moneyText, plainNumber, pricePerCoin, readTrade, tradeText, type Trade, type TradeBasis } from "./crypto_trade";

const read = (quantity: string, basis: TradeBasis, money: string) => readTrade({ quantity, basis, money });
const trade = (quantity: string, basis: TradeBasis, money: string): Trade => {
  const r = read(quantity, basis, money);
  if (!r.ok) throw new Error(r.error);
  return r.trade;
};
const error = (quantity: string, basis: TradeBasis, money: string) => {
  const r = read(quantity, basis, money);
  return r.ok ? null : r.error;
};

describe("reading a trade", () => {
  it("works out the total from coins and a price", () => {
    expect(trade("0.025", "price", "64,210.55")).toEqual({ quantity: 0.025, totalCents: 160526, priceUsd: 64210.55 });
    expect(trade("2000000", "price", "0.0000125")).toEqual({ quantity: 2000000, totalCents: 2500, priceUsd: 0.0000125 });
  });
  it("takes a total as it is and remembers no price", () => {
    expect(trade("0.5", "total", "$1,250")).toEqual({ quantity: 0.5, totalCents: 125000, priceUsd: null });
    expect(trade("1", "total", "2.5k").totalCents).toBe(250000);
    expect(trade("1", "total", "1605.26375").totalCents).toBe(160526);
  });
  it("rounds on the exact product, not on a float near it", () => {
    // 1.005 * 100 is 100.49999999999999 in floats.
    expect(1.005 * 100).toBeLessThan(100.5);
    expect(trade("1", "price", "1.005").totalCents).toBe(101);
    expect(trade("3", "price", "0.335").totalCents).toBe(101);
  });
  it("does not turn a decimal comma into a bigger number", () => {
    for (const q of ["0,5", "0,025", "1,5", "12,34"]) expect(error(q, "price", "10")).toMatch(/Use a point for decimals in the number of coins/);
    expect(error("1", "price", "0,45")).toMatch(/Use a point for decimals in the price/);
    expect(trade("1,250", "price", "1").quantity).toBe(1250);
    expect(trade("1,250,000.5", "price", "1").quantity).toBe(1250000.5);
  });
  it("says what is missing or wrong", () => {
    expect(error("", "price", "1")).toBe("Enter the number of coins.");
    expect(error("1", "price", " ")).toBe("Enter the price per coin.");
    expect(error("1", "total", "")).toBe("Enter the total.");
    for (const bad of ["0", "-1", "abc", "1e5", ".", "1.2.3", "0.000"]) expect(error(bad, "total", "5"), bad).toMatch(/must be a number above zero/);
    expect(error("0.0001", "price", "1")).toBe("That comes to less than one cent.");
    expect(error("1", "total", "99999999999999999")).toMatch(/more money/);
  });
});

describe("showing a saved trade", () => {
  it("gives back exactly what was typed, so saving it unchanged changes nothing", () => {
    for (const [q, b, m] of [["0.001", "price", "95123.45"], ["0.00000001", "price", "95123450"], ["123456789.12345678", "price", "0.00001234"], ["0.3", "total", "100.10"], ["7", "total", "0.01"]] as const) {
      const t = trade(q, b, m);
      expect(tradeText(t)).toEqual({ quantity: q, basis: b, money: m });
      expect(readTrade(tradeText(t))).toEqual({ ok: true, trade: t });
    }
  });
  it("shows the typed price, or works one out from the total", () => {
    expect(pricePerCoin(trade("0.001", "price", "95123.45"))).toBe(95123.45);
    expect(pricePerCoin(trade("0.5", "total", "1000"))).toBe(2000);
  });
  it("switches between price and total without changing the total", () => {
    for (const t of [trade("0.001", "total", "95.12"), trade("3", "total", "100"), trade("0.33333333", "total", "1234.56"), trade("2000000", "total", "25")]) {
      expect(trade(plainNumber(t.quantity), "price", moneyText(t, "price")).totalCents).toBe(t.totalCents);
    }
    expect(moneyText(trade("0.001", "total", "95.12"), "price")).toBe("95120");
    expect(moneyText(trade("0.025", "price", "64210.55"), "total")).toBe("1605.26");
  });
  it("ignores a price the total no longer follows from", () => {
    const odd: Trade = { quantity: 2, totalCents: 5000, priceUsd: 10 };
    expect(pricePerCoin(odd)).toBe(25);
    expect(tradeText(odd)).toEqual({ quantity: "2", basis: "total", money: "50.00" });
  });
  it("writes very small and very large numbers in full", () => {
    expect([1e-8, 1.5e-7, 0.5, 1e21, 1.25e22].map(plainNumber)).toEqual(["0.00000001", "0.00000015", "0.5", "1000000000000000000000", "12500000000000000000000"]);
  });
});
