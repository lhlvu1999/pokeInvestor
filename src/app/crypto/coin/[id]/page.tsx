export const dynamic = "force-dynamic";

import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { Card, ButtonLink } from "@/components/ui";
import { isCoinId } from "@/lib/calc/coingecko";
import { formatQuantity, formatUsdPrice } from "@/lib/calc/crypto";
import type { ChartLevel } from "@/lib/calc/crypto_chart";
import { horizonLabel, reviewText } from "@/lib/calc/crypto_plan";
import { assistantAvailable } from "@/lib/server/assistant";
import { coinFacts } from "@/lib/server/assistant_facts";
import { rememberShown } from "@/lib/server/assistant_shown";
import { planFor } from "@/lib/server/crypto_plan";
import { loadResearch } from "@/lib/server/crypto_research";
import { AskClaude } from "../../AskClaude";
import { PriceChart } from "../../PriceChart";
import { compactCount, compactUsd, pct, signed, tone } from "../../format";

const share = (f: number) => `${(f * 100).toFixed(f < 0.1 ? 1 : 0)}%`;
const fraction = (f: number | null) => (f == null ? "—" : pct(f));

function Fact({ label, value, hint, cls = "" }: { label: string; value: ReactNode; hint?: string; cls?: string }) {
  return (
    <div className="py-3 border-t first:border-t-0 border-zinc-100 dark:border-zinc-800">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-sm text-zinc-600 dark:text-zinc-300">{label}</span>
        <span className={`text-sm font-medium tabular-nums text-right ${cls}`}>{value}</span>
      </div>
      {hint && <p className="text-xs text-zinc-500 mt-0.5 leading-snug">{hint}</p>}
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <Card className="p-5">
      <h2 className="text-sm font-semibold mb-1">{title}</h2>
      <div>{children}</div>
    </Card>
  );
}

function RangeBar({ low, high, position }: { low: number; high: number; position: number }) {
  return (
    <div className="mt-2">
      <div className="relative h-2 rounded-full bg-zinc-100 dark:bg-zinc-800" role="img" aria-label={`${Math.round(position * 100)}% of the way from the one-year low to the high`}>
        <span className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-3 h-3 rounded-full bg-zinc-900 dark:bg-zinc-100 ring-2 ring-white dark:ring-zinc-900" style={{ left: `${position * 100}%` }} />
      </div>
      <div className="flex justify-between text-xs text-zinc-500 tabular-nums mt-1.5">
        <span>Low {formatUsdPrice(low)}</span>
        <span>High {formatUsdPrice(high)}</span>
      </div>
    </div>
  );
}

function correlationWords(c: number): string {
  const a = Math.abs(c);
  const how = a >= 0.7 ? "closely" : a >= 0.4 ? "partly" : "loosely";
  return c < -0.2 ? `tends to move the opposite way to Bitcoin (${how})` : a < 0.2 ? "moves mostly on its own" : `moves ${how} with Bitcoin`;
}

