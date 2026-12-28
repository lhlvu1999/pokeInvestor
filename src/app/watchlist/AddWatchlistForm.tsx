"use client";

/**
 * Add-to-watchlist form. Item link is optional — a floating entry
 * (typed name only) is still useful for products you haven't added to
 * inventory yet, and signals fuzzy-match on the name. A card you don't own can
 * also be tracked on SNKRDUNK: its lowest ask is then read for you, and the target
 * is in US dollars (the ask's currency).
 */

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { addWatchlistItem } from "@/lib/server/watchlist";
import { CurrencyPicker } from "@/components/CurrencyPicker";
import { DEFAULT_TRANSACTION_CURRENCY } from "@/lib/currency";
import { useToast } from "@/components/Toast";
import { DEFAULT_SNKRDUNK_GRADE } from "@/lib/calc/snkrdunk";
import { SnkrdunkCardPicker } from "@/components/SnkrdunkCardPicker";
import type { CatalogHit } from "@/lib/server/catalog_search";
import { suggestTargets } from "@/lib/calc/target_suggest";
import { CatalogProductPicker } from "./CatalogProductPicker";
import { TargetSuggestions } from "./TargetSuggestions";

export type ExistingItem = { id: string; name: string };

export function AddWatchlistForm({
  existingItems,
  defaultCurrency,
}: {
  existingItems: ExistingItem[];
  defaultCurrency?: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [name, setName] = useState("");
  const [showItemPicker, setShowItemPicker] = useState(false);
  const [itemId, setItemId] = useState<string | null>(null);
  const [itemQuery, setItemQuery] = useState("");
  const [targetPrice, setTargetPrice] = useState("");
  const [currency, setCurrency] = useState(
    defaultCurrency ?? DEFAULT_TRANSACTION_CURRENCY,
  );
  const [note, setNote] = useState("");
  const [stageAlert, setStageAlert] = useState(false);
  const [track, setTrack] = useState(false);
  // Follow a sealed product's TCGplayer price from the catalogue (the other price source).
  const [follow, setFollow] = useState(false);
  const [catalogChosen, setCatalogChosen] = useState<CatalogHit | null>(null);
  // Both are priced in US dollars, so the target and its currency follow suit.
  const usd = track || follow;
  const [snkLink, setSnkLink] = useState("");
  const [snkGrade, setSnkGrade] = useState<string>(DEFAULT_SNKRDUNK_GRADE);
  const [error, setError] = useState<string | null>(null);
  const pickerRef = useRef<HTMLInputElement>(null);

  const linkedItem = useMemo(
    () => existingItems.find((i) => i.id === itemId) ?? null,
    [existingItems, itemId],
  );

  const itemMatches = useMemo(() => {
    const term = itemQuery.trim().toLowerCase();
    if (!term) return existingItems.slice(0, 6);
    return existingItems
      .filter((i) => i.name.toLowerCase().includes(term))
      .slice(0, 6);
  }, [existingItems, itemQuery]);

  function submit() {
    setError(null);
    if (!name.trim()) {
      setError("Product name is required.");
      return;
    }
    if (track && snkLink.trim() === "") {
      setError("Pick a SNKRDUNK card, or paste its page address.");
      return;
    }
    if (follow && !catalogChosen) {
      setError("Pick the sealed product from the catalogue.");
      return;
    }
    startTransition(async () => {
      const res = await addWatchlistItem({
        name,
        itemId: itemId ?? "",
        targetBuyPrice: targetPrice,
        currency,
        note,
        stageAlert: stageAlert && itemId != null,
        snkrdunk: track ? { ref: snkLink, grade: snkGrade } : undefined,
        catalogProductId: follow ? catalogChosen?.productId : undefined,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.show({
        kind: "success",
        message: `Added "${res.data.name}" to watchlist`,
      });
      // Reset form state so the user can add another without navigating.
      setName("");
      setItemId(null);
      setItemQuery("");
      setTargetPrice("");
      setNote("");
      setStageAlert(false);
      setTrack(false);
      setFollow(false);
      setCatalogChosen(null);
      setSnkLink("");
      setSnkGrade(DEFAULT_SNKRDUNK_GRADE);
      router.refresh();
    });
  }

  return (
    <div className="rounded border border-zinc-200 dark:border-zinc-800 p-4 flex flex-col gap-3 bg-white dark:bg-zinc-950">
      <h2 className="font-medium text-sm">Add to watchlist</h2>

      <div>
        <label className="text-[11px] uppercase tracking-wider text-zinc-500">
          Product name
        </label>
        <input
          type="text"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="e.g. Journey Together ETB"
          className="mt-1 w-full h-10 px-3 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm"
        />
      </div>

      <div>
        <label className="text-[11px] uppercase tracking-wider text-zinc-500">
          Link to existing item (optional)
        </label>
        {linkedItem ? (
          <div className="mt-1 flex items-center justify-between gap-2 h-10 px-3 rounded border border-zinc-300 dark:border-zinc-700 bg-zinc-50 dark:bg-zinc-900 text-sm">
            <span>{linkedItem.name}</span>
            <button
              type="button"
              onClick={() => {
                setItemId(null);
                setItemQuery("");
              }}
              className="text-xs text-zinc-500 hover:underline"
            >
              unlink
            </button>
          </div>
        ) : showItemPicker ? (
          <div className="mt-1">
            <input
              ref={pickerRef}
              type="text"
              value={itemQuery}
              onChange={(e) => setItemQuery(e.target.value)}
              placeholder="Search items…"
              className="w-full h-10 px-3 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm"
              autoFocus
            />
            {itemMatches.length > 0 && (
              <div className="mt-1 border border-zinc-200 dark:border-zinc-800 rounded max-h-40 overflow-y-auto">
                {itemMatches.map((it) => (
                  <button
                    key={it.id}
                    type="button"
                    onClick={() => {
                      setItemId(it.id);
                      setShowItemPicker(false);
                      if (!name.trim()) setName(it.name);
                    }}
                    className="w-full text-left px-3 py-2 text-sm hover:bg-zinc-100 dark:hover:bg-zinc-800"
                  >
                    {it.name}
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setShowItemPicker(true)}
            className="mt-1 text-xs text-zinc-500 hover:underline"
          >
            + Link an existing item
          </button>
        )}
      </div>

      <div>
        <label className="flex items-start gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={track}
            onChange={(e) => {
              setTrack(e.target.checked);
              if (e.target.checked) setFollow(false); // one price source per entry
            }}
            className="mt-0.5 h-3.5 w-3.5"
          />
          <span>
            Track its price on SNKRDUNK
            <span className="block text-[11px] text-zinc-500">
              For a graded card you don&apos;t own yet. Its lowest ask is read
              daily and you&apos;re told when it reaches your target. Prices
              there are in US dollars.
            </span>
          </span>
        </label>
        {track && (
          <div className="mt-2">
            <SnkrdunkCardPicker
              link={snkLink}
              onLink={setSnkLink}
              grade={snkGrade}
              onGrade={setSnkGrade}
              searchText={name}
              onPickTitle={(title) => {
                if (!name.trim()) setName(title);
              }}
              label="this watch entry"
            />
          </div>
        )}
      </div>

      <div>
        <label className="flex items-start gap-2 text-xs cursor-pointer">
          <input
            type="checkbox"
            checked={follow}
            onChange={(e) => {
              setFollow(e.target.checked);
              if (e.target.checked) setTrack(false); // one price source per entry
            }}
            className="mt-0.5 h-3.5 w-3.5"
          />
          <span>
            Follow its TCGplayer price
            <span className="block text-[11px] text-zinc-500">
              For a sealed product you don&apos;t own yet. Its TCGplayer market
              price comes from the daily catalogue sync and you&apos;re told
              when it reaches your target. Prices there are in US dollars.
            </span>
          </span>
        </label>
        {follow && (
          <div className="mt-2">
            <CatalogProductPicker
              initialQuery={name}
              chosen={catalogChosen}
              onChoose={(hit) => {
                setCatalogChosen(hit);
                if (hit && !name.trim()) setName(hit.name);
              }}
              label="catalogue product for this watch entry"
            />
          </div>
        )}
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div className="min-w-0">
          <label className="text-[11px] uppercase tracking-wider text-zinc-500">
            {usd
              ? "Target buy price, US$ (optional)"
              : "Target buy price (optional)"}
          </label>
          <input
            type="text"
            inputMode="decimal"
            value={targetPrice}
            onChange={(e) => setTargetPrice(e.target.value)}
            placeholder="0"
            className="mt-1 w-full h-10 px-3 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm"
          />
          <div className="text-[10px] text-zinc-500 mt-0.5">
            Shorthand: <code>5m</code>, <code>2.5k</code>
          </div>
        </div>
        <div className="min-w-0">
          <label className="text-[11px] uppercase tracking-wider text-zinc-500">
            Currency
          </label>
          {usd ? (
            <div className="mt-1 h-10 px-3 rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900 text-sm flex items-center text-zinc-500">
              US dollars
            </div>
          ) : (
            <CurrencyPicker
              id="wl-currency"
              name="currency"
              value={currency}
              onChange={(e) => setCurrency(e.target.value)}
              // w-full: a bare <select> sizes to its longest option, which here
              // is wider than its column and spills out of the card.
              className="mt-1 w-full min-w-0"
            />
          )}
        </div>
      </div>
      {follow && catalogChosen?.marketUsdCents != null && (
        <TargetSuggestions
          suggestions={suggestTargets({
            marketCents: catalogChosen.marketUsdCents,
          })}
          value={targetPrice}
          onPick={setTargetPrice}
        />
      )}

      <div>
        <label className="text-[11px] uppercase tracking-wider text-zinc-500">
          Why you want it (optional)
        </label>
        <textarea
          value={note}
          onChange={(e) => setNote(e.target.value)}
          rows={2}
          placeholder="e.g. Ash Ketchum LGD in this set — low print run"
          className="mt-1 w-full px-3 py-2 rounded border border-zinc-300 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-sm"
        />
      </div>

      <label
        className={`flex items-start gap-2 text-xs ${
          itemId ? "cursor-pointer" : "opacity-60"
        }`}
      >
        <input
          type="checkbox"
          checked={stageAlert && itemId != null}
          disabled={itemId == null}
          onChange={(e) => setStageAlert(e.target.checked)}
          className="mt-0.5 h-3.5 w-3.5"
        />
        <span>
          Tell me when it reaches the age earlier launches usually bottomed
          <span className="block text-[11px] text-zinc-500">
            Needs a linked item that is linked to the catalogue. It describes
            past launches; it isn&apos;t a recommendation.
          </span>
        </span>
      </label>

      {error && (
        <div className="text-sm text-rose-600 dark:text-rose-400">{error}</div>
      )}

      <div className="flex justify-end">
        <button
          type="button"
          onClick={submit}
          disabled={pending || !name.trim()}
          className="inline-flex items-center justify-center rounded-md px-4 h-10 text-sm font-medium bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900 disabled:opacity-50"
        >
          {pending ? "Adding…" : "Add"}
        </button>
      </div>
    </div>
  );
}
