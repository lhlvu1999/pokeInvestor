import type { PartialMode } from "@/lib/calc/import_dupes";
import type { CheckStatus } from "./useRepeatFlags";

/**
 * What the check against your history found for the rows about to be added: how many are repeats
 * (all of the row is already there), how many are only partly there (a purchase you have, with a
 * sale that is new), a box to add the repeats anyway, and what to do with the partly-there rows.
 * Also says while it is still checking, and when the check could not be made. Renders nothing when
 * there is nothing to say.
 */
export function RepeatNotice({
  status = "ready",
  repeats,
  partial = 0,
  total,
  includeRepeats,
  onIncludeRepeats,
  partialMode = "newPart",
  onPartialMode,
  newPartRows = 0,
  className = "",
}: {
  status?: CheckStatus;
  repeats: number;
  partial?: number;
  total: number;
  includeRepeats: boolean;
  onIncludeRepeats: (v: boolean) => void;
  partialMode?: PartialMode;
  /** Omit when the rows cannot be partly there (a paste has one transaction per row). */
  onPartialMode?: (m: PartialMode) => void;
  /** How many of the partly-there rows have a new part that can join the purchase already there. */
  newPartRows?: number;
  className?: string;
}) {
  if (status === "checking") {
    return (
      <div
        className={`px-4 py-2 text-xs text-zinc-500 ${className}`}
        role="status"
      >
        Checking the rows against your history…
      </div>
    );
  }
  if (status === "failed") {
    return (
      <div
        className={`px-4 py-2 text-xs text-amber-700 dark:text-amber-300 ${className}`}
        role="status"
      >
        Couldn&apos;t check the rows against your history, so any that are
        already there will not be left out.
      </div>
    );
  }
  if (repeats + partial <= 0) return null;
  return (
    <div
      className={`px-4 py-2.5 text-sm bg-amber-50 dark:bg-amber-950/30 text-amber-900 dark:text-amber-200 flex flex-col gap-2 ${className}`}
      role="status"
    >
      {repeats > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            {repeats} of these {total} rows {repeats === 1 ? "is" : "are"}{" "}
            already in your history (same product, buy or sell, units, amount
            and day), so {includeRepeats ? "will be added again" : "left out"}.
          </span>
          <label className="inline-flex items-center gap-2 text-xs">
            <input
              type="checkbox"
              checked={includeRepeats}
              onChange={(e) => onIncludeRepeats(e.target.checked)}
            />
            Import {repeats === 1 ? "it" : "them"} anyway
          </label>
        </div>
      )}
      {partial > 0 && (
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            {partial} {partial === 1 ? "row has" : "rows have"} its purchase
            already in your history but something new with it (usually a sale
            added to a sheet you imported before).
          </span>
          {onPartialMode && (
            <label className="inline-flex items-center gap-2 text-xs">
              For {partial === 1 ? "that row" : "those rows"}:
              <select
                value={partialMode}
                onChange={(e) => onPartialMode(e.target.value as PartialMode)}
                className="h-7 rounded border border-amber-400/60 bg-white dark:bg-zinc-900 px-1.5 text-xs text-zinc-900 dark:text-zinc-100"
              >
                <option value="newPart">
                  add only the new part, to the purchase already there
                </option>
                <option value="skip">leave out</option>
                <option value="all">
                  add whole again (the purchase will be there twice)
                </option>
              </select>
            </label>
          )}
          {partialMode === "newPart" && newPartRows < partial && (
            <span className="text-xs">
              {partial - newPartRows} of them can&apos;t be joined that way and
              are left out.
            </span>
          )}
        </div>
      )}
    </div>
  );
}
