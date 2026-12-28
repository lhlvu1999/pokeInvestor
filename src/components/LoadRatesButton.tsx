"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { ActionResult } from "@/lib/server/items";

type Loader = () => Promise<
  ActionResult<{ asked: number; stillMissing: number }>
>;

/**
 * Fetch the past exchange rates a TCGplayer comparison needs (the sales and the buying
 * reports). Only runs on a click. `load` is the server action to call and `noun` names what
 * is being compared ("sale", "purchase") for the message afterwards.
 */
export function LoadRatesButton({
  days,
  load,
  noun,
}: {
  days: number;
  load: Loader;
  noun: string;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [note, setNote] = useState<string | null>(null);

  function run() {
    setNote(null);
    startTransition(async () => {
      const res = await load();
      if (!res.ok) {
        setNote(res.error);
        return;
      }
      setNote(
        res.data.stillMissing > 0
          ? `Loaded what was available; ${res.data.stillMissing} ${noun}${res.data.stillMissing === 1 ? "" : "s"} still can't be compared (rates unavailable for those days).`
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
        {pending
          ? "Loading rates…"
          : `Load exchange rates for ${days} day${days === 1 ? "" : "s"}`}
      </button>
      {note && <span className="text-xs text-zinc-500">{note}</span>}
    </div>
  );
}
