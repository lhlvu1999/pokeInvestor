"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { loadRatesForSaleGaps } from "@/lib/server/sale_gap_actions";

/** Fetch the past exchange rates the TCGplayer comparison needs. Only runs on a click. */
export function LoadRatesButton({ days }: { days: number }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  function run() {
    setNote(null);
    startTransition(async () => {
      const res = await loadRatesForSaleGaps();
      if (!res.ok) {
        setNote(res.error);
        return;
      }
      setNote(
        res.data.stillMissing > 0
          ? `Loaded what was available; ${res.data.stillMissing} sale${res.data.stillMissing === 1 ? "" : "s"} still can't be compared (rates unavailable for those days).`
          : "Loaded.",
      );
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-start gap-1.5">
      <button
        type="button"
        onClick={run}
        disabled={pending}
        className="inline-flex items-center justify-center rounded-md px-3 h-9 text-sm font-medium border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50"
      >
        {pending ? "Loading rates…" : `Load exchange rates for ${days} day${days === 1 ? "" : "s"}`}
      </button>
      {note && <span className="text-xs text-zinc-500">{note}</span>}
    </div>
  );
}
