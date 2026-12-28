export const dynamic = "force-dynamic";

import type { ReactNode } from "react";
import { Button, Card, Field, Select, TextInput } from "@/components/ui";
import { pairFor, SIM_COIN_NAMES, SIM_COINS } from "@/lib/calc/binance";
import { FREQUENCIES, HORIZONS, parseSimParams, sampleNote, SPREADS, TREND_MA_DAYS, type Outcomes, type SimParams, type SimQuery } from "@/lib/calc/crypto_sim";
import { STRATEGY_INFO, STRATEGY_KEYS, type Backtest } from "@/lib/calc/crypto_strategies";
import { assistantAvailable } from "@/lib/server/assistant";
import { simFacts } from "@/lib/server/assistant_facts";
import { rememberShown } from "@/lib/server/assistant_shown";
import { runSimulation, type SimCoinRun, type StrategyRun } from "@/lib/server/crypto_sim";
import { share, type Sensitivity } from "@/lib/calc/crypto_sim_analysis";
import { AskClaude } from "../AskClaude";
import { DescribeIt } from "../DescribeIt";
import { SimExplorer } from "../SimExplorer";
import { COMPARE_COLORS } from "../compareColors";
import { CryptoHeader } from "../CryptoHeader";
import { ScenarioSandbox } from "../ScenarioSandbox";
import { SimChart } from "../SimChart";
import { pct, signed, tone, usd } from "../format";

const money = (v: number) => usd(Math.round(v * 100));
const when = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
const month = (t: number) => new Date(t).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section>
      <h2 className="text-sm font-semibold">{title}</h2>
      {hint ? <p className="text-xs text-zinc-500 mt-0.5 mb-3 max-w-3xl">{hint}</p> : <div className="mb-3" />}
      {children}
    </section>
  );
}

function ResultRow({ name, label, b }: { name: string; label: string; b: Backtest | null }) {
  if (!b) {
    return (
      <tr className="border-t border-zinc-100 dark:border-zinc-800">
        <td className="px-4 py-3">
          <div className="font-medium">{label}</div>
          <div className="text-xs text-zinc-500">{name}</div>
        </td>
        <td colSpan={7} className="px-4 py-3 text-right text-zinc-400">
          not enough history for this period
        </td>
      </tr>
    );
  }
  return (
    <tr className="border-t border-zinc-100 dark:border-zinc-800">
      <td className="px-4 py-3 min-w-56">
        <div className="font-medium">{label}</div>
        <div className="text-xs text-zinc-500">{name}</div>
      </td>
      <td className="px-4 py-3 text-right tabular-nums">
        {money(b.finalValue)}
        {b.cashLeft > 0.005 && <div className="text-xs text-zinc-500">{money(b.cashLeft)} still cash</div>}
      </td>
      <td className={`px-4 py-3 text-right tabular-nums ${tone(b.profit)}`}>{signed(Math.round(b.profit * 100))}</td>
      <td className={`px-4 py-3 text-right tabular-nums ${tone(b.returnPct * 100)}`}>
        {pct(b.returnPct)}
        {b.annualized != null && <div className="text-xs text-zinc-500">{pct(b.annualized)} a year</div>}
      </td>
      <td className="px-4 py-3 text-right tabular-nums">
        <span className={tone(b.lowest.pct * 100)}>{pct(b.lowest.pct)}</span>
        <div className="text-xs text-zinc-500">{when(b.lowest.t)}</div>
      </td>
      <td className="px-4 py-3 text-right tabular-nums">
        <span className="text-rose-600 dark:text-rose-400">{pct(b.maxDrawdown.pct)}</span>
        <div className="text-xs text-zinc-500">
          {b.maxDrawdown.pct >= -0.0005
            ? "no fall"
            : b.maxDrawdown.recoveredT == null
              ? "not recovered yet"
              : `recovered in ${Math.round((b.maxDrawdown.recoveredT - b.maxDrawdown.troughT) / 86_400_000)} days`}
        </div>
      </td>
      <td className="px-4 py-3 text-right tabular-nums">
        {share(b.belowBudgetShare)}
        <div className="text-xs text-zinc-500">{b.longestBelowDays > 0 ? `longest run ${b.longestBelowDays} days` : "never below"}</div>
      </td>
      <td className="px-4 py-3 text-right tabular-nums">{share(b.averageInvested)}</td>
      <td className="px-4 py-3 text-right tabular-nums text-zinc-500">
        {b.buys} buy{b.buys === 1 ? "" : "s"}
        {b.sells > 0 && ` · ${b.sells} sell${b.sells === 1 ? "" : "s"}`}
        <div className="text-xs">{money(b.feesPaid)} fees</div>
      </td>
    </tr>
  );
}

