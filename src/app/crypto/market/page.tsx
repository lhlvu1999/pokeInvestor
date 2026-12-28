export const dynamic = "force-dynamic";

import { Card } from "@/components/ui";
import type { MarketCoin } from "@/lib/calc/coingecko";
import type { GlobalMarket } from "@/lib/calc/coingecko";
import { CoinGeckoError, fetchGlobal, fetchMarkets } from "@/lib/coingecko";
import { getCryptoOverview } from "@/lib/server/crypto";
import { AutoRefresh } from "../AutoRefresh";
import { MarketOverview } from "../MarketOverview";
import { MarketTable } from "../MarketTable";

export default async function CryptoMarketPage() {
  let coins: MarketCoin[] = [];
  let error: string | null = null;
  try {
    coins = await fetchMarkets(100);
  } catch (err) {
    error = err instanceof CoinGeckoError ? err.message : "Could not load the coin list.";
  }
  // Totals are a nice-to-have: if they fail the list and movers still show.
  let global: GlobalMarket | null = null;
  try {
    global = await fetchGlobal();
  } catch {
    global = null;
  }
  const o = await getCryptoOverview();
  const mine = [...new Set([...o.holdings.map((h) => h.asset.id), ...o.watches.map((w) => w.asset.id)])];

  return (
    <div className="flex flex-col gap-6">
      <div className="flex items-start justify-between gap-4 flex-wrap">
       <div>
        <h1 className="text-2xl font-semibold tracking-tight">Crypto market</h1>
        <p className="text-sm text-zinc-500 mt-1">
          The 100 biggest coins by market value, in US dollars, from CoinGecko (read at most once a minute). Click a coin for its
          chart.
        </p>
       </div>
       <AutoRefresh savePrices={false} />
      </div>
      {error ? (
        <Card className="p-6 text-sm text-rose-600 dark:text-rose-400">{error} Reload in a minute.</Card>
      ) : (
        <>
          <MarketOverview global={global} coins={coins} />
          <MarketTable coins={coins} mine={mine} />
        </>
      )}
    </div>
  );
}
