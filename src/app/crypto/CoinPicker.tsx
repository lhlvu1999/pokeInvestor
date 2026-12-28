"use client";

/** Type a name or ticker, search CoinGecko, pick one. Reports the pick to the form. */

import { useState, useTransition } from "react";
import { Button, TextInput } from "@/components/ui";
import { searchCryptoCoins } from "@/lib/server/crypto_actions";
import type { CoinHit } from "@/lib/calc/coingecko";

export function CoinPicker({
  chosen,
  onChoose,
}: {
  chosen: CoinHit | null;
  onChoose: (coin: CoinHit | null) => void;
}) {
  const [query, setQuery] = useState("");
  const [hits, setHits] = useState<CoinHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  function search() {
    setError(null);
    start(async () => {
      const res = await searchCryptoCoins(query);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setHits(res.data);
    });
  }

  if (chosen) {
    return (
      <div className="flex items-center gap-2 h-10 text-sm">
        <span className="font-medium">{chosen.name}</span>
        <span className="text-zinc-500">{chosen.symbol}</span>
        <button
          type="button"
          className="text-xs text-zinc-500 underline underline-offset-2"
          onClick={() => {
            onChoose(null);
            setHits(null);
          }}
        >
          change
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2">
        <TextInput
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              if (query.trim()) search();
            }
          }}
          placeholder="Bitcoin, ETH, solana…"
          aria-label="Search for a coin"
          className="flex-1 min-w-0"
        />
        <Button type="button" variant="secondary" disabled={pending || !query.trim()} onClick={search}>
          {pending ? "Searching…" : "Search"}
        </Button>
      </div>
      {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
      {hits && hits.length === 0 && <p className="text-xs text-zinc-500">No coins found for that.</p>}
      {hits && hits.length > 0 && (
        <ul className="rounded-lg border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-100 dark:divide-zinc-800 text-sm">
          {hits.map((h) => (
            <li key={h.id}>
              <button
                type="button"
                className="w-full text-left px-3 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-800 flex items-center gap-2"
                onClick={() => onChoose(h)}
              >
                <span className="font-medium">{h.name}</span>
                <span className="text-zinc-500">{h.symbol}</span>
                {h.rank != null && <span className="ml-auto text-xs text-zinc-400">#{h.rank}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
