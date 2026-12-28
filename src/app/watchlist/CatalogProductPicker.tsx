"use client";

/**
 * Pick a sealed product from the catalogue: type part of its name, choose from the
 * matches. Controlled by its parent; it saves and links nothing by itself. Used when
 * adding a watchlist entry and when linking an existing one.
 */

import { useState } from "react";
import { TextInput } from "@/components/ui";
import { CatalogueHitLabel } from "@/components/CatalogueHitLabel";
import { useCatalogueSearch } from "@/components/useCatalogueSearch";
import type { CatalogHit } from "@/lib/server/catalog_search";

export function CatalogProductPicker({
  initialQuery,
  chosen,
  onChoose,
  label,
}: {
  /** What to start the search with (usually what was typed as the name). */
  initialQuery: string;
  chosen: CatalogHit | null;
  onChoose: (hit: CatalogHit | null) => void;
  /** Names the search box for screen readers. */
  label: string;
}) {
  const [query, setQuery] = useState(initialQuery);
  // Only sealed products can be followed: a single card has no TCGplayer sealed price.
  const hits = useCatalogueSearch(query, chosen == null).filter(
    (h) => h.kind === "sealed",
  );

  if (chosen) {
    return (
      <div className="flex items-center justify-between gap-3 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 px-3 py-2 text-sm">
        <CatalogueHitLabel hit={chosen} />
        <button
          type="button"
          className="shrink-0 text-xs text-sky-700 dark:text-sky-400 hover:underline"
          onClick={() => onChoose(null)}
        >
          Change
        </button>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-1.5">
      <TextInput
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Search the catalogue, e.g. Pitch Black Elite Trainer Box"
        aria-label={label}
      />
      {query.trim() !== "" && hits.length === 0 && (
        <div className="text-[11px] text-zinc-500">
          No sealed product matches yet. Try fewer or different words.
        </div>
      )}
      {hits.length > 0 && (
        <ul className="rounded-md border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200 dark:divide-zinc-800 text-sm">
          {hits.map((h) => (
            <li key={h.productId}>
              <button
                type="button"
                onClick={() => onChoose(h)}
                className="w-full px-3 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-900"
              >
                <CatalogueHitLabel hit={h} />
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
