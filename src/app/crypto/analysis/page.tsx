export const dynamic = "force-dynamic";

import { Card, EmptyState, ButtonLink } from "@/components/ui";
import { formatUsdPrice } from "@/lib/calc/crypto";
import { CONCENTRATED_SHARE, type TimingPoint, type VsBitcoin } from "@/lib/calc/crypto_analysis";
import { loadAnalysis, type CoinAnalysis } from "@/lib/server/crypto_analysis";
import { CryptoHeader } from "../CryptoHeader";
import { ValueChart } from "../ValueChart";
import { pct, signed, tone, usd } from "../format";

const COLORS = ["#6366f1", "#10b981", "#f59e0b", "#ec4899", "#06b6d4", "#8b5cf6", "#ef4444", "#84cc16"];
const OTHER = "#a1a1aa";
const share = (f: number) => `${(f * 100).toFixed(f < 0.1 ? 1 : 0)}%`;

function Section({ title, hint, children }: { title: string; hint?: string; children: React.ReactNode }) {
  return (
    <section>
      <h2 className="text-sm font-semibold">{title}</h2>
      {hint && <p className="text-xs text-zinc-500 mt-0.5 mb-3 max-w-3xl">{hint}</p>}
      {!hint && <div className="mb-3" />}
      {children}
    </section>
  );
}

function Stat({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`text-xl font-semibold tabular-nums mt-1 ${cls}`}>{value}</div>
      {sub && <div className="text-xs text-zinc-500 mt-0.5">{sub}</div>}
    </Card>
  );
}

function Diff({ v }: { v: number | null }) {
  return <span className={`tabular-nums ${tone(v == null ? null : v * 100)}`}>{v == null ? "—" : pct(v)}</span>;
}

/** Where each trade sat in its 90-day range: left is the low, right the high. */
function TimingStrip({ points }: { points: TimingPoint[] }) {
  return (
    <svg viewBox="0 0 200 18" className="w-full max-w-56" role="img" aria-label="Where your trades sat in their 90-day price range">
      <line x1={4} x2={196} y1={9} y2={9} stroke="#71717a" strokeOpacity={0.4} />
      {points.map((p, i) => (
        <circle key={i} cx={4 + p.position * 192} cy={9} r={3.5} fill={p.type === "buy" ? "#6366f1" : "#f59e0b"} fillOpacity={0.85}>
          <title>{`${p.type === "buy" ? "Bought" : "Sold"} ${p.day} at ${formatUsdPrice(p.priceUsd)} (${Math.round(p.position * 100)}% of the range)`}</title>
        </circle>
      ))}
    </svg>
  );
}

function CoinRiskRow({ c }: { c: CoinAnalysis }) {
  const vs = (days: number): VsBitcoin | undefined => c.vsBtc?.find((v) => v.days === days);
  return (
    <tr className="border-t border-zinc-100 dark:border-zinc-800">
      <td className="px-4 py-3">
        <div className="font-medium">{c.name}</div>
        <div className="text-xs text-zinc-500">
          {c.symbol}
          {!c.held && " · sold out"}
        </div>
      </td>
      {c.risk ? (
        <>
          <td className="px-4 py-3 text-right tabular-nums">±{c.risk.dailyMovePct.toFixed(1)}%</td>
          <td className="px-4 py-3 text-right tabular-nums text-rose-600 dark:text-rose-400">{pct(c.risk.maxDrawdown)}</td>
          <td className="px-4 py-3 text-right tabular-nums">{c.risk.fromPeak === 0 ? "at peak" : pct(c.risk.fromPeak)}</td>
        </>
      ) : (
        <td className="px-4 py-3 text-right text-zinc-400" colSpan={3}>
          {c.hasHistory ? "not enough history" : "no price history"}
        </td>
      )}
      {[7, 30, 90].map((d) => {
        const v = vs(d);
        return (
          <td key={d} className="px-4 py-3 text-right">
            {c.id === "bitcoin" ? (
              <span className="text-zinc-400">—</span>
            ) : v ? (
              <>
                <Diff v={v.coin} />
                <div className="text-xs text-zinc-500">
                  {v.diff == null ? "" : `${v.diff >= 0 ? "ahead of" : "behind"} BTC by ${(Math.abs(v.diff) * 100).toFixed(1)} pts`}
                </div>
              </>
            ) : (
              <span className="text-zinc-400">—</span>
            )}
          </td>
        );
      })}
    </tr>
  );
}

