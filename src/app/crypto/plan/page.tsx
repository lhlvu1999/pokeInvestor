export const dynamic = "force-dynamic";

import Link from "next/link";
import { Card, EmptyState } from "@/components/ui";
import { reviewText } from "@/lib/calc/crypto_plan";
import { loadPlanPage } from "@/lib/server/crypto_plan";
import { CryptoHeader } from "../CryptoHeader";
import { coinFromParams } from "../monitor";
import { AddPlanForm, AddTargetForm, PlanCard, TargetInput } from "../PlanClient";
import { signed, tone, usd } from "../format";

const pts = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1)} pts`;
const num = (n: number) => (Math.abs(n - Math.round(n)) < 0.05 ? String(Math.round(n)) : n.toFixed(1));

const STATUS = {
  on: { text: "On target", cls: "text-emerald-600 dark:text-emerald-400" },
  over: { text: "Over", cls: "text-amber-600 dark:text-amber-400" },
  under: { text: "Under", cls: "text-amber-600 dark:text-amber-400" },
} as const;

export default async function CryptoPlanPage({
  searchParams,
}: {
  searchParams: Promise<{ coin?: string; symbol?: string; name?: string }>;
}) {
  const p = await loadPlanPage();
  const initial = coinFromParams(await searchParams);
  const { report } = p;
  const hasTargets = report.rows.some((r) => r.targetPct != null);

  return (
    <div className="flex flex-col gap-8">
      <CryptoHeader title="Crypto plan" oldestPriceAt={null} subtitle="In US dollars, at the last saved prices." />
      <p className="text-xs text-zinc-500 -mt-4 max-w-3xl">
        Everything on this page is your own: the mix you want and the notes you write. The app only compares your mix with what
        you hold and keeps your notes and review dates. It does not suggest what the mix or the notes should be, and it is not advice.
      </p>

      <section>
        <h2 className="text-sm font-semibold">Target allocation</h2>
        <p className="text-xs text-zinc-500 mt-0.5 mb-3 max-w-3xl">
          Set the share of your portfolio you want in each coin. Shares are of the value of your priced holdings today. A coin is on
          target within 5 points. &quot;To reach target&quot; is the amount that would close the gap at today&apos;s prices, before fees.
        </p>

        {report.rows.length === 0 ? (
          <EmptyState title="No targets yet" description="Add a coin and a percentage below. Holdings you log appear here too, so you can see their share." />
        ) : (
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-zinc-500 text-right">
                  <th className="px-4 py-2 text-left font-medium">Coin</th>
                  <th className="px-4 py-2 font-medium">Now</th>
                  <th className="px-4 py-2 font-medium min-w-40">Now vs target</th>
                  <th className="px-4 py-2 font-medium">Target</th>
                  <th className="px-4 py-2 font-medium">Gap</th>
                  <th className="px-4 py-2 font-medium">To reach target</th>
                </tr>
              </thead>
              <tbody>
                {report.rows.map((r) => (
                  <tr key={r.id} className="border-t border-zinc-100 dark:border-zinc-800 align-top">
                    <td className="px-4 py-3">
                      <Link href={`/crypto/coin/${r.id}`} className="font-medium hover:underline underline-offset-2">
                        {r.name}
                      </Link>
                      <div className="text-xs text-zinc-500">{r.symbol}</div>
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {num(r.currentPct)}%<div className="text-xs text-zinc-500">{usd(r.valueCents)}</div>
                    </td>
                    <td className="px-4 py-3">
                      <div className="relative h-2 rounded-full bg-zinc-100 dark:bg-zinc-800 mt-2" role="img" aria-label={`${num(r.currentPct)}% now${r.targetPct != null ? `, target ${num(r.targetPct)}%` : ""}`}>
                        <div className="absolute inset-y-0 left-0 rounded-full bg-indigo-500/80" style={{ width: `${Math.min(100, r.currentPct)}%` }} />
                        {r.targetPct != null && <div className="absolute -top-1 -bottom-1 w-0.5 bg-zinc-900 dark:bg-zinc-100" style={{ left: `${Math.min(100, r.targetPct)}%` }} title={`Target ${num(r.targetPct)}%`} />}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <TargetInput coin={{ id: r.id, symbol: r.symbol, name: r.name }} initial={r.targetPct} />
                    </td>
                    <td className="px-4 py-3 text-right tabular-nums">
                      {r.driftPts == null ? <span className="text-zinc-400">—</span> : (
                        <>
                          {pts(r.driftPts)}
                          {r.status && <div className={`text-xs ${STATUS[r.status].cls}`}>{STATUS[r.status].text}</div>}
                        </>
                      )}
                    </td>
                    <td className={`px-4 py-3 text-right tabular-nums ${tone(r.deltaCents)}`}>
                      {r.deltaCents == null ? <span className="text-zinc-400">—</span> : r.status === "on" ? <span className="text-zinc-400">none needed</span> : (
                        <>
                          {r.deltaCents > 0 ? "Buy " : "Sell "}
                          {usd(Math.abs(r.deltaCents))}
                          <div className="text-xs text-zinc-500">{signed(r.deltaCents)}</div>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="px-4 py-3 border-t border-zinc-100 dark:border-zinc-800 text-xs text-zinc-500 flex flex-wrap gap-x-6 gap-y-1">
              <span>
                Targets add up to <span className="font-medium text-zinc-900 dark:text-zinc-100">{num(report.targetSum)}%</span>
                {report.unassignedPct > 0.05 && hasTargets && ` — ${num(report.unassignedPct)}% is not assigned to any coin`}
              </span>
              <span>Portfolio value {usd(report.totalCents)}</span>
              {p.unpriced > 0 && <span className="text-amber-600">{p.unpriced} held coin(s) have no price and are not counted</span>}
            </div>
          </Card>
        )}
        <div className="mt-4 max-w-2xl">
          <AddTargetForm />
        </div>
      </section>

      <section>
        <h2 className="text-sm font-semibold">Your notes</h2>
        <p className="text-xs text-zinc-500 mt-0.5 mb-3 max-w-3xl">
          Write down why you hold or watch a coin, over what horizon, and what would change your mind, while you are calm. Set a review
          date and it is flagged when it comes. Overdue notes sit first.
        </p>
        {p.plans.length === 0 ? (
          <EmptyState title="No notes yet" description="A short note now is easier to trust than a feeling later." />
        ) : (
          <div className="grid gap-4 lg:grid-cols-2">
            {p.plans.map((n) => (
              <PlanCard
                key={n.assetId}
                plan={{ assetId: n.assetId, symbol: n.symbol, name: n.name, horizon: n.horizon, thesis: n.thesis, exitIf: n.exitIf, reviewOn: n.reviewOn }}
                reviewKind={n.review?.kind ?? "none"}
                reviewLabel={reviewText(n.review)}
                held={n.held}
              />
            ))}
          </div>
        )}
        <div className="mt-4 max-w-2xl">
          <AddPlanForm initialCoin={initial} />
        </div>
      </section>
    </div>
  );
}
