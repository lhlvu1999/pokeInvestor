"use client";

/**
 * The catalogue controls of a watchlist entry: follow a sealed product from the
 * catalogue (its TCGplayer market price, kept daily, so nothing is fetched) and set the
 * target in US dollars; or stop following it.
 */

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { TextInput } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { formatAmount } from "@/lib/currency";
import type { CatalogHit } from "@/lib/server/catalog_search";
import {
  followInCatalogue,
  stopFollowingInCatalogue,
} from "@/lib/server/watch_catalog_actions";
import type { SparkPoint } from "@/lib/calc/sparkline";
import { suggestTargets } from "@/lib/calc/target_suggest";
import { CatalogProductPicker } from "./CatalogProductPicker";
import { TargetSuggestions } from "./TargetSuggestions";

const smallButton =
  "inline-flex items-center justify-center rounded-md px-3 h-9 text-sm font-medium border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50";

export function WatchCatalogEditor({
  entryId,
  entryName,
  followed,
  targetUsd,
  marketCents,
  history,
}: {
  entryId: string;
  entryName: string;
  /** The catalogue product now followed, if any. */
  followed: { productId: number; name: string; setName: string } | null;
  /** The current target in dollars ("70"), or "" when none is set in dollars. */
  targetUsd: string;
  /** The followed product's market price now, and its recent days, for suggested targets. */
  marketCents: number | null;
  history: ReadonlyArray<SparkPoint>;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [chosen, setChosen] = useState<CatalogHit | null>(null);
  const [target, setTarget] = useState(targetUsd);
  const [error, setError] = useState<string | null>(null);

  const productId = chosen?.productId ?? followed?.productId ?? null;

  // The followed product has a history to suggest from; a product just picked has only
  // its price today.
  const sameProduct =
    chosen == null || chosen.productId === followed?.productId;
  const suggestions = suggestTargets(
    sameProduct
      ? { marketCents, history }
      : { marketCents: chosen?.marketUsdCents ?? null },
  );

  function save() {
    setError(null);
    if (productId == null) {
      setError("Pick a sealed product first.");
      return;
    }
    startTransition(async () => {
      const res = await followInCatalogue({
        entryId,
        productId,
        targetBuyPrice: target,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.show({
        kind: "success",
        message: chosen?.marketUsdCents
          ? `Following its TCGplayer price (now ${formatAmount(chosen.marketUsdCents, "USD")}).`
          : "Following its TCGplayer price.",
      });
      setOpen(false);
      router.refresh();
    });
  }

  function stop() {
    startTransition(async () => {
      const res = await stopFollowingInCatalogue(entryId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.show({
        kind: "info",
        message: "Stopped following the catalogue price.",
      });
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <div className="mt-1 text-[11px] text-zinc-500">
      {followed && (
        <div className="leading-relaxed">
          Catalogue: {followed.name}
          {followed.setName ? ` (${followed.setName})` : ""}
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="hover:underline"
      >
        {open
          ? "Close"
          : followed
            ? "Edit catalogue price"
            : "+ Follow its TCGplayer price"}
      </button>

      {open && (
        <div className="mt-2 flex flex-col gap-2 rounded border border-zinc-200 dark:border-zinc-800 p-2.5 max-w-lg">
          <CatalogProductPicker
            initialQuery={followed ? followed.name : entryName}
            chosen={chosen}
            onChoose={setChosen}
            label={`Catalogue product for ${entryName}`}
          />
          {followed && !chosen && (
            <div className="text-[11px] text-zinc-500">
              Following {followed.name}. Search above to change it.
            </div>
          )}
          <div className="flex items-end gap-2 flex-wrap">
            <div>
              <label className="text-[11px] uppercase tracking-wider text-zinc-500">
                Target buy price, US$
              </label>
              <TextInput
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                inputMode="decimal"
                placeholder="none"
                aria-label={`Target buy price in US dollars for ${entryName}`}
                className="w-32"
              />
            </div>
            <button
              type="button"
              onClick={save}
              disabled={pending || productId == null}
              className={smallButton}
            >
              {pending ? "Working…" : "Save"}
            </button>
            {followed && (
              <button
                type="button"
                onClick={stop}
                disabled={pending}
                className={smallButton}
              >
                Stop following
              </button>
            )}
          </div>
          <TargetSuggestions
            suggestions={suggestions}
            value={target}
            onPick={setTarget}
          />
          <div className="text-[11px] text-zinc-500">
            TCGplayer prices are in US dollars, so the target is too. The price
            is updated daily by the catalogue sync.
          </div>
          {error && (
            <div className="text-[11px] text-rose-600 dark:text-rose-400">
              {error}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
