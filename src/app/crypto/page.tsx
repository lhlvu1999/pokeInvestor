export const dynamic = "force-dynamic";

import Link from "next/link";
import { Card, ButtonLink, EmptyState } from "@/components/ui";
import { formatQuantity, formatUsdPrice } from "@/lib/calc/crypto";
import { getCryptoOverview, type CryptoHolding } from "@/lib/server/crypto";
import { RefreshCryptoButton } from "./CryptoActions";
import { AutoRefresh } from "./AutoRefresh";
import { Suspense } from "react";
import { CoinMonitor } from "./CoinMonitor";
import { CryptoHeader } from "./CryptoHeader";
import { PortfolioChartFallback, PortfolioChartSection } from "./PortfolioChartSection";
import { monitorCoins } from "./monitor";
import { sortRows, isDir, type Dir } from "@/lib/calc/crypto_sort";
import { SortLink } from "./SortLink";
import { pct, signed, tone, usd } from "./format";

function Stat({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`text-xl font-semibold tabular-nums mt-1 ${cls}`}>{value}</div>
      {sub && <div className="text-xs text-zinc-500 mt-0.5">{sub}</div>}
    </Card>
  );
}

function HoldingRow({ h }: { h: CryptoHolding }) {
  const { asset, position, valued } = h;
  return (
    <tr className="border-t border-zinc-100 dark:border-zinc-800">
      <td className="px-4 py-3">
        <Link href={`/crypto/coin/${asset.id}`} className="font-medium hover:underline underline-offset-2">
          {asset.name}
        </Link>
        <div className="text-xs text-zinc-500">{asset.symbol}</div>
      </td>
      <td className="px-4 py-3 text-right tabular-nums">{formatQuantity(position.quantity)}</td>
      <td className="px-4 py-3 text-right tabular-nums">
        {valued.avgCostUsd != null ? formatUsdPrice(valued.avgCostUsd) : "—"}
      </td>
      <td className="px-4 py-3 text-right tabular-nums">
        {asset.priceUsd != null ? (
          <>
            {formatUsdPrice(asset.priceUsd)}
            {asset.change24hPct != null && (
              <div className={`text-xs ${tone(asset.change24hPct)}`}>
                {asset.change24hPct > 0 ? "+" : ""}
                {asset.change24hPct.toFixed(1)}% 24h
              </div>
            )}
          </>
        ) : (
          <span className="text-zinc-400">no price yet</span>
        )}
      </td>
      <td className="px-4 py-3 text-right tabular-nums">
        {valued.valueCents != null ? usd(valued.valueCents) : "—"}
      </td>
      <td className={`px-4 py-3 text-right tabular-nums ${tone(valued.unrealizedCents)}`}>
        {valued.unrealizedCents != null ? (
          <>
            {signed(valued.unrealizedCents)}
            {valued.returnPct != null && <div className="text-xs">{pct(valued.returnPct)}</div>}
          </>
        ) : (
          "—"
        )}
      </td>
      <td className={`px-4 py-3 text-right tabular-nums ${tone(position.realizedCents)}`}>
        {position.realizedCents !== 0 ? signed(position.realizedCents) : "—"}
        {position.oversold && (
          <div className="text-xs text-amber-600" title="A sale was for more coins than you held; the excess was ignored.">
            check sales
          </div>
        )}
      </td>
    </tr>
  );
}

const SORTS: Record<string, (h: CryptoHolding) => number | string | null> = {
  name: (h) => h.asset.name,
  held: (h) => h.position.quantity,
  avg: (h) => h.valued.avgCostUsd,
  price: (h) => h.asset.priceUsd,
  value: (h) => h.valued.valueCents,
  unrealized: (h) => h.valued.unrealizedCents,
  realized: (h) => (h.position.realizedCents === 0 ? null : h.position.realizedCents),
};

export default async function CryptoPortfolioPage({
  searchParams,
}: {
  searchParams: Promise<{ sort?: string; dir?: string }>;
}) {
  const o = await getCryptoOverview();
  const { totals } = o;
  const q = await searchParams;
  const sort = q.sort && q.sort in SORTS ? q.sort : "value";
  const dir: Dir = isDir(q.dir) ? q.dir : sort === "name" ? "asc" : "desc";
  const holdings = sortRows(o.holdings, SORTS[sort], dir);

  return (
    <div className="flex flex-col gap-6">
      <CryptoHeader title="Crypto portfolio" oldestPriceAt={o.oldestPriceAt}>
        <div className="flex gap-2 flex-wrap items-center">
          <AutoRefresh savePrices />
          <RefreshCryptoButton />
          <ButtonLink href="/crypto/transactions">Log a buy or sell</ButtonLink>
        </div>
      </CryptoHeader>

      {o.holdings.length === 0 && o.closed.length === 0 ? (
        <EmptyState
          title="No crypto yet"
          description="Log a buy to start tracking a holding. Add a price watch on the Price watches page to be alerted when a coin reaches your price."
          action={<ButtonLink href="/crypto/transactions">Log your first buy</ButtonLink>}
        />
      ) : (
        <>
          <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Value"
              value={usd(totals.valueCents)}
              sub={totals.unpriced > 0 ? `${totals.unpriced} coin(s) without a price not counted` : undefined}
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

          {o.holdings.length + o.closed.length > 0 && (
            <Suspense fallback={<PortfolioChartFallback />}>
              <PortfolioChartSection />
            </Suspense>
          )}

          {monitorCoins(o).length > 0 && <CoinMonitor coins={monitorCoins(o)} />}

          {o.holdings.length > 0 && (
            <Card className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-xs text-zinc-500 text-right">
                    <SortLink label="Coin" sortKey="name" current={sort} dir={dir} defaultDir="asc" align="left" />
                    <SortLink label="Held" sortKey="held" current={sort} dir={dir} />
                    <SortLink label="Avg cost" sortKey="avg" current={sort} dir={dir} />
                    <SortLink label="Price" sortKey="price" current={sort} dir={dir} />
                    <SortLink label="Value" sortKey="value" current={sort} dir={dir} />
                    <SortLink label="Unrealized" sortKey="unrealized" current={sort} dir={dir} />
                    <SortLink label="Realized" sortKey="realized" current={sort} dir={dir} />
                  </tr>
                </thead>
                <tbody>
                  {holdings.map((h) => (
                    <HoldingRow key={h.asset.id} h={h} />
                  ))}
                </tbody>
              </table>
            </Card>
          )}

          {o.closed.length > 0 && (
            <section>
              <h2 className="text-sm font-semibold mb-2">Sold out</h2>
              <Card className="divide-y divide-zinc-100 dark:divide-zinc-800">
                {o.closed.map((h) => (
                  <div key={h.asset.id} className="px-4 py-3 flex items-center justify-between text-sm">
                    <span>
                      <span className="font-medium">{h.asset.name}</span>{" "}
                      <span className="text-zinc-500">{h.asset.symbol}</span>
                    </span>
                    <span className={`tabular-nums ${tone(h.position.realizedCents)}`}>
                      {signed(h.position.realizedCents)} realized
                    </span>
                  </div>
                ))}
              </Card>
            </section>
          )}
        </>
      )}
    </div>
  );
}
