import Link from "next/link";
import { Card } from "@/components/ui";
import type { GlobalMarket, MarketCoin } from "@/lib/calc/coingecko";
import { breadth, fearGreedBand, movers, stableShareOfList } from "@/lib/calc/crypto_research";
import { formatUsdPrice } from "@/lib/calc/crypto";
import { compactUsd, pct, tone } from "./format";

function Stat({ label, value, sub, cls = "" }: { label: string; value: string; sub?: string; cls?: string }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-zinc-500">{label}</div>
      <div className={`text-xl font-semibold tabular-nums mt-1 ${cls}`}>{value}</div>
      {sub && <div className="text-xs text-zinc-500 mt-0.5">{sub}</div>}
    </Card>
  );
}

function Movers({ title, coins }: { title: string; coins: MarketCoin[] }) {
  return (
    <Card className="p-4">
      <div className="text-xs text-zinc-500 mb-2">{title}</div>
      {coins.length === 0 ? (
        <div className="text-sm text-zinc-400">None today</div>
      ) : (
        <ul className="flex flex-col gap-1.5 text-sm">
          {coins.map((c) => (
            <li key={c.id} className="flex items-center gap-2">
              <Link href={`/crypto/coin/${c.id}`} className="font-medium hover:underline underline-offset-2">
                {c.name}
              </Link>
              <span className="text-zinc-500">{c.symbol}</span>
              <span className="ml-auto tabular-nums text-zinc-500">{formatUsdPrice(c.priceUsd)}</span>
              <span className={`tabular-nums w-16 text-right ${tone(c.change24hPct)}`}>
                {c.change24hPct == null ? "—" : pct(c.change24hPct / 100)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

/** The state of the whole market today: size, mood, how many coins are up, and the biggest movers. */
export function MarketOverview({ global, coins }: { global: GlobalMarket | null; coins: MarketCoin[] }) {
  const b = breadth(coins);
  const m = movers(coins, 5);
  const stable = stableShareOfList(coins);
  const upShare = b.of24h > 0 ? b.up24h / b.of24h : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="grid gap-3 grid-cols-2 lg:grid-cols-4">
        {global ? (
          <>
            <Stat
              label="Total market cap"
              value={compactUsd(global.totalCapUsd)}
              sub={global.capChange24hPct == null ? undefined : `${pct(global.capChange24hPct / 100)} in 24h`}
              cls=""
            />
            <Stat label="24h trading volume" value={global.volume24hUsd == null ? "—" : compactUsd(global.volume24hUsd)} />
            <Stat
              label="Bitcoin dominance"
              value={global.btcDominancePct == null ? "—" : `${global.btcDominancePct.toFixed(1)}%`}
              sub={global.ethDominancePct == null ? undefined : `Ethereum ${global.ethDominancePct.toFixed(1)}%`}
            />
            {global.fearGreed ? (
              <Stat
                label="Fear and greed"
                value={String(Math.round(global.fearGreed.value))}
                sub={fearGreedBand(global.fearGreed.value)}
              />
            ) : (
              <Stat label="Stablecoins (top 100)" value={stable == null ? "—" : `${(stable * 100).toFixed(1)}%`} sub="of their combined cap" />
            )}
          </>
        ) : (
          <Card className="p-4 col-span-2 lg:col-span-4 text-sm text-zinc-500">Market totals could not be loaded right now.</Card>
        )}
      </div>

      {b.of24h > 0 && (
        <Card className="p-4">
          <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs text-zinc-500">
            <span>
              Breadth, top {b.of24h} coins: <span className="text-zinc-900 dark:text-zinc-100">{b.up24h} up</span> ·{" "}
              {b.down24h} down in 24h; {b.up7d} up · {b.down7d} down in 7d
            </span>
            {global?.fearGreed && stable != null && <span>Stablecoins {(stable * 100).toFixed(1)}% of top-100 cap</span>}
          </div>
          <div className="mt-2 flex h-2 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800" role="img" aria-label={`${b.up24h} of ${b.of24h} coins up in 24 hours`}>
            <div style={{ width: `${(upShare ?? 0) * 100}%`, background: "#10b981" }} />
            <div style={{ width: `${(b.down24h / b.of24h) * 100}%`, background: "#f43f5e" }} />
          </div>
        </Card>
      )}

      <div className="grid gap-3 md:grid-cols-2">
        <Movers title="Biggest risers, 24h" coins={m.gainers} />
        <Movers title="Biggest fallers, 24h" coins={m.losers} />
      </div>
    </div>
  );
}