export default async function CryptoAnalysisPage() {
  const a = await loadAnalysis();
  const { allocation: alloc, performance: perf } = a;

  if (a.empty) {
    return (
      <div className="flex flex-col gap-6">
        <CryptoHeader title="Crypto analysis" oldestPriceAt={null} subtitle="In US dollars." />
        <EmptyState
          title="Nothing to analyse yet"
          description="Log a buy or two and this page shows how your coins are spread, how they have done, and how they move."
          action={<ButtonLink href="/crypto/transactions">Log a buy</ButtonLink>}
        />
      </div>
    );
  }

  const top = alloc.rows.slice(0, COLORS.length);
  const rest = alloc.rows.slice(COLORS.length);
  const restShare = rest.reduce((s, r) => s + r.share, 0);

  return (
    <div className="flex flex-col gap-8">
      <CryptoHeader title="Crypto analysis" oldestPriceAt={null} subtitle="In US dollars." />

      <p className="text-xs text-zinc-500 -mt-4 max-w-3xl">
        A description of what you hold and have done, from your logged trades and CoinGecko prices. It is not advice about
        what to buy or sell.
      </p>

      {a.notes.length > 0 && (
        <Card className="p-4 border-amber-300/60 dark:border-amber-700/50 bg-amber-50/50 dark:bg-amber-950/20">
          <ul className="text-sm text-amber-800 dark:text-amber-300 list-disc pl-5 space-y-1">
            {a.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Card>
      )}

      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        <Stat
          label="Total return"
          value={perf.returnPct == null ? "—" : pct(perf.returnPct)}
          sub="profit ÷ money put in"
          cls={tone(perf.returnPct == null ? null : perf.returnPct * 100)}
        />
        <Stat label="Profit" value={signed(perf.pnlCents)} sub={`${signed(perf.realizedCents)} realized · ${signed(perf.unrealizedCents)} open`} cls={tone(perf.pnlCents)} />
        <Stat label="Money put in" value={usd(perf.moneyInCents)} sub={`${usd(perf.moneyOutCents)} taken out`} />
        <Stat label="Value now" value={usd(perf.valueCents)} />
      </div>

      <Section title="Value over time" hint="What your coins were worth each day against what the coins you held at the time had cost. Rebuilt from your trades and daily prices (up to a year).">
        <Card className="p-5">
          {a.value.points.length > 1 ? (
            <ValueChart points={a.value.points} />
          ) : (
            <p className="text-sm text-zinc-500">Not enough price history to draw this yet.</p>
          )}
        </Card>
      </Section>

      <Section title="Allocation" hint="How your holdings' value is spread across coins.">
        {alloc.rows.length === 0 ? (
          <p className="text-sm text-zinc-500">No priced holdings.</p>
        ) : (
          <Card className="p-5 flex flex-col gap-4">
            <div className="flex h-4 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800" role="img" aria-label="Allocation by coin">
              {top.map((r, i) => (
                <div key={r.id} title={`${r.name} ${share(r.share)}`} style={{ width: `${r.share * 100}%`, background: COLORS[i] }} />
              ))}
              {restShare > 0 && <div title={`Other ${share(restShare)}`} style={{ width: `${restShare * 100}%`, background: OTHER }} />}
            </div>
            <ul className="grid gap-x-6 gap-y-1.5 sm:grid-cols-2 text-sm">
              {top.map((r, i) => (
                <li key={r.id} className="flex items-center gap-2">
                  <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: COLORS[i] }} />
                  <span className="font-medium">{r.name}</span>
                  <span className="text-zinc-500">{r.symbol}</span>
                  <span className="ml-auto tabular-nums">{share(r.share)}</span>
                  <span className="tabular-nums text-zinc-500 w-24 text-right">{usd(r.valueCents)}</span>
                </li>
              ))}
              {rest.length > 0 && (
                <li className="flex items-center gap-2">
                  <span className="inline-block w-2.5 h-2.5 rounded-sm" style={{ background: OTHER }} />
                  <span>{rest.length} other coin(s)</span>
                  <span className="ml-auto tabular-nums">{share(restShare)}</span>
                </li>
              )}
            </ul>
            <div className="flex flex-wrap gap-x-6 gap-y-1 text-sm border-t border-zinc-100 dark:border-zinc-800 pt-3">
              <span>
                Stablecoins: <span className="font-medium tabular-nums">{share(alloc.stableShare)}</span>
              </span>
              <span className={alloc.concentrated ? "text-amber-600 dark:text-amber-400" : "text-zinc-500"}>
                {alloc.concentrated && alloc.top
                  ? `Concentrated: ${alloc.top.name} is ${share(alloc.top.share)} of your holdings (over ${share(CONCENTRATED_SHARE)}).`
                  : alloc.top
                    ? `Largest holding: ${alloc.top.name}, ${share(alloc.top.share)}.`
                    : ""}
              </span>
            </div>
          </Card>
        )}
      </Section>

      <Section
        title="Performance by coin"
        hint="Profit includes what you already made on sales. Break-even is the price at which what you still hold, plus what you took out, equals what you put in (0 means your sales already covered it)."
      >
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-zinc-500 text-right">
                <th className="px-4 py-2 text-left font-medium">Coin</th>
                <th className="px-4 py-2 font-medium">Profit</th>
                <th className="px-4 py-2 font-medium">Return</th>
                <th className="px-4 py-2 font-medium">Break-even</th>
              </tr>
            </thead>
            <tbody>
              {perf.rows.map((r) => (
                <tr key={r.id} className="border-t border-zinc-100 dark:border-zinc-800">
                  <td className="px-4 py-3">
                    <span className="font-medium">{r.name}</span> <span className="text-zinc-500">{r.symbol}</span>
                    {perf.best?.id === r.id && <span className="ml-2 text-xs text-emerald-600 dark:text-emerald-400">best</span>}
                    {perf.worst?.id === r.id && <span className="ml-2 text-xs text-rose-600 dark:text-rose-400">worst</span>}
                  </td>
                  <td className={`px-4 py-3 text-right tabular-nums ${tone(r.pnlCents)}`}>{r.priced ? signed(r.pnlCents) : "—"}</td>
                  <td className={`px-4 py-3 text-right tabular-nums ${tone(r.returnPct == null ? null : r.returnPct * 100)}`}>
                    {r.returnPct == null ? "—" : pct(r.returnPct)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {r.breakEvenUsd == null ? "—" : r.breakEvenUsd === 0 ? "covered" : formatUsdPrice(r.breakEvenUsd)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      </Section>

      <Section
        title="Risk and versus Bitcoin"
        hint="Daily move: the usual size of a day's change over 30 days. Worst fall: the biggest drop from a peak in 90 days. From peak: how far below its 90-day high it is now. The last three columns are each coin's change over 7, 30 and 90 days, and how that compares with Bitcoin's."
      >
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-zinc-500 text-right">
                <th className="px-4 py-2 text-left font-medium">Coin</th>
                <th className="px-4 py-2 font-medium">Daily move</th>
                <th className="px-4 py-2 font-medium">Worst fall (90d)</th>
                <th className="px-4 py-2 font-medium">From peak</th>
                <th className="px-4 py-2 font-medium">7d</th>
                <th className="px-4 py-2 font-medium">30d</th>
                <th className="px-4 py-2 font-medium">90d</th>
              </tr>
            </thead>
            <tbody>
              {a.coins.map((c) => (
                <CoinRiskRow key={c.id} c={c} />
              ))}
            </tbody>
          </table>
        </Card>
      </Section>

      <Section
        title="Buy and sell timing"
        hint="Where each price you paid or got sat in the 90 days before the trade: 0% is that period's low, 100% its high. Buying nearer the low and selling nearer the high is the better side of each. Trades with under 30 days of earlier history are skipped."
      >
        {a.timing.buys + a.timing.sells === 0 ? (
          <p className="text-sm text-zinc-500">No trades with enough earlier price history to judge yet.</p>
        ) : (
          <Card className="p-5 flex flex-col gap-4">
            <div className="grid grid-cols-2 gap-3 max-w-md">
              <div>
                <div className="text-xs text-zinc-500">Your buys, on average</div>
                <div className="text-xl font-semibold tabular-nums">{a.timing.buy == null ? "—" : `${Math.round(a.timing.buy * 100)}%`}</div>
                <div className="text-xs text-zinc-500">of the range · {a.timing.buys} trade(s)</div>
              </div>
              <div>
                <div className="text-xs text-zinc-500">Your sells, on average</div>
                <div className="text-xl font-semibold tabular-nums">{a.timing.sell == null ? "—" : `${Math.round(a.timing.sell * 100)}%`}</div>
                <div className="text-xs text-zinc-500">of the range · {a.timing.sells} trade(s)</div>
              </div>
            </div>
            <ul className="divide-y divide-zinc-100 dark:divide-zinc-800">
              {a.coins
                .filter((c) => c.timing.length > 0)
                .map((c) => (
                  <li key={c.id} className="py-2 flex items-center gap-4 text-sm flex-wrap">
                    <span className="w-28 font-medium">{c.symbol}</span>
                    <TimingStrip points={c.timing} />
                    <span className="text-xs text-zinc-500 ml-auto">{c.timing.length} trade(s)</span>
                  </li>
                ))}
            </ul>
            <div className="flex gap-4 text-xs text-zinc-500">
              <span className="flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: "#6366f1" }} /> Buy</span>
              <span className="flex items-center gap-1.5"><span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: "#f59e0b" }} /> Sell</span>
              <span>Left = period low, right = period high</span>
            </div>
          </Card>
        )}
      </Section>
    </div>
  );
}