function Histogram({ o }: { o: Outcomes }) {
  const max = Math.max(...o.histogram.map((b) => b.count));
  const lo = o.histogram[0].from;
  const hi = o.histogram[o.histogram.length - 1].to;
  const { low: cutLow, high: cutHigh } = o.histogramClipped;
  const zero = o.histogramZero == null ? null : o.histogramZero * 100;
  return (
    <div className="mt-3">
      <div className="relative flex items-end gap-0.5 h-16" role="img" aria-label={`Spread of results, from ${pct(lo)}${cutLow ? " or less" : ""} to ${pct(hi)}${cutHigh ? " or more" : ""}`}>
        {o.histogram.map((b, i) => (
          <div
            key={i}
            title={`${pct(b.from)} to ${pct(b.to)}: ${b.count} start days`}
            className={`flex-1 rounded-sm ${b.to <= 0 ? "bg-rose-500/70" : b.from >= 0 ? "bg-emerald-500/70" : "bg-zinc-400/70"}`}
            style={{ height: `${Math.max(4, (b.count / max) * 100)}%` }}
          />
        ))}
        {zero != null && <div className="absolute top-0 bottom-0 w-px bg-zinc-900/60 dark:bg-zinc-100/60" style={{ left: `${zero}%` }} aria-hidden />}
      </div>
      <div className="mt-1 flex justify-between text-[11px] text-zinc-500 tabular-nums">
        <span>{cutLow ? `${pct(lo)} or less` : pct(lo)}</span>
        {zero != null && <span>0%</span>}
        <span>{cutHigh ? `${pct(hi)} or more` : pct(hi)}</span>
      </div>
    </div>
  );
}

