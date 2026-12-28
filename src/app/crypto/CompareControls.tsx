"use client";

/** The coins being compared as removable chips, plus a search to add another (up to five). */

import { useRouter } from "next/navigation";
import { useState } from "react";
import { MAX_COMPARE } from "@/lib/calc/crypto_compare";
import { Card } from "@/components/ui";
import { CoinPicker } from "./CoinPicker";
import { COMPARE_COLORS } from "./compareColors";

export function CompareControls({ coins }: { coins: { id: string; symbol: string; name: string }[] }) {
  const router = useRouter();
  const [pickerKey, setPickerKey] = useState(0);
  const go = (ids: string[]) => router.push(ids.length ? `/crypto/compare?coins=${ids.map(encodeURIComponent).join(",")}` : "/crypto/compare");
  const ids = coins.map((c) => c.id);
  const full = coins.length >= MAX_COMPARE;

  return (
    <Card className="p-4">
      <div className="flex flex-wrap items-center gap-2">
        {coins.map((c, k) => (
          <span key={c.id} className="inline-flex items-center gap-2 rounded-full border border-zinc-200 dark:border-zinc-700 pl-3 pr-1.5 py-1 text-sm">
            <span className="inline-block w-2.5 h-2.5 rounded-full" style={{ background: COMPARE_COLORS[k % COMPARE_COLORS.length] }} aria-hidden />
            <span className="font-medium">{c.name}</span>
            <span className="text-zinc-500">{c.symbol}</span>
            <button
              type="button"
              aria-label={`Remove ${c.name}`}
              className="grid place-items-center w-5 h-5 rounded-full text-zinc-400 hover:text-zinc-900 dark:hover:text-zinc-100 hover:bg-zinc-100 dark:hover:bg-zinc-800"
              onClick={() => go(ids.filter((x) => x !== c.id))}
            >
              ×
            </button>
          </span>
        ))}
        {coins.length === 0 && <span className="text-sm text-zinc-500">No coins chosen yet.</span>}
      </div>
      <div className="mt-3 max-w-md">
        {full ? (
          <p className="text-xs text-zinc-500">You can compare up to {MAX_COMPARE} coins. Remove one to add another.</p>
        ) : (
          <CoinPicker
            key={pickerKey}
            chosen={null}
            onChoose={(c) => {
              if (!c || ids.includes(c.id)) return;
              setPickerKey((k) => k + 1);
              go([...ids, c.id]);
            }}
          />
        )}
      </div>
    </Card>
  );
}
