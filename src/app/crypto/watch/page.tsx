export const dynamic = "force-dynamic";

import { Card, EmptyState } from "@/components/ui";
import { formatUsdPrice, gapToTarget, isDirection, targetReached } from "@/lib/calc/crypto";
import { getCryptoOverview } from "@/lib/server/crypto";
import { DeleteCryptoRowButton, RefreshCryptoButton } from "../CryptoActions";
import { AddCryptoWatchForm } from "../CryptoForms";
import { CoinMonitor } from "../CoinMonitor";
import { CryptoHeader } from "../CryptoHeader";
import { coinFromParams, monitorCoins } from "../monitor";
import { ago, pct } from "../format";

export default async function CryptoWatchPage({
  searchParams,
}: {
  searchParams: Promise<{ coin?: string; symbol?: string; name?: string }>;
}) {
  const o = await getCryptoOverview();
  const initial = coinFromParams(await searchParams);
  const coins = monitorCoins({ ...o, holdings: [] });
  return (
    <div className="flex flex-col gap-6">
      <CryptoHeader title="Crypto price watches" oldestPriceAt={o.oldestPriceAt}>
        <RefreshCryptoButton />
      </CryptoHeader>

      {o.watches.length === 0 ? (
        <EmptyState
          title="No price watches yet"
          description="Pick a coin and a price. You'll be alerted (through your alert webhook) the first time it reaches it."
        />
      ) : (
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
                {reached && <span className="text-emerald-600 dark:text-emerald-400 font-medium">Target reached</span>}
                {watch.alertedAt && <span className="text-xs text-zinc-400">alerted {ago(watch.alertedAt)}</span>}
                <div className="ml-auto">
                  <DeleteCryptoRowButton kind="watch" id={watch.id} label={`the ${asset.symbol} watch`} />
                </div>
              </div>
            );
          })}
        </Card>
      )}

      {coins.length > 0 && <CoinMonitor coins={coins} title="Watched coins" />}

      <AddCryptoWatchForm key={initial?.id ?? "none"} initialCoin={initial} />
    </div>
  );
}
