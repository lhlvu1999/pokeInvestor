import Link from "next/link";
import { Suspense } from "react";
import { Card } from "@/components/ui";
import { PortfolioChartFallback, PortfolioChartSection } from "@/app/crypto/PortfolioChartSection";
import { ago, pct, signed, tone, usd } from "@/app/crypto/format";
import { getCryptoOverview, type CryptoOverview } from "@/lib/server/crypto";

function Stat({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <div>
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`text-lg font-semibold tabular-nums mt-0.5 ${cls}`}>{value}</div>
      {sub && <div className="text-xs text-zinc-500">{sub}</div>}
    </div>
  );
}

/**
 * Your crypto on the main screen: value, cost and profit straight from the database, with the
 * value-versus-cost chart streamed in below (it needs price history from CoinGecko, so it never
 * holds up the rest of the dashboard). Shows nothing if you hold no crypto, or if the crypto
 * tables are not set up yet, so the dashboard looks exactly as before for anyone not using it.
 */
export async function CryptoCard() {
  let o: CryptoOverview;
  try {
    o = await getCryptoOverview();
  } catch {
    return null;
  }
  if (o.holdings.length === 0) return null;
  const { totals } = o;

  return (
    <Card className="p-5">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <h2 className="text-sm font-semibold">Crypto</h2>
        <div className="flex items-baseline gap-3 text-xs text-zinc-500">
          <span>US dollars · prices updated {ago(o.oldestPriceAt)}</span>
          <Link href="/crypto" className="underline underline-offset-2 hover:text-zinc-900 dark:hover:text-zinc-100">
            Open crypto →
          </Link>
        </div>
      </div>

      <div className="mt-3 grid grid-cols-2 sm:grid-cols-4 gap-4">
        <Stat
          label="Value"
          value={usd(totals.valueCents)}
          sub={totals.unpriced > 0 ? `${totals.unpriced} coin(s) without a price` : `${o.holdings.length} coin${o.holdings.length === 1 ? "" : "s"}`}
        />
        <Stat label="Cost" value={usd(totals.costCents)} />
        <Stat
          label="Unrealized"
          value={signed(totals.unrealizedCents)}
          sub={totals.costCents > 0 ? pct(totals.unrealizedCents / totals.costCents) : undefined}
          cls={tone(totals.unrealizedCents)}
        />
        <Stat label="Realized" value={signed(totals.realizedCents)} cls={tone(totals.realizedCents)} />
      </div>

      <div className="mt-4 -mx-1">
        <Suspense fallback={<PortfolioChartFallback bare />}>
          <PortfolioChartSection framed={false} />
        </Suspense>
      </div>
    </Card>
  );
}
