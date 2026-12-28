"use client";

/**
 * Ready-made prices under a target box (a buy target on the watchlist, a sell target on
 * an item): anchors taken from the item's own numbers. Clicking one fills the box; nothing
 * is saved until the form is. Amounts are in `currency` (US dollars unless said).
 */

import { formatAmount, minorToDecimalString } from "@/lib/currency";
import { dollarString } from "@/lib/calc/target_suggest";

export function TargetSuggestions({
  suggestions,
  value,
  onPick,
  currency = "USD",
}: {
  suggestions: ReadonlyArray<{ key: string; label: string; cents: number }>;
  /** What the target box says now, so the matching suggestion shows as chosen. */
  value: string;
  /** Receives the amount as the box takes it: "63.79", or "2630000" for a currency with no cents. */
  onPick: (amount: string) => void;
  currency?: string;
}) {
  if (suggestions.length === 0) return null;
  return (
    <div className="flex items-center gap-1.5 flex-wrap text-[11px] text-zinc-500">
      <span>Set it to</span>
      {suggestions.map((s) => {
        const dollars =
          currency === "USD" ? dollarString(s.cents) : minorToDecimalString(s.cents, currency);
        const chosen = value.trim() === dollars;
        return (
          <button
            key={s.key}
            type="button"
            onClick={() => onPick(dollars)}
            aria-pressed={chosen}
            className={`rounded-full border px-2 py-0.5 tabular-nums whitespace-nowrap hover:bg-zinc-100 dark:hover:bg-zinc-800 ${
              chosen
                ? "border-emerald-600 text-emerald-700 dark:border-emerald-400 dark:text-emerald-300"
                : "border-zinc-300 dark:border-zinc-700"
            }`}
          >
            {s.label} {formatAmount(s.cents, currency)}
          </button>
        );
      })}
    </div>
  );
}
