export const dynamic = "force-dynamic";

import Link from "next/link";
import type { ReactNode } from "react";
import { Card } from "@/components/ui";
import { isCoinId } from "@/lib/calc/coingecko";
import { formatUsdPrice } from "@/lib/calc/crypto";
import { correlationWords, leaders, MAX_COMPARE, MIN_COMPARE, parseCompareIds } from "@/lib/calc/crypto_compare";
import { CoinGeckoError, fetchCoinsByIds } from "@/lib/coingecko";
import { assistantAvailable } from "@/lib/server/assistant";
import { compareFacts } from "@/lib/server/assistant_facts";
import { rememberShown } from "@/lib/server/assistant_shown";
import { getCryptoOverview } from "@/lib/server/crypto";
import { loadCompare, type CompareCoin } from "@/lib/server/crypto_compare";
import { AskClaude } from "../AskClaude";
import { CompareChart } from "../CompareChart";
import { CompareControls } from "../CompareControls";
import { COMPARE_COLORS } from "../compareColors";
import { DescribeIt } from "../DescribeIt";
import { compactUsd, pct, tone } from "../format";

const SUGGESTED = [
  ["Bitcoin vs Ethereum", "bitcoin,ethereum"],
  ["Top four layer 1s", "bitcoin,ethereum,solana,cardano"],
  ["Bitcoin, Ethereum, Solana", "bitcoin,ethereum,solana"],
] as const;

type Row = {
  label: string;
  hint: string;
  get: (c: CompareCoin) => number | null;
  fmt: (n: number) => string;
  /** Which end leads the row; none means the row is shown without a marker. */
  lead?: "high" | "low";
  tone?: boolean;
};

const whole = (n: number) => `${Math.round(n * 100)}%`;
const one = (n: number) => `${(n * 100).toFixed(1)}%`;
const frac = (n: number) => pct(n);
const fromPct = (v: number | null | undefined) => (v == null ? null : v / 100);

const GROUPS: { title: string; rows: Row[] }[] = [
  {
    title: "Size and supply",
    rows: [
      { label: "Rank", hint: "By market cap among all coins", get: (c) => c.detail.rank, fmt: (n) => `#${n}`, lead: "low" },
      { label: "Market cap", hint: "Price times coins in circulation", get: (c) => c.detail.marketCapUsd, fmt: compactUsd, lead: "high" },
      { label: "Fully diluted value", hint: "Price times every coin that will exist", get: (c) => c.detail.fdvUsd, fmt: compactUsd },
      { label: "Supply already out", hint: "Circulating share of the maximum (or total) supply", get: (c) => c.metrics.supply.circulatingShare, fmt: whole, lead: "high" },
      { label: "24h volume", hint: "Dollars traded in a day", get: (c) => c.detail.volume24hUsd, fmt: compactUsd, lead: "high" },
      { label: "Volume ÷ market cap", hint: "How much of the coin changed hands in a day", get: (c) => c.metrics.supply.volumeToCap, fmt: one, lead: "high" },
    ],
  },
  {
    title: "Price and range",
    rows: [
      { label: "Price", hint: "In US dollars", get: (c) => c.detail.priceUsd, fmt: formatUsdPrice },
      { label: "From all-time high", hint: "How far below its highest price on record", get: (c) => fromPct(c.detail.athChangePct), fmt: frac, lead: "high", tone: true },
      { label: "Position in 1-year range", hint: "0% is the year's low, 100% its high", get: (c) => c.metrics.range1y?.position ?? null, fmt: whole },
      { label: "Against 50-day average", hint: "Price compared with its last 50 daily prices", get: (c) => c.metrics.priceVs50, fmt: frac, lead: "high", tone: true },
      { label: "Against 200-day average", hint: "The same over about seven months", get: (c) => c.metrics.priceVs200, fmt: frac, lead: "high", tone: true },
    ],
  },
  {
    title: "Performance",
    rows: [
      { label: "24 hours", hint: "", get: (c) => fromPct(c.detail.changes.d1), fmt: frac, lead: "high", tone: true },
      { label: "7 days", hint: "", get: (c) => fromPct(c.detail.changes.d7), fmt: frac, lead: "high", tone: true },
      { label: "30 days", hint: "", get: (c) => fromPct(c.detail.changes.d30), fmt: frac, lead: "high", tone: true },
      { label: "90 days", hint: "From the price history", get: (c) => c.change90, fmt: frac, lead: "high", tone: true },
      { label: "1 year", hint: "", get: (c) => fromPct(c.detail.changes.y1), fmt: frac, lead: "high", tone: true },
    ],
  },
  {
    title: "Risk",
    rows: [
      { label: "Usual daily move", hint: "Typical size of a day's change over 30 days", get: (c) => (c.metrics.risk ? c.metrics.risk.dailyMovePct / 100 : null), fmt: (n) => `±${(n * 100).toFixed(1)}%`, lead: "low" },
      { label: "Worst fall, 90 days", hint: "Biggest drop from a peak to a later low", get: (c) => c.metrics.risk?.maxDrawdown ?? null, fmt: frac, lead: "high", tone: true },
      { label: "From 90-day peak", hint: "How far below its recent high it is now", get: (c) => c.metrics.risk?.fromPeak ?? null, fmt: (n) => (n === 0 ? "at peak" : frac(n)), lead: "high", tone: true },
      { label: "Moves with Bitcoin", hint: "-1 to 1 over 90 days of daily changes", get: (c) => c.metrics.btcCorrelation, fmt: (n) => n.toFixed(2) },
    ],
  },
];

