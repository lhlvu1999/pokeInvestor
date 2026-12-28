/**
 * Writes what a crypto page shows as plain text for the assistant. This text is everything it gets about you, and the
 * page can show it word for word ("See what is sent"), so it stays readable.
 *
 * From your own records it includes how much of each coin you hold, what it cost and what it is worth. Buys and sells
 * one by one, realized profit, price watches, target mix and notes are left out.
 *
 * Only types are imported from the loaders, so this runs in a test without a database.
 */

import { formatQuantity, formatUsdPrice } from "@/lib/calc/crypto";
import { SIM_COIN_NAMES } from "@/lib/calc/binance";
import { HORIZONS } from "@/lib/calc/crypto_sim";
import type { Backtest } from "@/lib/calc/crypto_strategies";
import { formatAmount } from "@/lib/currency";
import type { CryptoOverview } from "./crypto";
import type { Compare } from "./crypto_compare";
import type { Research } from "./crypto_research";
import type { SimResult } from "./crypto_sim";

const day = (t: number) => new Date(t).toISOString().slice(0, 10);
const usd = (dollars: number) => formatAmount(Math.round(dollars * 100), "USD");
const pct = (f: number | null | undefined, digits = 1) => (f == null || !Number.isFinite(f) ? "not available" : `${f > 0 ? "+" : ""}${(f * 100).toFixed(digits)}%`);
const share = (f: number | null | undefined) => (f == null || !Number.isFinite(f) ? "not available" : `${Math.round(f * 100)}%`);
const big = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
const bigUsd = (v: number | null) => (v == null ? "not available" : `$${big.format(v)}`);
const price = (v: number | null) => (v == null ? "not available" : formatUsdPrice(v));

/** What you hold, largest first. */
export function holdingsFacts(o: Pick<CryptoOverview, "holdings" | "totals">): string {
  if (o.holdings.length === 0) return "No crypto holdings recorded.";
  const total = o.totals.valueCents;
  return [
    ...o.holdings.map((h) => {
      const v = h.valued;
      const worth =
        v.valueCents == null
          ? "no price yet"
          : `worth ${usd(v.valueCents / 100)}${total > 0 ? ` (${share(v.valueCents / total)} of crypto holdings)` : ""}, unrealized ${usd((v.unrealizedCents ?? 0) / 100)} (${pct(v.returnPct)})`;
      return `- ${h.asset.name} (${h.asset.symbol}): ${formatQuantity(h.position.quantity)} held, cost ${usd(h.position.costCents / 100)}, average ${price(v.avgCostUsd)} each, ${worth}`;
    }),
    `- All crypto: worth ${usd(total / 100)}, cost ${usd(o.totals.costCents / 100)}${o.totals.unpriced > 0 ? ` (${o.totals.unpriced} held without a price, not counted in the worth)` : ""}`,
  ].join("\n");
}

function resultFacts(name: string, label: string, b: Backtest | null): string {
  if (!b) return `- ${name}, ${label}: not enough history to run`;
  const d = b.maxDrawdown;
  return [
    `- ${name}, ${label}: ended worth ${usd(b.finalValue)}, profit ${usd(b.profit)}, return ${pct(b.returnPct)}${b.annualized != null ? ` (${pct(b.annualized)} a year)` : ""}`,
    `  biggest fall from a peak ${pct(d.pct)} (${day(d.peakT)} to ${day(d.troughT)}, ${d.recoveredT ? `back to that peak ${day(d.recoveredT)}` : "not back to that peak since"})`,
    `  lowest ${pct(b.lowest.pct)} against the starting amount (${day(b.lowest.t)}); below the starting amount on ${share(b.belowBudgetShare)} of days, longest run ${b.longestBelowDays} days`,
    `  buys: ${b.buys}, sells: ${b.sells}, fees ${usd(b.feesPaid)}; on average ${share(b.averageInvested)} of the amount was in the coin; ${usd(b.cashLeft)} still in cash at the end`,
  ].join("\n");
}

export function simFacts(r: Extract<SimResult, { ok: true }>): string {
  const p = r.params;
  const name = SIM_COIN_NAMES[p.coin] ?? p.coin;
  const first = r.coin.runs.find((x) => x.result)?.result;
  const s = r.sensitivity;
  return [
    "PAGE: Crypto simulator. It replays history with real daily closing prices; it is not a forecast.",
    `SETTINGS: ${name}; ${usd(p.budget)} in total; looking back ${HORIZONS.find((h) => h.key === p.horizon)?.label.toLowerCase()}${first ? ` (${day(first.startT)} to ${day(first.endT)})` : ""}; fee ${p.feePct}% per trade${r.clamped ? `; the coin's history starts ${r.firstDay}, so the period is shorter than asked` : ""}.`,
    "Every way of buying starts with the whole amount as cash; unspent money earns nothing and counts in the totals. Taxes and slippage are not included.",
    `RESULTS:\n${[...r.coin.runs.map((x) => resultFacts(name, x.label, x.result)), ...(r.btc?.runs.map((x) => resultFacts("Bitcoin", x.label, x.result)) ?? [])].join("\n")}`,
    ...(r.findings.length > 0 ? [`WHAT THE PAGE POINTS OUT:\n${r.findings.map((f) => `- ${f}`).join("\n")}`] : []),
    ...(s
      ? [
          `IF IT HAD STARTED ON ANOTHER DAY (${s.starts} start days, each followed for ${s.lengthDays} days; they overlap, so only about ${s.independent} separate periods):\n${s.rows
            .map(
              (x) =>
                `- ${x.label}: middle return ${pct(x.median)}, 8 in 10 between ${pct(x.p10)} and ${pct(x.p90)}, best ${pct(x.best.pct)}, worst ${pct(x.worst.pct)}, in profit from ${share(x.profitableShare)} of start days${x.beatLumpShare != null ? `, beat buying all at once from ${share(x.beatLumpShare)}` : ""}, typical biggest fall ${pct(x.medianDrawdown)}`,
            )
            .join("\n")}`,
        ]
      : []),
    `HOW EACH LENGTH OF TIME HAS GONE for ${name}, buying all at once, from every start day in the history (${r.firstDay} to ${r.lastDay}):\n${r.outcomes
      .map((o) =>
        o.result
          ? `- Over ${o.label}: middle return ${pct(o.result.median)}, 8 in 10 between ${pct(o.result.p10)} and ${pct(o.result.p90)}, ended lower ${share(o.result.lossShare)} of the time, about ${o.result.independent} separate periods`
          : `- Over ${o.label}: not enough history`,
      )
      .join("\n")}`,
    ...(r.notes.length > 0 ? [`NOTES ON THE DATA:\n${r.notes.map((n) => `- ${n}`).join("\n")}`] : []),
  ].join("\n\n");
}

