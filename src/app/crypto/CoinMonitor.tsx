"use client";

/** The monitor card: pick one of your coins and watch its price chart. */

import { useMemo, useState } from "react";
import { Card } from "@/components/ui";
import type { ChartLevel } from "@/lib/calc/crypto_chart";
import { PriceChart } from "./PriceChart";

export type MonitorCoin = {
  id: string;
  symbol: string;
  name: string;
  /** Your average cost per coin, if you hold it. */
  avgCostUsd: number | null;
  targets: { usd: number; direction: "below" | "above" }[];
};

export function CoinMonitor({ coins, title = "Price monitor" }: { coins: MonitorCoin[]; title?: string }) {
  const [id, setId] = useState(coins[0]?.id ?? "");
  const coin = coins.find((c) => c.id === id) ?? coins[0];
  const levels = useMemo<ChartLevel[]>(() => {
    if (!coin) return [];
    const out: ChartLevel[] = [];
    if (coin.avgCostUsd != null) out.push({ price: coin.avgCostUsd, label: "Avg cost", kind: "cost" });
    for (const t of coin.targets) {
      out.push({ price: t.usd, label: t.direction === "below" ? "Buy at" : "Sell at", kind: t.direction });
    }
    return out;
  }, [coin]);

  if (!coin) return null;
  return (
    <Card className="p-5">
      <div className="flex items-center justify-between gap-3 mb-4 flex-wrap">
        <h2 className="text-sm font-semibold">{title}</h2>
        <div className="flex gap-1 flex-wrap" role="group" aria-label="Coin">
          {coins.map((c) => (
            <button
              key={c.id}
              type="button"
              aria-pressed={c.id === coin.id}
              onClick={() => setId(c.id)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                c.id === coin.id
                  ? "bg-zinc-900 text-white dark:bg-accent dark:text-zinc-950"
                  : "text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              }`}
            >
              {c.symbol}
            </button>
          ))}
        </div>
      </div>
      <PriceChart key={coin.id} coinId={coin.id} symbol={coin.symbol} levels={levels} />
    </Card>
  );
}