function OutcomeCard({ label, days, o, first, last }: { label: string; days: number; o: Outcomes | null; first: string; last: string }) {
  const note = o ? sampleNote(o.independent) : null;
  return (
    <Card className="p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-medium">{label}</h3>
        {days >= 1461 && <span className="text-xs text-zinc-500">about one Bitcoin halving cycle</span>}
      </div>
      {!o ? (
        <p className="text-sm text-zinc-500 mt-3">
          History ({first} to {last}) is shorter than this, so there is nothing to show.
        </p>
      ) : (
        <>
          <p className="text-xs text-zinc-500 mt-0.5">
            {o.windows.toLocaleString("en-US")} start days · {o.independent} separate period{o.independent === 1 ? "" : "s"}
          </p>
          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
            <div>
              <dt className="text-xs text-zinc-500">Typical result</dt>
              <dd className={`tabular-nums font-medium ${tone(o.median * 100)}`}>{pct(o.median)}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Middle 80% of results</dt>
              <dd className="tabular-nums">
                {pct(o.p10)} to {pct(o.p90)}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Best, from {month(o.best.startT)}</dt>
              <dd className={`tabular-nums ${tone(o.best.pct * 100)}`}>{pct(o.best.pct)}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Worst, from {month(o.worst.startT)}</dt>
              <dd className={`tabular-nums ${tone(o.worst.pct * 100)}`}>{pct(o.worst.pct)}</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Ended in a loss</dt>
              <dd className="tabular-nums">{share(o.lossShare)} of periods</dd>
            </div>
            <div>
              <dt className="text-xs text-zinc-500">Ended more than halved</dt>
              <dd className="tabular-nums">{share(o.halvedShare)} of periods</dd>
            </div>
          </dl>
          <p className="mt-3 text-xs text-zinc-500">
            Along the way the price typically dipped as far as {pct(o.typicalDip)} from where the period began, and in 1 in 10 periods it dipped past {pct(o.deepDip)}.
          </p>
          <Histogram o={o} />
          {note && <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">{note}</p>}
        </>
      )}
    </Card>
  );
}

function Robustness({ s }: { s: Sensitivity }) {
  const length = HORIZONS.find((h) => h.days === s.lengthDays)?.label ?? `${s.lengthDays} days`;
  return (
    <Card className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead>
          <tr className="text-xs text-zinc-500 text-right">
            <th className="px-4 py-2 text-left font-medium">Way of buying</th>
            <th className="px-4 py-2 font-medium">Finished in profit</th>
            <th className="px-4 py-2 font-medium">Middle 80% of results</th>
            <th className="px-4 py-2 font-medium">Best start</th>
            <th className="px-4 py-2 font-medium">Worst start</th>
            <th className="px-4 py-2 font-medium">Beat all at once</th>
            <th className="px-4 py-2 font-medium">Typical biggest fall</th>
          </tr>
        </thead>
        <tbody>
          {s.rows.map((r) => (
            <tr key={r.label} className="border-t border-zinc-100 dark:border-zinc-800">
              <td className="px-4 py-3 font-medium min-w-56">{r.label}</td>
              <td className="px-4 py-3 text-right tabular-nums">{share(r.profitableShare)}</td>
              <td className="px-4 py-3 text-right tabular-nums">
                {pct(r.p10)} to {pct(r.p90)}
                <div className="text-xs text-zinc-500">median {pct(r.median)}</div>
              </td>
              <td className={`px-4 py-3 text-right tabular-nums ${tone(r.best.pct * 100)}`}>
                {pct(r.best.pct)}
                <div className="text-xs text-zinc-500">{month(r.best.startT)}</div>
              </td>
              <td className={`px-4 py-3 text-right tabular-nums ${tone(r.worst.pct * 100)}`}>
                {pct(r.worst.pct)}
                <div className="text-xs text-zinc-500">{month(r.worst.startT)}</div>
              </td>
              <td className="px-4 py-3 text-right tabular-nums">{r.beatLumpShare == null ? <span className="text-zinc-400">—</span> : share(r.beatLumpShare)}</td>
              <td className="px-4 py-3 text-right tabular-nums text-rose-600 dark:text-rose-400">
                {pct(r.medianDrawdown)}
                <div className="text-xs text-zinc-500">worst {pct(r.worstDrawdown)}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="px-4 py-3 text-xs text-zinc-500 border-t border-zinc-100 dark:border-zinc-800">
        Each way of buying was replayed from {s.starts.toLocaleString("en-US")} different start days, each for {length}. Neighbouring start days overlap, and only about {s.independent} separate
        period{s.independent === 1 ? "" : "s"} of this length fit in the history, so read the spread, not any single number.
      </p>
    </Card>
  );
}

function settingsOf(p: SimParams): Record<string, string> {
  const c = p.choices;
  return {
    coin: p.coin,
    amount: String(p.budget),
    horizon: p.horizon,
    fee: String(p.feePct),
    freq: c.freq,
    spread: SPREADS.find((x) => x.months === c.spread)?.key ?? "all",
    upfront: String(c.upfront),
    dip: String(c.dipPct),
    tranches: String(c.tranches),
  };
}

const exportQuery = (p: SimParams) => new URLSearchParams(settingsOf(p)).toString();
/** Every setting on this page, as an address query. */
const settingsQuery = (p: SimParams) => new URLSearchParams({ ...settingsOf(p), f: "1", s: p.choices.keys.join(","), ...(p.compareBtc ? { btc: "1" } : {}) }).toString();

export default async function CryptoSimulatePage({ searchParams }: { searchParams: Promise<SimQuery> }) {
  const params = parseSimParams(await searchParams, (id) => pairFor(id) != null);
  const r = await runSimulation(params);
  const name = SIM_COIN_NAMES[params.coin] ?? params.coin;

  const ch = params.choices;
  const sel = "h-9 text-sm";
  const settings = settingsQuery(params);
  const ai = assistantAvailable();
  const form = (
    <>
      {ai && <DescribeIt page="simulate" label="Describe what to try" placeholder="$200 a month into Bitcoin for 4 years, against buying dips" />}
      {/* Keyed by the settings, so the boxes show the new ones when a sentence fills them in. */}
      <Card key={settings} className="p-4">
        <form method="get" action="/crypto/simulate" className="flex flex-col gap-4">
          <input type="hidden" name="f" value="1" />
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,8rem)_auto] items-end">
            <Field label="Coin" htmlFor="sim-coin">
              <Select id="sim-coin" name="coin" defaultValue={params.coin}>
                {SIM_COINS.map((id) => (
                  <option key={id} value={id}>
                    {SIM_COIN_NAMES[id]}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Total to invest (USD)" htmlFor="sim-amount">
              <TextInput id="sim-amount" name="amount" inputMode="decimal" defaultValue={String(params.budget)} />
            </Field>
            <Field label="Look back" htmlFor="sim-horizon">
              <Select id="sim-horizon" name="horizon" defaultValue={params.horizon}>
                {HORIZONS.map((h) => (
                  <option key={h.key} value={h.key}>
                    {h.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Fee per trade (%)" htmlFor="sim-fee">
              <TextInput id="sim-fee" name="fee" inputMode="decimal" defaultValue={String(params.feePct)} />
            </Field>
            <Button type="submit">Run</Button>
          </div>

          <fieldset>
            <legend className="text-sm font-medium mb-2">Ways to buy (tick any to compare)</legend>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {STRATEGY_KEYS.map((k) => (
                <label key={k} className="flex gap-2.5 rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 cursor-pointer has-[:checked]:border-accent has-[:checked]:bg-accent/5">
                  <input type="checkbox" name="s" value={k} defaultChecked={ch.keys.includes(k)} className="pi-checkbox mt-0.5 shrink-0" />
                  <span>
                    <span className="block text-sm font-medium">{STRATEGY_INFO[k].name}</span>
                    <span className="block text-xs text-zinc-500 leading-snug mt-0.5">
                      {STRATEGY_INFO[k].blurb}
                      {k === "trend" && ` The average is over ${TREND_MA_DAYS} days.`}
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>

          <div className="grid gap-3 sm:grid-cols-3 lg:grid-cols-6 items-end">
            <Field label="DCA and value averaging: how often" htmlFor="sim-freq">
              <Select id="sim-freq" name="freq" defaultValue={ch.freq} className={sel}>
                {FREQUENCIES.map((f) => (
                  <option key={f.key} value={f.key}>
                    {f.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Spread the buying" htmlFor="sim-spread">
              <Select id="sim-spread" name="spread" defaultValue={SPREADS.find((x) => x.months === ch.spread)?.key ?? "all"} className={sel}>
                {SPREADS.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.label}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="DCA: share bought on day one" htmlFor="sim-upfront">
              <Select id="sim-upfront" name="upfront" defaultValue={String(ch.upfront)} className={sel}>
                {[0, 25, 50].map((n) => (
                  <option key={n} value={n}>
                    {n}%
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Dip: how far below the high" htmlFor="sim-dip">
              <Select id="sim-dip" name="dip" defaultValue={String(ch.dipPct)} className={sel}>
                {[10, 20, 30, 40].map((n) => (
                  <option key={n} value={n}>
                    {n}% below
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Dip: parts to split into" htmlFor="sim-tranches">
              <Select id="sim-tranches" name="tranches" defaultValue={String(ch.tranches)} className={sel}>
                {[3, 5, 10].map((n) => (
                  <option key={n} value={n}>
                    {n} parts
                  </option>
                ))}
              </Select>
            </Field>
            <label className="flex items-center gap-2 text-sm h-9">
              <input type="checkbox" name="btc" value="1" defaultChecked={params.compareBtc} className="pi-checkbox shrink-0" />
              Also run on Bitcoin
            </label>
          </div>
        </form>
      </Card>
    </>
  );

  const head = (
    <>
      <CryptoHeader title="Crypto simulator" oldestPriceAt={null} subtitle="In US dollars. Daily closing prices from Binance, kept in your database." />
      <p className="text-xs text-zinc-500 -mt-4 max-w-3xl">
        A look back at what buying a coin would have done, using its real daily closing prices. It replays history and says nothing about what comes next: past results do not predict
        future ones, and it is not advice.
      </p>
    </>
  );

  if (!r.ok) {
    return (
      <div className="flex flex-col gap-6">
        {head}
        {form}
        <Card className="p-6 text-sm text-rose-600 dark:text-rose-400">
          {r.error}
          {r.kind === "blocked" && " The simulator reads its history from Binance, which refuses some countries; this server is probably in one of them."}
          {r.kind === "rate-limited" || r.kind === "unreachable" ? " Try again in a minute." : ""}
        </Card>
      </div>
    );
  }

  if (ai) rememberShown("simulate", settings, simFacts(r));
  const { coin, btc } = r;
  const first = coin.runs.find((x) => x.result)?.result;
  const startT = first?.startT;
  const lines = coin.runs
    .filter((x): x is StrategyRun & { result: Backtest } => x.result != null)
    .map((x, n) => ({ id: x.label, label: x.label, color: COMPARE_COLORS[n % COMPARE_COLORS.length], points: x.result.points.map((p) => ({ t: p.t, v: p.value })) }));
  const horizonLabel = HORIZONS.find((h) => h.key === params.horizon)?.label.toLowerCase();
  const runs: { run: SimCoinRun; name: string }[] = [{ run: coin, name }, ...(btc ? [{ run: btc, name: "Bitcoin (BTC)" }] : [])];

  return (
    <div className="flex flex-col gap-8">
      {head}
      {form}

      {r.notes.length > 0 && (
        <Card className="p-4 border-amber-300/60 dark:border-amber-700/50 bg-amber-50/50 dark:bg-amber-950/20">
          <ul className="text-sm text-amber-800 dark:text-amber-300 list-disc pl-5 space-y-1">
            {r.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        </Card>
      )}

      {r.findings.length > 0 && (
        <Card className="p-5">
          <h2 className="text-sm font-semibold">What the numbers say</h2>
          <p className="text-xs text-zinc-500 mt-0.5 mb-3">Drawn from the results below. Facts about the period, not a view on what to do.</p>
          <ul className="list-disc pl-5 space-y-1.5 text-sm max-w-4xl">
            {r.findings.map((f) => (
              <li key={f}>{f}</li>
            ))}
          </ul>
        </Card>
      )}

      {ai && (
        <AskClaude
          key={settings}
          page="simulate"
          query={settings}
          suggestions={["Explain these results simply", "Why did the ways of buying end up different?", "Was this result typical?", "What do these numbers not show?"]}
        />
      )}

      <Section
        title={`If you had put ${money(params.budget)} into ${name}${startT != null ? `, starting ${when(startT)}` : ""}`}
        hint={`Looking back ${horizonLabel}${r.clamped ? ` (this coin's history only starts on ${r.firstDay}, so it begins there)` : ""}. Every way of buying starts with the same total as cash on day one. Money not yet spent stays as cash and earns nothing, so the lines show what the whole amount was worth.`}
      >
        <Card className="p-5 mb-4">
          <SimChart lines={lines} />
        </Card>
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-zinc-500 text-right">
                <th className="px-4 py-2 text-left font-medium">Way of buying</th>
                <th className="px-4 py-2 font-medium">Worth at the end</th>
                <th className="px-4 py-2 font-medium">Profit</th>
                <th className="px-4 py-2 font-medium">Return</th>
                <th className="px-4 py-2 font-medium">Lowest the whole amount fell</th>
                <th className="px-4 py-2 font-medium">Biggest fall from a peak</th>
                <th className="px-4 py-2 font-medium">Time below the start</th>
                <th className="px-4 py-2 font-medium">Average share in the coin</th>
                <th className="px-4 py-2 font-medium">Trades and fees</th>
              </tr>
            </thead>
            <tbody>
              {runs.flatMap(({ run, name: n }) => run.runs.map((x) => <ResultRow key={`${run.coin}-${x.label}`} name={n} label={x.label} b={x.result} />))}
            </tbody>
          </table>
          <p className="px-4 py-3 text-xs text-zinc-500 border-t border-zinc-100 dark:border-zinc-800">
            All figures are for the whole amount, cash included. A fee of {params.feePct}% is taken from every buy and every sell. Taxes, spreads and slippage are not included, and
            plans that sell (the trend rule) would each trigger a taxable event in many countries.
          </p>
        </Card>
      </Section>

      <Section
        title="Explore any day"
        hint="Pick a day to see, for every way of buying, how much had been put in against what it was worth that day. The charts below follow the selected way of buying (click its column heading)."
      >
        {r.explorer.length > 0 ? <SimExplorer runs={r.explorer} colors={COMPARE_COLORS} exportQuery={exportQuery(params)} /> : <p className="text-sm text-zinc-500">Not enough history in this period to explore.</p>}
      </Section>

      <Section
        title="If you had started on a different day"
        hint="One start date can flatter or punish a plan. This replays each way of buying from many start days over the same length of time, so you can see whether the result above was typical."
      >
        {r.sensitivity ? (
          <Robustness s={r.sensitivity} />
        ) : (
          <p className="text-sm text-zinc-500">Choose a fixed look-back (for example 1 year) rather than &quot;since the first day&quot; to see how results change with the start date.</p>
        )}
      </Section>

      <Section
        title={`How each length of time has gone for ${name}`}
        hint={`Every possible start day in the history (${r.firstDay} to ${r.lastDay}, ${r.days.toLocaleString("en-US")} days), followed for the length shown. Start days next to each other overlap almost completely, so the count of separate periods is what tells you how much there is to learn from.`}
      >
        <div className="grid gap-4 md:grid-cols-2">
          {r.outcomes.map((o) => (
            <OutcomeCard key={o.label} label={`Over ${o.label}`} days={o.days} o={o.result} first={r.firstDay} last={r.lastDay} />
          ))}
        </div>
      </Section>

      <Section title="Try your own assumptions" hint="Type any change and see what it would do to an amount. These are numbers you choose, not forecasts.">
        <ScenarioSandbox defaultAmount={params.budget} portfolioUsd={r.portfolioUsd} />
      </Section>

      <Card className="p-4 text-xs text-zinc-500">
        <span className="font-medium text-zinc-700 dark:text-zinc-300">About this data.</span> Daily closing prices of {name}&apos;s Binance USDT pair, {r.data.firstDay} to {r.data.lastDay} (
        {r.data.days.toLocaleString("en-US")} days), kept in your database
        {r.data.refreshed ? `, last refreshed ${r.data.refreshed}` : ""}
        {r.data.source === "stale" ? " (Binance could not be reached, so older saved prices were used)" : ""}. Every number on this page is worked out from these prices and the settings above.
      </Card>

      <Section title="What this does not tell you">
        <Card className="p-5">
          <ul className="text-sm text-zinc-600 dark:text-zinc-300 list-disc pl-5 space-y-1.5 max-w-3xl">
            <li>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">The future.</span> Markets change, and a pattern in a few examples is not a rule. A four-year view of one coin is often a
              single cycle.
            </li>
            <li>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">Hindsight.</span> Rules like the 200-day average are well known because they fit past prices. Looking good on the history that made
              them famous is weak evidence. The dip and trend rules here decide on one day&apos;s close and trade at the next, so they do not peek ahead.
            </li>
            <li>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">Coins that disappeared.</span> Only coins that still trade are here, which makes history look kinder than it was.
            </li>
            <li>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">Real costs.</span> Selling fees, taxes, spreads and the price you actually get are not in the numbers.
            </li>
            <li>
              <span className="font-medium text-zinc-900 dark:text-zinc-100">The data.</span> Daily closing prices of Binance&apos;s USDT pairs (a coin pegged to the dollar, not exactly the dollar), saved in your
              database. Early history of a coin that was renamed or moved may differ from other sources.
            </li>
          </ul>
        </Card>
      </Section>
    </div>
  );
}