type Coin = Pick<Extract<Compare, { ok: true }>["coins"][number], "detail" | "metrics">;

/** The figures both the research and the comparison page show for a coin. */
function coinLines({ detail: d, metrics: m }: Coin): string[] {
  const s = m.supply;
  return [
    `Price ${price(d.priceUsd)}; rank ${d.rank != null ? `#${d.rank}` : "not available"}; market cap ${bigUsd(d.marketCapUsd)}; fully diluted value ${bigUsd(d.fdvUsd)}; 24h volume ${bigUsd(d.volume24hUsd)} (${pct(s.volumeToCap).replace("+", "")} of market cap)`,
    `Supply out: ${share(s.circulatingShare)}${s.basis ? ` of the ${s.basis === "max" ? "maximum" : "total"} supply` : ""}`,
    `Change: 24h ${pct(d.changes.d1 == null ? null : d.changes.d1 / 100)}, 7 days ${pct(d.changes.d7 == null ? null : d.changes.d7 / 100)}, 30 days ${pct(d.changes.d30 == null ? null : d.changes.d30 / 100)}, 1 year ${pct(d.changes.y1 == null ? null : d.changes.y1 / 100)}`,
    `All-time high ${price(d.athUsd)}${d.athDate ? ` (${d.athDate})` : ""}, now ${pct(d.athChangePct == null ? null : d.athChangePct / 100)} from it`,
    `Against its 50-day average ${pct(m.priceVs50)}, against its 200-day average ${pct(m.priceVs200)}`,
    m.range1y ? `Past year: low ${price(m.range1y.low)}, high ${price(m.range1y.high)}, now ${share(m.range1y.position)} of the way from low to high` : "Past year range: not available",
    m.risk
      ? `Usual daily move ${m.risk.dailyMovePct.toFixed(1)}% (30 days); worst fall in 90 days ${pct(m.risk.maxDrawdown)}; now ${pct(m.risk.fromPeak)} from its 90-day peak`
      : "Risk figures: not available",
    ...(m.btcCorrelation != null ? [`Moves with Bitcoin: ${m.btcCorrelation.toFixed(2)} (-1 opposite, 1 in step; 90 days of daily changes)`] : []),
  ];
}

export function coinFacts(r: Extract<Research, { ok: true }>): string {
  const d = r.detail;
  return [
    `PAGE: Research page for ${d.name} (${d.symbol}). Figures from CoinGecko.`,
    `FIGURES:\n${coinLines(r).map((l) => `- ${l}`).join("\n")}`,
    ...(r.metrics.vsBtc
      ? [
          `AGAINST BITCOIN:\n${r.metrics.vsBtc
            .map((v) => (v.diff == null ? `- ${v.days} days: not enough history` : `- ${v.days} days: ${d.symbol} ${pct(v.coin)}, Bitcoin ${pct(v.btc)}`))
            .join("\n")}`,
        ]
      : []),
    ...(d.categories.length > 0 ? [`CATEGORIES (from CoinGecko): ${d.categories.join(", ")}`] : []),
    ...(d.description ? [`DESCRIPTION (written by CoinGecko or the project): ${d.description}`] : []),
    ...(r.noHistory ? ["The price history could not be loaded, so the trend and risk figures are missing."] : r.historyNote ? [r.historyNote] : []),
  ].join("\n\n");
}

export function compareFacts(r: Extract<Compare, { ok: true }>): string {
  const pairs = r.coins.flatMap((a, i) =>
    r.coins.slice(i + 1).map((b, k) => {
      const v = r.matrix[i][i + 1 + k];
      return `- ${a.detail.symbol} and ${b.detail.symbol}: ${v == null ? "not available" : v.toFixed(2)}`;
    }),
  );
  return [
    `PAGE: Comparison of ${r.coins.map((c) => `${c.detail.name} (${c.detail.symbol})`).join(", ")}. Figures from CoinGecko.`,
    ...r.coins.map((c) => `${c.detail.name.toUpperCase()} (${c.detail.symbol}):\n${[...coinLines(c), `Change over 90 days: ${pct(c.change90)}`].map((l) => `- ${l}`).join("\n")}`),
    ...(pairs.length > 0 ? [`HOW CLOSELY THEY MOVE TOGETHER (-1 opposite, 1 in step; 90 days of daily changes):\n${pairs.join("\n")}`] : []),
    ...(r.notes.length > 0 ? [`NOTES ON THE DATA:\n${r.notes.map((n) => `- ${n}`).join("\n")}`] : []),
  ].join("\n\n");
}
