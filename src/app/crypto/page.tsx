export const dynamic = "force-dynamic";

import { Card, EmptyState } from "@/components/ui";
import {
  formatQuantity,
  formatUsdPrice,
  gapToTarget,
  isDirection,
  targetReached,
} from "@/lib/calc/crypto";
import { formatAmount } from "@/lib/currency";
import { getCryptoOverview, type CryptoHolding } from "@/lib/server/crypto";
import { AddCryptoTransactionForm, AddCryptoWatchForm } from "./CryptoForms";
import { DeleteCryptoRowButton, RefreshCryptoButton } from "./CryptoActions";

const usd = (cents: number) => formatAmount(Math.round(cents), "USD");
const signed = (cents: number) => (cents > 0 ? "+" : "") + usd(cents);
const pct = (f: number) => `${f > 0 ? "+" : ""}${(f * 100).toFixed(1)}%`;
const tone = (n: number | null) =>
  n == null || n === 0
    ? ""
    : n > 0
      ? "text-emerald-600 dark:text-emerald-400"
      : "text-rose-600 dark:text-rose-400";

function ago(d: Date | null): string {
  if (!d) return "never";
  const mins = Math.floor((Date.now() - d.getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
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

function HoldingRow({ h }: { h: CryptoHolding }) {
  const { asset, position, valued } = h;
  return (
    <tr className="border-t border-zinc-100 dark:border-zinc-800">
      <td className="px-4 py-3">
        <div className="font-medium">{asset.name}</div>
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

export default async function CryptoPage() {
  const o = await getCryptoOverview();
  const { totals } = o;
  const empty = o.holdings.length === 0 && o.closed.length === 0 && o.watches.length === 0;
  const txs = [...o.holdings, ...o.closed]
    .flatMap((h) => h.transactions.map((t) => ({ t, asset: h.asset })))
    .sort((a, b) => b.t.occurredOn.localeCompare(a.t.occurredOn) || b.t.createdAt.getTime() - a.t.createdAt.getTime())
    .slice(0, 25);

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Crypto</h1>
          <p className="text-sm text-zinc-500 mt-1">
            Holdings and price watches, in US dollars. Prices from CoinGecko, updated {ago(o.oldestPriceAt)}.
          </p>
        </div>
        <RefreshCryptoButton />
      </div>

      {o.holdings.length > 0 && (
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
      )}

      {empty ? (
        <EmptyState
          title="No crypto yet"
          description="Log a buy to start tracking a holding, or add a price watch to be alerted when a coin reaches your price."
        />
      ) : (
        o.holdings.length > 0 && (
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs text-zinc-500 text-right">
                  <th className="px-4 py-2 text-left font-medium">Coin</th>
                  <th className="px-4 py-2 font-medium">Held</th>
                  <th className="px-4 py-2 font-medium">Avg cost</th>
                  <th className="px-4 py-2 font-medium">Price</th>
                  <th className="px-4 py-2 font-medium">Value</th>
                  <th className="px-4 py-2 font-medium">Unrealized</th>
                  <th className="px-4 py-2 font-medium">Realized</th>
                </tr>
              </thead>
              <tbody>
                {o.holdings.map((h) => (
                  <HoldingRow key={h.asset.id} h={h} />
                ))}
              </tbody>
            </table>
          </Card>
        )
      )}

      {o.watches.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold mb-2">Price watches</h2>
          <Card className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {o.watches.map(({ watch, asset }) => {
              const dir = isDirection(watch.direction) ? watch.direction : "below";
              const price = asset.priceUsd;
              const reached = price != null && targetReached(dir, watch.targetUsd, price);
              const gap = price != null ? gapToTarget(watch.targetUsd, price) : null;
              return (
                <div key={watch.id} className="px-4 py-3 flex items-center gap-4 flex-wrap text-sm">
                  <div className="min-w-32">
                    <div className="font-medium">{asset.name}</div>
                    <div className="text-xs text-zinc-500">{asset.symbol}</div>
                  </div>
                  <div className="tabular-nums">
                    {dir === "below" ? "at or below" : "at or above"} {formatUsdPrice(watch.targetUsd)}
                  </div>
                  <div className="tabular-nums text-zinc-500">
                    now {price != null ? formatUsdPrice(price) : "no price yet"}
                    {gap != null && !reached && ` (${pct(gap)} from target)`}
                  </div>
                  {reached && (
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">Target reached</span>
                  )}
                  {watch.alertedAt && <span className="text-xs text-zinc-400">alerted {ago(watch.alertedAt)}</span>}
                  <div className="ml-auto">
                    <DeleteCryptoRowButton kind="watch" id={watch.id} label={`the ${asset.symbol} watch`} />
                  </div>
                </div>
              );
            })}
          </Card>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <AddCryptoTransactionForm />
        <AddCryptoWatchForm />
      </div>

      {txs.length > 0 && (
        <section>
          <h2 className="text-sm font-semibold mb-2">Recent transactions</h2>
          <Card className="overflow-x-auto">
            <table className="w-full text-sm">
              <tbody>
                {txs.map(({ t, asset }) => (
                  <tr key={t.id} className="border-t first:border-t-0 border-zinc-100 dark:border-zinc-800">
                    <td className="px-4 py-2 text-zinc-500 tabular-nums">{t.occurredOn}</td>
                    <td className="px-4 py-2">
                      <span className={t.type === "buy" ? "" : "text-emerald-600 dark:text-emerald-400"}>
                        {t.type === "buy" ? "Bought" : "Sold"}
                      </span>{" "}
                      {formatQuantity(t.quantity)} {asset.symbol}
                    </td>
                    <td className="px-4 py-2 text-right tabular-nums">{usd(t.totalCents)}</td>
                    <td className="px-4 py-2 text-right">
                      <DeleteCryptoRowButton kind="transaction" id={t.id} label={`this ${asset.symbol} ${t.type}`} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </section>
      )}
    </div>
  );
}
