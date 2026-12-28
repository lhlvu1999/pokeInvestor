"use client";

import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import { Card, TextInput } from "@/components/ui";
import type { MarketCoin } from "@/lib/calc/coingecko";
import { formatUsdPrice } from "@/lib/calc/crypto";
import { sparklinePath } from "@/lib/calc/crypto_chart";
import { flip, sortRows, type Dir } from "@/lib/calc/crypto_sort";
import { MAX_COMPARE } from "@/lib/calc/crypto_compare";
import { PriceChart } from "./PriceChart";
import { pct, tone } from "./format";

const q = (c: MarketCoin) => `coin=${encodeURIComponent(c.id)}&symbol=${encodeURIComponent(c.symbol)}&name=${encodeURIComponent(c.name)}`;

type SortKey = "rank" | "name" | "price" | "change24hPct" | "change7dPct";

const KEYS: Record<SortKey, (c: MarketCoin) => number | string | null> = {
  rank: (c) => c.rank,
  name: (c) => c.name,
  price: (c) => c.priceUsd,
  change24hPct: (c) => c.change24hPct,
  change7dPct: (c) => c.change7dPct,
};

function Th({
  label,
  k,
  sort,
  dir,
  onSort,
  left = false,
  className = "",
}: {
  label: string;
  k: SortKey;
  sort: SortKey;
  dir: Dir;
  onSort: (k: SortKey) => void;
  left?: boolean;
  className?: string;
}) {
  const active = sort === k;
  return (
    <th
      className={`px-3 py-2 font-medium ${left ? "text-left" : ""} ${className}`}
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <button
        type="button"
        onClick={() => onSort(k)}
        className={`hover:text-zinc-900 dark:hover:text-zinc-100 ${active ? "text-zinc-900 dark:text-zinc-100" : ""}`}
      >
        {label}
        {active && <span aria-hidden> {dir === "asc" ? "▲" : "▼"}</span>}
      </button>
    </th>
  );
}

function Change({ v }: { v: number | null }) {
  return <span className={tone(v)}>{v == null ? "—" : pct(v / 100)}</span>;
}

