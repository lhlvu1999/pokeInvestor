import type { CryptoOverview } from "@/lib/server/crypto";
import { isDirection } from "@/lib/calc/crypto";
import { isCoinId, type CoinHit } from "@/lib/calc/coingecko";
import type { MonitorCoin } from "./CoinMonitor";

/** The coins you hold, then the ones you only watch, each with its cost and targets for the chart. */
export function monitorCoins(o: CryptoOverview): MonitorCoin[] {
  const byId = new Map<string, MonitorCoin>();
  for (const h of o.holdings) {
    byId.set(h.asset.id, {
      id: h.asset.id,
      symbol: h.asset.symbol,
      name: h.asset.name,
      avgCostUsd: h.valued.avgCostUsd,
      targets: [],
    });
  }
  for (const { watch, asset } of o.watches) {
    const c =
      byId.get(asset.id) ??
      { id: asset.id, symbol: asset.symbol, name: asset.name, avgCostUsd: null, targets: [] };
    c.targets.push({ usd: watch.targetUsd, direction: isDirection(watch.direction) ? watch.direction : "below" });
    byId.set(asset.id, c);
  }
  return [...byId.values()];
}

/** A coin passed in the address (?coin=bitcoin&symbol=BTC&name=Bitcoin), if it looks valid. */
export function coinFromParams(p: { coin?: string; symbol?: string; name?: string }): CoinHit | null {
  const { coin, symbol, name } = p;
  if (!coin || !isCoinId(coin) || !symbol || !name) return null;
  return { id: coin, symbol: symbol.slice(0, 30).toUpperCase(), name: name.slice(0, 120), rank: null };
}
