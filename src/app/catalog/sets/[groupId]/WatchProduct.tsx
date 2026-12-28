"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { useToast } from "@/components/Toast";
import { TargetSuggestions } from "@/app/watchlist/TargetSuggestions";
import { suggestTargets } from "@/lib/calc/target_suggest";
import type { SparkPoint } from "@/lib/calc/sparkline";
import { addWatchlistItem } from "@/lib/server/watchlist";

const linkButton =
  "text-[11px] text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50";

/**
 * Start watching a sealed product from the set page: its TCGplayer market price is kept
 * daily, and the watchlist tells you when it reaches the price you name. The target is in
 * US dollars (what TCGplayer shows) and is optional: with none, the entry just follows the
 * price. The chips are the product's own recent low and typical price and a step under
 * today's, and clicking one only fills the box.
 */
export function WatchProduct({
  productId,
  name,
  marketCents,
  history,
  watching,
}: {
  productId: number;
  name: string;
  /** TCGplayer's market price today, in US cents; null when it has none. */
  marketCents: number | null;
  history: ReadonlyArray<SparkPoint>;
  /** An active watchlist entry already follows this product. */
  watching: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [open, setOpen] = useState(false);
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);

  if (watching) {
    return (
      <Link
        href="/watchlist"
        className={linkButton}
        title="Open your watchlist"
      >
        Watching →
      </Link>
    );
  }
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={linkButton}
      >
        + Watch
      </button>
    );
  }

  const suggestions = suggestTargets({ marketCents, history });

  function save() {
    setError(null);
    start(async () => {
      const res = await addWatchlistItem({
        name,
        currency: "USD",
        targetBuyPrice: target,
        catalogProductId: productId,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.show({
        kind: "success",
        message: target.trim()
          ? `Watching "${name}" (target US$${target.trim()})`
          : `Watching "${name}"`,
      });
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <div className="mt-1 flex flex-col gap-1.5 max-w-sm">
      <div className="flex items-center gap-2 flex-wrap">
        <label
          className="text-[11px] text-zinc-500"
          htmlFor={`target-${productId}`}
        >
          Tell me at US$
        </label>
        <input
          id={`target-${productId}`}
          type="text"
          inputMode="decimal"
          value={target}
          onChange={(e) => setTarget(e.target.value)}
          placeholder="optional"
          className="h-8 w-24 px-2 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-xs"
        />
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className={linkButton}
        >
          {pending ? "Adding…" : "Start watching"}
        </button>
        <button
          type="button"
          onClick={() => {
            setOpen(false);
            setError(null);
          }}
          disabled={pending}
          className="text-[11px] text-zinc-500 hover:underline"
        >
          Cancel
        </button>
      </div>
      <TargetSuggestions
        suggestions={suggestions}
        value={target}
        onPick={setTarget}
      />
      {error && (
        <div className="text-[11px] text-rose-600 dark:text-rose-400">
          {error}
        </div>
      )}
    </div>
  );
}