export function MarketTable({ coins, mine }: { coins: MarketCoin[]; mine: string[] }) {
  const [filter, setFilter] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const toggle = (id: string) =>
    setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : p.length >= MAX_COMPARE ? p : [...p, id]));
  const [sort, setSort] = useState<SortKey>("rank");
  const [dir, setDir] = useState<Dir>("asc");
  function onSort(k: SortKey) {
    if (k === sort) return setDir(flip(dir));
    setSort(k);
    // First click: biggest first for numbers, A to Z for names and rank 1 first.
    setDir(k === "rank" || k === "name" ? "asc" : "desc");
  }
  const mineSet = useMemo(() => new Set(mine), [mine]);
  const rows = useMemo(() => {
    const t = filter.trim().toLowerCase();
    const shown = t ? coins.filter((c) => c.name.toLowerCase().includes(t) || c.symbol.toLowerCase().includes(t)) : coins;
    return sortRows(shown, KEYS[sort], dir);
  }, [coins, filter, sort, dir]);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-3">
        <TextInput
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
          placeholder="Filter these coins…"
          aria-label="Filter coins"
          className="max-w-xs"
        />
        <div className="flex items-center gap-3 text-sm" aria-live="polite">
          {picked.length === 0 ? (
            <span className="text-zinc-500 text-xs">Tick coins to compare them side by side (up to {MAX_COMPARE}).</span>
          ) : (
            <>
              {picked.length >= 2 ? (
                <Link
                  href={`/crypto/compare?coins=${picked.map(encodeURIComponent).join(",")}`}
                  className="inline-flex h-9 items-center rounded-lg bg-zinc-900 px-3 text-sm font-medium text-white shadow-sm hover:bg-zinc-800 dark:bg-accent dark:text-zinc-950 dark:hover:brightness-110"
                >
                  Compare {picked.length} coins
                </Link>
              ) : (
                <span className="text-zinc-500 text-xs">Tick one more coin to compare.</span>
              )}
              <button type="button" className="text-xs text-zinc-500 underline underline-offset-2" onClick={() => setPicked([])}>
                Clear
              </button>
            </>
          )}
        </div>
      </div>
      <Card className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead>
            <tr className="text-xs text-zinc-500 text-right">
              <th className="px-3 py-2 w-8"><span className="sr-only">Compare</span></th>
              <Th label="#" k="rank" sort={sort} dir={dir} onSort={onSort} left />
              <Th label="Coin" k="name" sort={sort} dir={dir} onSort={onSort} left />
              <Th label="Price" k="price" sort={sort} dir={dir} onSort={onSort} />
              <Th label="24h" k="change24hPct" sort={sort} dir={dir} onSort={onSort} />
              <Th label="7d" k="change7dPct" sort={sort} dir={dir} onSort={onSort} />
              <th className="px-3 py-2 font-medium hidden sm:table-cell">Last 7 days</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          <tbody>
            {rows.map((c) => {
              const path = sparklinePath(c.spark, 110, 32);
              const up = (c.change7dPct ?? 0) >= 0;
              const isOpen = open === c.id;
              return (
                <Fragment key={c.id}>
                  <tr
                    className="border-t border-zinc-100 dark:border-zinc-800 hover:bg-zinc-50 dark:hover:bg-zinc-800/50 cursor-pointer"
                    onClick={() => setOpen(isOpen ? null : c.id)}
                  >
                    <td className="px-3 py-2.5" onClick={(e) => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        aria-label={`Compare ${c.name}`}
                        checked={picked.includes(c.id)}
                        disabled={!picked.includes(c.id) && picked.length >= MAX_COMPARE}
                        onChange={() => toggle(c.id)}
                        className="pi-checkbox"
                      />
                    </td>
                    <td className="px-3 py-2.5 text-zinc-400 tabular-nums">{c.rank ?? "—"}</td>
                    <td className="px-3 py-2.5">
                      <button
                        type="button"
                        aria-expanded={isOpen}
                        className="text-left"
                        onClick={(e) => {
                          e.stopPropagation();
                          setOpen(isOpen ? null : c.id);
                        }}
                      >
                        <span className="font-medium">{c.name}</span>{" "}
                        <span className="text-zinc-500">{c.symbol}</span>
                      </button>
                      {mineSet.has(c.id) && <span className="ml-2 text-xs text-emerald-600 dark:text-emerald-400">yours</span>}
                    </td>
                    <td className="px-3 py-2.5 text-right tabular-nums">{formatUsdPrice(c.priceUsd)}</td>
                    <td className="px-3 py-2.5 text-right tabular-nums"><Change v={c.change24hPct} /></td>
                    <td className="px-3 py-2.5 text-right tabular-nums"><Change v={c.change7dPct} /></td>
                    <td className="px-3 py-2.5 hidden sm:table-cell">
                      {path && (
                        <svg width={110} height={32} viewBox="0 0 110 32" className="ml-auto" aria-hidden>
                          <path d={path} fill="none" stroke={up ? "#10b981" : "#f43f5e"} strokeWidth={1.5} strokeLinejoin="round" />
                        </svg>
                      )}
                    </td>
                    <td className="px-3 py-2.5 text-right whitespace-nowrap" onClick={(e) => e.stopPropagation()}>
                      <Link href={`/crypto/coin/${c.id}`} className="text-xs underline underline-offset-2 text-zinc-600 dark:text-zinc-300 mr-3">
                        Research
                      </Link>
                      <Link href={`/crypto/watch?${q(c)}`} className="text-xs underline underline-offset-2 text-zinc-600 dark:text-zinc-300 mr-3">
                        Watch
                      </Link>
                      <Link href={`/crypto/transactions?${q(c)}`} className="text-xs underline underline-offset-2 text-zinc-600 dark:text-zinc-300">
                        Log buy
                      </Link>
                    </td>
                  </tr>
                  {isOpen && (
                    <tr className="border-t border-zinc-100 dark:border-zinc-800 bg-zinc-50/50 dark:bg-zinc-900/50">
                      <td colSpan={8} className="px-4 py-4">
                        <PriceChart coinId={c.id} symbol={c.symbol} />
                      </td>
                    </tr>
                  )}
                </Fragment>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td colSpan={8} className="px-4 py-6 text-center text-zinc-500">No coins match that.</td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
    </div>
  );
}