export default async function CoinResearchPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  if (!isCoinId(id)) notFound();
  const r = await loadResearch(id);

  if (!r.ok) {
    return (
      <div className="flex flex-col gap-4">
        <Link href="/crypto/coin" className="text-sm text-zinc-500 underline underline-offset-2">← Research</Link>
        <Card className="p-6 text-sm text-rose-600 dark:text-rose-400">{r.error} {r.retryable ? "Reload in a minute, or pick another coin." : "Pick another coin."}</Card>
      </div>
    );
  }

  const { detail: d, metrics: m, mine } = r;
  const ai = assistantAvailable();
  const settings = new URLSearchParams({ id: d.id }).toString();
  if (ai) rememberShown("coin", settings, coinFacts(r));
  // Your note is optional: if its table is not there yet (database not synced), show the page without it.
  const note = await planFor(d.id).catch(() => null);
  const q = `coin=${encodeURIComponent(d.id)}&symbol=${encodeURIComponent(d.symbol)}&name=${encodeURIComponent(d.name)}`;
  const levels: ChartLevel[] = [];
  if (mine?.valued.avgCostUsd != null) levels.push({ price: mine.valued.avgCostUsd, label: "Avg cost", kind: "cost" });
  for (const w of r.watches) levels.push({ price: w.targetUsd, label: w.direction === "below" ? "Buy at" : "Sell at", kind: w.direction === "above" ? "above" : "below" });
  const { supply } = m;

  return (
    <div className="flex flex-col gap-6">
      <Link href="/crypto/coin" className="text-sm text-zinc-500 underline underline-offset-2 w-fit">← Research</Link>

      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h1 className="text-2xl font-semibold tracking-tight">{d.name}</h1>
            <span className="text-zinc-500">{d.symbol}</span>
            {d.rank != null && <span className="text-xs rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5">Rank #{d.rank}</span>}
          </div>
          <div className="mt-1 flex items-baseline gap-3 flex-wrap">
            <span className="text-2xl font-semibold tabular-nums">{d.priceUsd != null ? formatUsdPrice(d.priceUsd) : "—"}</span>
            {d.changes.d1 != null && <span className={`tabular-nums ${tone(d.changes.d1)}`}>{pct(d.changes.d1 / 100)} 24h</span>}
          </div>
          {d.categories.length > 0 && (
            <div className="mt-2 flex gap-1.5 flex-wrap">
              {d.categories.map((c) => (
                <span key={c} className="text-xs rounded-full border border-zinc-200 dark:border-zinc-700 px-2 py-0.5 text-zinc-600 dark:text-zinc-300">{c}</span>
              ))}
            </div>
          )}
        </div>
        <div className="flex gap-2 flex-wrap">
          <ButtonLink href={`/crypto/compare?coins=${encodeURIComponent(d.id)}`} variant="secondary">Compare</ButtonLink>
          <ButtonLink href={`/crypto/watch?${q}`} variant="secondary">Watch price</ButtonLink>
          <ButtonLink href={`/crypto/transactions?${q}`}>Log a buy</ButtonLink>
        </div>
      </div>

      <p className="text-xs text-zinc-500 -mt-3 max-w-3xl">
        Figures from CoinGecko, in US dollars. They describe the coin; they are not a rating or advice about what to buy or sell.
      </p>

      {r.historyNote && <p className="text-xs text-amber-700 dark:text-amber-400 -mt-3">{r.historyNote}</p>}

      {r.noHistory && (
        <Card className="p-4 text-sm text-amber-800 dark:text-amber-300 border-amber-300/60 dark:border-amber-700/50 bg-amber-50/50 dark:bg-amber-950/20">
          The price history could not be loaded (CoinGecko may be rate-limiting), so trend, risk and Bitcoin comparisons are missing. Reload in a minute.
        </Card>
      )}

      <Card className="p-5">
        <PriceChart coinId={d.id} symbol={d.symbol} levels={levels} initialDays={90} />
      </Card>

      {ai && (
        <AskClaude
          key={d.id}
          page="coin"
          query={settings}
          suggestions={["Explain these numbers simply", "What stands out here?", "How bumpy has it been?", ...(mine && mine.position.quantity > 0 ? ["How does my position look?"] : [])]}
        />
      )}

      {mine && (
        <Panel title="Your position">
          <div className="grid gap-x-8 sm:grid-cols-2">
            <Fact label="You hold" value={`${formatQuantity(mine.position.quantity)} ${d.symbol}`} hint="From the buys and sells you logged." />
            <Fact
              label="Average cost"
              value={mine.valued.avgCostUsd != null ? formatUsdPrice(mine.valued.avgCostUsd) : "—"}
              hint="What each coin you still hold cost you on average."
            />
            <Fact
              label="Unrealized profit"
              value={mine.valued.unrealizedCents == null ? "—" : signed(mine.valued.unrealizedCents)}
              cls={tone(mine.valued.unrealizedCents)}
              hint="What you would make or lose selling at the current price, before fees."
            />
            <Fact label="Realized profit" value={signed(mine.position.realizedCents)} cls={tone(mine.position.realizedCents)} hint="Already made on what you sold." />
          </div>
        </Panel>
      )}

      <Panel title="Your note">
        {note ? (
          <div className="mt-2 text-sm">
            <div className="flex items-center gap-2 flex-wrap text-xs text-zinc-500">
              <span className="rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5 text-zinc-900 dark:text-zinc-100">{horizonLabel(note.horizon)}</span>
              <span>{reviewText(note.review)}</span>
            </div>
            {note.thesis && <p className="mt-2 whitespace-pre-wrap">{note.thesis}</p>}
            {note.exitIf && (
              <p className="mt-2 whitespace-pre-wrap text-zinc-600 dark:text-zinc-300">
                <span className="text-xs text-zinc-500">Would change my mind: </span>
                {note.exitIf}
              </p>
            )}
            <Link href="/crypto/plan" className="inline-block mt-3 text-xs underline underline-offset-2 text-zinc-600 dark:text-zinc-300">
              Edit on the Plan page
            </Link>
          </div>
        ) : (
          <p className="text-sm text-zinc-500 mt-2">
            You have not written a note on {d.name}.{" "}
            <Link href={`/crypto/plan?${q}#new-note`} className="underline underline-offset-2">
              Write one
            </Link>{" "}
            before you decide, not after.
          </p>
        )}
      </Panel>

      <div className="grid gap-4 lg:grid-cols-2">
        <Panel title="Size and supply">
          <Fact label="Market cap" value={d.marketCapUsd != null ? compactUsd(d.marketCapUsd) : "—"} hint="Price times the coins in circulation: how big the market values it." />
          <Fact
            label="Fully diluted value"
            value={d.fdvUsd != null ? compactUsd(d.fdvUsd) : "—"}
            hint="Price times every coin that will ever exist (the maximum supply, or the total if there is no maximum)."
          />
          <Fact
            label="Market cap ÷ fully diluted"
            value={supply.capToFdv != null ? share(supply.capToFdv) : "—"}
            hint="100% means every coin is already out. Lower means more coins can still enter circulation, which dilutes holders."
          />
          <Fact
            label="Circulating supply"
            value={d.circulating != null ? `${compactCount(d.circulating)} ${d.symbol}` : "—"}
            hint={
              supply.circulatingShare != null
                ? `${share(supply.circulatingShare)} of the ${supply.basis === "max" ? "maximum" : "total"} supply is out${d.max != null ? ` (maximum ${compactCount(d.max)})` : d.total != null ? ` (total ${compactCount(d.total)}, no fixed maximum)` : ""}.`
                : "Supply figures are not available for this coin."
            }
          />
          <Fact
            label="24h volume"
            value={d.volume24hUsd != null ? compactUsd(d.volume24hUsd) : "—"}
            hint={
              supply.volumeToCap != null
                ? `${share(supply.volumeToCap)} of market cap traded in a day. Higher usually means it is easier to buy or sell without moving the price.`
                : "Dollar value traded over the last day."
            }
          />
        </Panel>

        <Panel title="Distance from highs and lows">
          <Fact
            label="All-time high"
            value={d.athUsd != null ? formatUsdPrice(d.athUsd) : "—"}
            hint={d.athChangePct != null ? `Now ${share(Math.abs(d.athChangePct) / 100)} ${d.athChangePct <= 0 ? "below" : "above"} it${d.athDate ? `, set ${d.athDate}` : ""}.` : "Highest price on record."}
            cls=""
          />
          <Fact
            label="All-time low"
            value={d.atlUsd != null ? formatUsdPrice(d.atlUsd) : "—"}
            hint={d.atlChangePct != null ? `Now ${d.atlChangePct >= 1000 ? `${Math.round(d.atlChangePct).toLocaleString("en-US")}%` : share(Math.abs(d.atlChangePct) / 100)} above it${d.atlDate ? `, set ${d.atlDate}` : ""}.` : "Lowest price on record."}
          />
          <div className="py-3 border-t border-zinc-100 dark:border-zinc-800">
            <div className="flex items-baseline justify-between gap-3">
              <span className="text-sm text-zinc-600 dark:text-zinc-300">Position in 1-year range</span>
              <span className="text-sm font-medium tabular-nums">{m.range1y ? `${Math.round(m.range1y.position * 100)}%` : "—"}</span>
            </div>
            <p className="text-xs text-zinc-500 mt-0.5 leading-snug">0% is the lowest daily price of the past year, 100% the highest.</p>
            {m.range1y && <RangeBar low={m.range1y.low} high={m.range1y.high} position={m.range1y.position} />}
          </div>
        </Panel>

        <Panel title="Trend and performance">
          <Fact
            label="Against 50-day average"
            value={m.ma50 != null ? `${formatUsdPrice(m.ma50)} · ${fraction(m.priceVs50)}` : "—"}
            cls={tone(m.priceVs50 == null ? null : m.priceVs50 * 100)}
            hint="The average of the last 50 daily prices. Above it means recent prices are higher than the past couple of months."
          />
          <Fact
            label="Against 200-day average"
            value={m.ma200 != null ? `${formatUsdPrice(m.ma200)} · ${fraction(m.priceVs200)}` : "—"}
            cls={tone(m.priceVs200 == null ? null : m.priceVs200 * 100)}
            hint="The same over about seven months, a slower view of the trend."
          />
          <Fact label="Trend" value={m.trend ?? "—"} hint="Where the price sits against both averages." />
          {(
            [
              ["7 days", d.changes.d7],
              ["30 days", d.changes.d30],
              ["200 days", d.changes.d200],
              ["1 year", d.changes.y1],
            ] as const
          ).map(([label, v]) => (
            <Fact key={label} label={`Change, ${label}`} value={v == null ? "—" : pct(v / 100)} cls={tone(v)} hint={label === "200 days" ? "Change since about 200 days ago." : label === "1 year" ? "From the same day last year." : undefined} />
          ))}
        </Panel>

        <Panel title="Risk and versus Bitcoin">
          <Fact
            label="Usual daily move"
            value={m.risk ? `±${m.risk.dailyMovePct.toFixed(1)}%` : "—"}
            hint="The typical size of a day's change over the last 30 days. Bigger means a bumpier ride."
          />
          <Fact
            label="Worst fall, 90 days"
            value={m.risk ? pct(m.risk.maxDrawdown) : "—"}
            cls="text-rose-600 dark:text-rose-400"
            hint="The biggest drop from a peak to a later low within the last 90 days."
          />
          <Fact
            label="From 90-day peak"
            value={m.risk ? (m.risk.fromPeak === 0 ? "at peak" : pct(m.risk.fromPeak)) : "—"}
            hint="How far below its recent high the price is now."
          />
          {m.btcCorrelation != null && (
            <Fact
              label="Moves with Bitcoin"
              value={m.btcCorrelation.toFixed(2)}
              hint={`From -1 to 1 over 90 days of daily changes: it ${correlationWords(m.btcCorrelation)}.`}
            />
          )}
          {m.vsBtc?.map((v) => (
            <Fact
              key={v.days}
              label={`${v.days} days vs Bitcoin`}
              value={v.diff == null ? "—" : `${v.diff >= 0 ? "ahead" : "behind"} by ${(Math.abs(v.diff) * 100).toFixed(1)} pts`}
              cls={tone(v.diff == null ? null : v.diff * 100)}
              hint={v.coin == null || v.btc == null ? "Not enough history." : `${d.symbol} ${pct(v.coin)} against Bitcoin ${pct(v.btc)}.`}
            />
          ))}
        </Panel>
      </div>

      {d.description && (
        <Panel title={`About ${d.name}`}>
          <p className="text-sm text-zinc-600 dark:text-zinc-300 leading-relaxed mt-2 max-w-3xl">{d.description}</p>
          {d.homepage && (
            <a href={d.homepage} target="_blank" rel="noopener noreferrer" className="inline-block mt-3 text-sm underline underline-offset-2 text-zinc-600 dark:text-zinc-300">
              {new URL(d.homepage).hostname} ↗
            </a>
          )}
        </Panel>
      )}
    </div>
  );
}
