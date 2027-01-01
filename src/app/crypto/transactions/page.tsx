export const dynamic = "force-dynamic";

import { Card, EmptyState } from "@/components/ui";
import { formatQuantity, formatUsdPrice } from "@/lib/calc/crypto";
import { pricePerCoin } from "@/lib/calc/crypto_trade";
import { getCryptoOverview } from "@/lib/server/crypto";
import { DeleteCryptoRowButton } from "../CryptoActions";
import { CryptoHeader } from "../CryptoHeader";
import { coinFromParams } from "../monitor";
import { AddCryptoTransactionForm, EditCryptoTradeButton } from "../TradeForm";
import { usd } from "../format";

export default async function CryptoTransactionsPage({
  searchParams,
}: {
  searchParams: Promise<{ coin?: string; symbol?: string; name?: string }>;
}) {
  const o = await getCryptoOverview();
  const initial = coinFromParams(await searchParams);
  const txs = [...o.holdings, ...o.closed]
    .flatMap((h) => h.transactions.map((t) => ({ t, asset: h.asset })))
    .sort((a, b) => b.t.occurredOn.localeCompare(a.t.occurredOn) || b.t.createdAt.getTime() - a.t.createdAt.getTime());

  return (
    <div className="flex flex-col gap-6">
      <CryptoHeader title="Crypto buys and sells" oldestPriceAt={o.oldestPriceAt} />
      <AddCryptoTransactionForm key={initial?.id ?? "none"} initialCoin={initial} />

      {txs.length === 0 ? (
        <EmptyState title="No transactions yet" description="Buys and sells you log appear here, newest first." />
      ) : (
        <Card className="overflow-x-auto">
          <table className="w-full text-sm">
            <tbody>
              {txs.map(({ t, asset }) => (
                <tr key={t.id} className="border-t first:border-t-0 border-zinc-100 dark:border-zinc-800">
                  <td className="hidden sm:table-cell px-4 py-2 text-zinc-500 tabular-nums whitespace-nowrap">{t.occurredOn}</td>
                  <td className="pl-4 pr-2 sm:px-4 py-2">
                    <span className={t.type === "buy" ? "" : "text-emerald-600 dark:text-emerald-400"}>
                      {t.type === "buy" ? "Bought" : "Sold"}
                    </span>{" "}
                    {formatQuantity(t.quantity)} {asset.symbol}
                    <div className="text-xs text-zinc-500 tabular-nums">at {formatUsdPrice(pricePerCoin(t))} each</div>
                    <div className="sm:hidden text-xs text-zinc-500 tabular-nums">{t.occurredOn}</div>
                  </td>
                  <td className="px-2 sm:px-4 py-2 text-right tabular-nums">{usd(t.totalCents)}</td>
                  <td className="pl-2 pr-4 sm:px-4 py-2 text-right whitespace-nowrap">
                    <span className="mr-3 sm:mr-4">
                      <EditCryptoTradeButton
                        trade={{
                          id: t.id,
                          type: t.type,
                          quantity: t.quantity,
                          totalCents: t.totalCents,
                          priceUsd: t.priceUsd,
                          occurredOn: t.occurredOn,
                          coin: { id: asset.id, symbol: asset.symbol, name: asset.name, rank: null },
                        }}
                      />
                    </span>
                    <DeleteCryptoRowButton kind="transaction" id={t.id} label={`this ${asset.symbol} ${t.type}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
