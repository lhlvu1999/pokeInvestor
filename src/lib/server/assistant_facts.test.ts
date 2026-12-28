import { describe, expect, it } from "vitest";
import { computePosition, valuePosition } from "@/lib/calc/crypto";
import { researchMetrics } from "@/lib/calc/crypto_research";
import { correlationMatrix } from "@/lib/calc/crypto_compare";
import { describeStrategy, simulate, type StrategySpec } from "@/lib/calc/crypto_strategies";
import { horizonOutcomes, parseSimParams } from "@/lib/calc/crypto_sim";
import { startSensitivity } from "@/lib/calc/crypto_sim_analysis";
import type { CoinDetail } from "@/lib/calc/coingecko";
import { coinFacts, compareFacts, holdingsFacts, simFacts } from "./assistant_facts";
import type { CryptoHolding } from "./crypto";

const DAY = 86_400_000;
const series = Array.from({ length: 400 }, (_, i) => ({ t: Date.UTC(2025, 0, 1) + i * DAY, price: 100 + i + 20 * Math.sin(i / 9) }));

const holding = (id: string, symbol: string, name: string, priceUsd: number | null): CryptoHolding => {
  const transactions = [
    { type: "buy", quantity: 2, totalCents: 20_000, occurredOn: "2026-01-01" },
    { type: "sell", quantity: 1, totalCents: 33_333, occurredOn: "2026-02-01" },
  ] as unknown as CryptoHolding["transactions"];
  const position = computePosition(transactions);
  return { asset: { id, symbol, name, priceUsd } as CryptoHolding["asset"], position, valued: valuePosition(position, priceUsd), transactions };
};
const totals = { valueCents: 30_000, costCents: 10_000, unrealizedCents: 20_000, realizedCents: 23_333, unpriced: 0 };

const detail = (over: Partial<CoinDetail> = {}): CoinDetail => ({
  id: "foo", symbol: "FOO", name: "Foo", rank: 7, categories: ["Layer 1"], description: "A chain.", homepage: "https://foo.example", priceUsd: 480, marketCapUsd: 4.8e9, fdvUsd: 9.6e9,
  volume24hUsd: 2.4e8, circulating: 1e7, total: 2e7, max: 2e7, athUsd: 600, athChangePct: -20, athDate: "2025-05-01", atlUsd: 1, atlChangePct: 47900, atlDate: "2020-01-01",
  changes: { d1: 1.25, d7: -3, d30: 10, d200: 50, y1: null }, ...over,
});

describe("what the assistant is given", () => {
  it("says how much of each coin is held and what it cost, but not trades or realized profit", () => {
    const text = holdingsFacts({ holdings: [holding("foo", "FOO", "Foo", 300)], totals });
    expect(text).toBe(
      "- Foo (FOO): 1 held, cost $100.00, average $100.00 each, worth $300.00 (100% of crypto holdings), unrealized $200.00 (+200.0%)\n- All crypto: worth $300.00, cost $100.00",
    );
    expect(text).not.toMatch(/2026-0|333|realized profit/i);
    expect(holdingsFacts({ holdings: [], totals })).toBe("No crypto holdings recorded.");
    expect(holdingsFacts({ holdings: [holding("foo", "FOO", "Foo", null)], totals: { ...totals, valueCents: 0, unpriced: 1 } })).toContain("no price yet");
  });

  it("gives the research page's figures with their signs", () => {
    const r = { ok: true as const, detail: detail(), metrics: researchMetrics(detail(), series, series.map((p) => ({ ...p, price: p.price * 2 }))), noHistory: false, historyNote: null, mine: holding("foo", "FOO", "Foo", 300), watches: [{ direction: "below", targetUsd: 123.45 }] };
    const text = coinFacts(r);
    expect(text).toContain("rank #7; market cap $4.8B; fully diluted value $9.6B; 24h volume $240M (5.0% of market cap)");
    expect(text).toContain("Supply out: 50% of the maximum supply");
    expect(text).toContain("Change: 24h +1.3%, 7 days -3.0%, 30 days +10.0%, 1 year not available");
    expect(text).toContain("now -20.0% from it");
    // Price watches are yours and were not part of what you agreed to send.
    expect(text).not.toContain("123.45");
    expect(text).not.toMatch(/NaN|undefined|null|Infinity/);
  });

  it("copes with a coin that has no history", () => {
    const d = detail({ priceUsd: null, max: null, total: null, circulating: null, athUsd: null, athDate: null, athChangePct: null, description: "", categories: [] });
    const text = coinFacts({ ok: true, detail: d, metrics: researchMetrics(d, null, null), noHistory: true, historyNote: null, mine: null, watches: [] });
    expect(text).toContain("The price history could not be loaded");
    expect(text).not.toMatch(/NaN|undefined|null|Infinity/);
  });

  it("gives every compared coin and pair", () => {
    const coins = [detail(), detail({ id: "bar", symbol: "BAR", name: "Bar" })].map((d) => ({ detail: d, metrics: researchMetrics(d, series, null), series, change90: 0.1, mine: false }));
    const text = compareFacts({ ok: true, coins, matrix: correlationMatrix(coins.map((c) => ({ id: c.detail.id, points: series })), 90), unknown: [], notes: ["Old prices."] });
    expect(text).toContain("FOO (FOO):");
    expect(text).toContain("BAR (BAR):");
    expect(text).toContain("- FOO and BAR: 1.00");
    expect(text).toContain("Change over 90 days: +10.0%");
    expect(text).toContain("- Old prices.");
  });

  it("gives the simulator's results as shown", () => {
    const params = parseSimParams({ coin: "ethereum", amount: "1000", horizon: "6m", f: "1", s: "lump,trend" }, () => true);
    const startT = series[series.length - 1].t - 182 * DAY;
    const run = (spec: StrategySpec) => ({ spec, label: describeStrategy(spec), result: simulate(series, spec, { budget: 1000, startT, feePct: 0.1 }) });
    const runs = params.strategies.map(run);
    const text = simFacts({
      ok: true, params, firstDay: "2025-01-01", lastDay: "2026-02-04", days: 400, clamped: false, coin: { coin: "ethereum", runs }, btc: { coin: "bitcoin", runs: [{ ...runs[0], result: null }] },
      outcomes: [{ label: "30 days", days: 30, result: horizonOutcomes(series, 30) }, { label: "4 years", days: 1461, result: null }],
      notes: [], findings: ["A finding."], sensitivity: startSensitivity(series, params.strategies, { budget: 1000, feePct: 0.1, lengthDays: 182, stride: 7 }), explorer: [],
      data: { firstDay: "2025-01-01", lastDay: "2026-02-04", days: 400, refreshed: null, source: "saved" as never }, portfolioUsd: null,
    });
    expect(text).toContain("SETTINGS: Ethereum (ETH); $1,000.00 in total; looking back 6 months (2025-08-06 to 2026-02-04); fee 0.1% per trade.");
    expect(text).toContain(`Ethereum (ETH), ${runs[0].label}: ended worth $`);
    expect(text).toContain("- Bitcoin, ");
    expect(text).toContain("not enough history to run");
    expect(text).toContain("- A finding.");
    expect(text).toContain("IF IT HAD STARTED ON ANOTHER DAY");
    expect(text).not.toMatch(/NaN|undefined|null|Infinity/);
  });
});
