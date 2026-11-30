"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { approveHeldPrice, rejectHeldPrice } from "@/lib/server/price_hold_actions";
import { useToast } from "@/components/Toast";

/** Approve or reject one held price. */
export function HeldPriceActions({ holdId }: { holdId: string }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [err, setErr] = useState<string | null>(null);

  function decide(kind: "approve" | "reject") {
    setErr(null);
    startTransition(async () => {
      const res = kind === "approve" ? await approveHeldPrice(holdId) : await rejectHeldPrice(holdId);
      if (!res.ok) {
        setErr(res.error);
        router.refresh();
        return;
      }
      toast.show({
        kind: kind === "approve" ? "success" : "info",
        message: kind === "approve" ? "Price approved and saved" : "Price rejected; the old price stays",
      });
      router.refresh();
    });
  }

  const button =
    "inline-flex items-center justify-center rounded-md px-3 h-8 text-xs font-medium border disabled:opacity-50";
  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex gap-2">
        <button
          type="button"
          disabled={pending}
          onClick={() => decide("approve")}
          className={`${button} border-emerald-600 bg-emerald-600 text-white hover:bg-emerald-700`}
        >
          Use this price
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={() => decide("reject")}
          className={`${button} border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800`}
        >
          Ignore it
        </button>
      </div>
      {err && <span className="text-[11px] text-rose-600 dark:text-rose-400">{err}</span>}
    </div>
  );
}
