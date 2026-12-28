export const dynamic = "force-dynamic";

import Link from "next/link";
import { Card } from "@/components/ui";
import { getCryptoOverview } from "@/lib/server/crypto";
import { CoinSearchBox } from "../CoinSearchBox";

export default async function CryptoResearchHomePage() {
  const o = await getCryptoOverview();
  const mine = new Map<string, { symbol: string; name: string; why: string }>();
  for (const h of o.holdings) mine.set(h.asset.id, { symbol: h.asset.symbol, name: h.asset.name, why: "you hold it" });
  for (const { asset } of o.watches) if (!mine.has(asset.id)) mine.set(asset.id, { symbol: asset.symbol, name: asset.name, why: "you watch it" });
  for (const h of o.closed) if (!mine.has(h.asset.id)) mine.set(h.asset.id, { symbol: h.asset.symbol, name: h.asset.name, why: "sold out" });

  return (
    <div className="flex flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">Crypto research</h1>
        <p className="text-sm text-zinc-500 mt-1 max-w-2xl">
          Look up any coin: its size, supply, how far it is from its highs and lows, its trend and how it moves with
          Bitcoin. These are facts to read, not a rating.
        </p>
      </div>
      <Card className="p-5 max-w-xl">
        <h2 className="text-sm font-semibold mb-3">Find a coin</h2>
        <CoinSearchBox />
        <p className="text-xs text-zinc-500 mt-3">
          Or open one from the <Link href="/crypto/market" className="underline underline-offset-2">Market</Link> page.
        </p>
      </Card>
      {mine.size > 0 && (
        <section>
          <h2 className="text-sm font-semibold mb-2">Your coins</h2>
          <Card className="divide-y divide-zinc-100 dark:divide-zinc-800">
            {[...mine.entries()].map(([id, c]) => (
              <Link key={id} href={`/crypto/coin/${id}`} className="px-4 py-3 flex items-center gap-2 text-sm hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
                <span className="font-medium">{c.name}</span>
                <span className="text-zinc-500">{c.symbol}</span>
                <span className="ml-auto text-xs text-zinc-400">{c.why}</span>
              </Link>
            ))}
          </Card>
        </section>
      )}
    </div>
  );
}