function Cell({ row, c, isLeader }: { row: Row; c: CompareCoin; isLeader: boolean }) {
  const v = row.get(c);
  if (v == null || !Number.isFinite(v)) return <span className="text-zinc-400">—</span>;
  return (
    <span className={`inline-flex items-center gap-1.5 ${row.tone ? tone(v) : ""}`}>
      {isLeader && <span className="inline-block w-1.5 h-1.5 rounded-full bg-accent" title="Leads this row" aria-label="Leads this row" />}
      {row.fmt(v)}
    </span>
  );
}

function Shell({ children }: { children: ReactNode }) {
  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Compare coins</h1>
        <p className="text-sm text-zinc-500 mt-1 max-w-3xl">
          Pick {MIN_COMPARE} to {MAX_COMPARE} coins to see how they moved from the same starting day, their key figures side by side, and how closely they move together. These
          are facts to read, not a rating or advice.
        </p>
      </div>
      {assistantAvailable() && <DescribeIt page="compare" label="Describe what to compare" placeholder="My three biggest coins, or: Bitcoin against the main rivals of Ethereum" />}
      {children}
    </div>
  );
}

export default async function CryptoComparePage({ searchParams }: { searchParams: Promise<{ coins?: string }> }) {
  const ids = parseCompareIds((await searchParams).coins, isCoinId);

  if (ids.length < MIN_COMPARE) {
    // One coin chosen: look up its name so the chip reads well; with none there is nothing to look up.
    let labels: { id: string; symbol: string; name: string }[] = [];
    let error: string | null = null;
    if (ids.length === 1) {
      try {
        labels = (await fetchCoinsByIds(ids)).map((d) => ({ id: d.id, symbol: d.symbol, name: d.name }));
      } catch (err) {
        error = err instanceof CoinGeckoError ? err.message : "Could not look that coin up.";
      }
    }
    let mine: string[] = [];
    try {
      const o = await getCryptoOverview();
      mine = [...new Set([...o.holdings.map((h) => h.asset.id), ...o.watches.map((w) => w.asset.id)])].slice(0, MAX_COMPARE);
    } catch {
      mine = [];
    }
    return (
      <Shell>
        <CompareControls coins={labels.length ? labels : ids.map((id) => ({ id, symbol: id, name: id }))} />
        {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
        <Card className="p-5">
          <h2 className="text-sm font-semibold">{ids.length === 1 ? "Add at least one more coin" : "Start with a comparison"}</h2>
          <p className="text-xs text-zinc-500 mt-1 mb-3">
            Search above, or tick coins on the <Link href="/crypto/market" className="underline underline-offset-2">Market</Link> page and press Compare.
          </p>
          <div className="flex flex-wrap gap-2">
            {mine.length >= MIN_COMPARE && (
              <Link href={`/crypto/compare?coins=${mine.join(",")}`} className="rounded-full border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800">
                Compare my coins
              </Link>
            )}
            {SUGGESTED.map(([label, list]) => (
              <Link key={list} href={`/crypto/compare?coins=${list}`} className="rounded-full border border-zinc-200 dark:border-zinc-700 px-3 py-1.5 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800">
                {label}
              </Link>
            ))}
          </div>
        </Card>
      </Shell>
    );
  }

  const r = await loadCompare(ids);
  if (!r.ok) {
    return (
      <Shell>
        <CompareControls coins={ids.map((id) => ({ id, symbol: id, name: id }))} />
        <Card className="p-6 text-sm text-rose-600 dark:text-rose-400">{r.error} Reload in a minute, or change the coins.</Card>
      </Shell>
    );
  }

  const { coins, matrix } = r;
  const ai = assistantAvailable();
  const settings = new URLSearchParams({ coins: ids.join(",") }).toString();
  if (ai) rememberShown("compare", settings, compareFacts(r));
  const chartLines = coins.flatMap((c) => (c.series ? [{ id: c.detail.id, symbol: c.detail.symbol, name: c.detail.name, points: c.series }] : []));

  return (
    <Shell>
      <CompareControls coins={coins.map((c) => ({ id: c.detail.id, symbol: c.detail.symbol, name: c.detail.name }))} />

      {(r.unknown.length > 0 || r.notes.length > 0) && (
        <Card className="p-4 text-sm text-amber-800 dark:text-amber-300 border-amber-300/60 dark:border-amber-700/50 bg-amber-50/50 dark:bg-amber-950/20">
          <ul className="list-disc pl-5 space-y-1">
            {r.unknown.length > 0 && <li>CoinGecko has no coin called {r.unknown.join(", ")}.</li>}
            {r.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="p-5">
        <h2 className="text-sm font-semibold mb-3">Performance from a common start</h2>
        {chartLines.length >= 2 ? (
          <CompareChart lines={chartLines} />
        ) : (
          <p className="text-sm text-zinc-500">The price history could not be loaded for enough of these coins to draw the chart.</p>
        )}
      </Card>

      {ai && (
        <AskClaude
          key={settings}
          page="compare"
          query={settings}
          suggestions={["Sum up the main differences", "Which has been steadier?", "What does moving together mean here?", "How do these relate to what I hold?"]}
        />
      )}

      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-zinc-100 dark:border-zinc-800">
              <th className="sticky left-0 z-[1] bg-white dark:bg-zinc-900 px-4 py-3 text-left font-medium text-xs text-zinc-500 min-w-48">Figure</th>
              {coins.map((c, k) => (
                <th key={c.detail.id} className="px-4 py-3 text-right font-medium min-w-32">
                  <Link href={`/crypto/coin/${c.detail.id}`} className="inline-flex items-center gap-2 hover:underline underline-offset-2">
                    <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: COMPARE_COLORS[k % COMPARE_COLORS.length] }} aria-hidden />
                    {c.detail.name}
                  </Link>
                  <div className="text-xs font-normal text-zinc-500">
                    {c.detail.symbol}
                    {c.mine && <span className="ml-1.5 text-emerald-600 dark:text-emerald-400">yours</span>}
                  </div>
                </th>
              ))}
            </tr>
          </thead>
          {GROUPS.map((g) => (
            <tbody key={g.title}>
              <tr>
                <th colSpan={coins.length + 1} className="sticky left-0 bg-zinc-50 dark:bg-zinc-950/60 px-4 py-2 text-left text-xs font-medium text-zinc-500">
                  {g.title}
                </th>
              </tr>
              {g.rows.map((row) => {
                const lead = row.lead ? leaders(coins.map((c) => row.get(c)), row.lead) : new Set<number>();
                return (
                  <tr key={row.label} className="border-t border-zinc-100 dark:border-zinc-800">
                    <td className="sticky left-0 z-[1] bg-white dark:bg-zinc-900 px-4 py-2.5" title={row.hint || undefined}>
                      {row.label}
                    </td>
                    {coins.map((c, k) => (
                      <td key={c.detail.id} className="px-4 py-2.5 text-right tabular-nums">
                        <Cell row={row} c={c} isLeader={lead.has(k)} />
                      </td>
                    ))}
                  </tr>
                );
              })}
            </tbody>
          ))}
        </table>
        <p className="px-4 py-3 text-xs text-zinc-500 border-t border-zinc-100 dark:border-zinc-800">
          <span className="inline-block w-1.5 h-1.5 rounded-full bg-accent mr-1.5 align-middle" aria-hidden />
          marks the leading value in a row: the highest, or the lowest for rank and daily move. It is a position in the row, not a verdict. Hover a figure name for what it means.
        </p>
      </Card>

      {coins.length >= 2 && (
        <Card className="p-5">
          <h2 className="text-sm font-semibold">How closely they move together</h2>
          <p className="text-xs text-zinc-500 mt-0.5 mb-3 max-w-3xl">
            Correlation of daily price changes over the last 90 days, from -1 (opposite) to 1 (in step). Coins that move together tend to rise and fall at the same time.
          </p>
          <div className="overflow-x-auto">
            <table className="text-sm">
              <thead>
                <tr>
                  <th className="px-3 py-2" />
                  {coins.map((c) => (
                    <th key={c.detail.id} className="px-3 py-2 text-center font-medium">
                      {c.detail.symbol}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {coins.map((a, i) => (
                  <tr key={a.detail.id}>
                    <th className="px-3 py-2 text-left font-medium">{a.detail.symbol}</th>
                    {coins.map((b, j) => {
                      const v = matrix[i][j];
                      const bg = v == null || i === j ? "transparent" : `color-mix(in srgb, ${v >= 0 ? "#6c7bff" : "#f0566a"} ${Math.round(Math.abs(v) * 55)}%, transparent)`;
                      return (
                        <td key={b.detail.id} className="px-3 py-2 text-center tabular-nums rounded" style={{ background: bg }} title={i === j ? "" : `${a.detail.symbol} and ${b.detail.symbol}: ${correlationWords(v)}`}>
                          {i === j ? <span className="text-zinc-400">—</span> : v == null ? <span className="text-zinc-400">n/a</span> : v.toFixed(2)}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {coins.length >= 2 && (() => {
            const pairs: { a: string; b: string; v: number }[] = [];
            coins.forEach((a, i) => coins.forEach((b, j) => j > i && matrix[i][j] != null && pairs.push({ a: a.detail.symbol, b: b.detail.symbol, v: matrix[i][j] as number })));
            if (pairs.length === 0) return null;
            const high = pairs.reduce((x, y) => (y.v > x.v ? y : x));
            const low = pairs.reduce((x, y) => (y.v < x.v ? y : x));
            if (pairs.length > 1 && high.v - low.v < 0.1) {
              return (
                <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-300">
                  All pairs score between {low.v.toFixed(2)} and {high.v.toFixed(2)}, so they are alike in how they move ({correlationWords(low.v)}).
                </p>
              );
            }
            return (
              <p className="mt-3 text-sm text-zinc-600 dark:text-zinc-300">
                {high.a} and {high.b} move most alike ({high.v.toFixed(2)}, {correlationWords(high.v)}).
                {pairs.length > 1 && ` ${low.a} and ${low.b} move least alike (${low.v.toFixed(2)}, ${correlationWords(low.v)}).`}
              </p>
            );
          })()}
        </Card>
      )}
    </Shell>
  );
}
