"use client";

import { useCallback, useEffect, useState } from "react";
import {
  planImport,
  type PartialMode,
  type RowCheck,
  type DupTx,
} from "@/lib/calc/import_dupes";

export type CheckStatus = "idle" | "checking" | "ready" | "failed";

/**
 * Which of a set of rows about to be added are already in your history, looked up through `lookup`
 * whenever `key` (a description of the rows) changes, after `debounceMs`.
 *
 * - The answer is kept with the key it was for, so one for other rows is never applied.
 * - `status` says whether there is an answer yet: callers hold the Add button while `checking`, and
 *   say so when the lookup `failed` (then nothing is marked and nothing is left out).
 * - Repeats are left out unless `includeRepeats` is on. Rows that are only partly there are handled
 *   as `partialMode` says (by default only their new part is added, joined to the purchase that is
 *   already there). Both choices belong to the rows they were made for: other rows start again.
 * - `reset()` forgets everything; call it after a successful add, so the same rows loaded again
 *   are looked up afresh.
 */
export function useRepeatFlags<T>(
  input: T[] | null,
  key: string | null,
  lookup: (rows: T[]) => Promise<RowCheck[] | null>,
  debounceMs = 0,
) {
  const [found, setFound] = useState<{
    key: string;
    checks: RowCheck[];
  } | null>(null);
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [include, setInclude] = useState<{ key: string; on: boolean } | null>(
    null,
  );
  const [partialChoice, setPartialChoice] = useState<{
    key: string;
    mode: PartialMode;
  } | null>(null);

  useEffect(() => {
    if (!input || !key || input.length === 0) return;
    let cancelled = false;
    const timer = setTimeout(() => {
      lookup(input)
        .then((checks) => {
          if (cancelled) return;
          if (checks) setFound({ key, checks });
          else setFailedKey(key);
        })
        .catch(() => {
          if (!cancelled) setFailedKey(key);
        });
    }, debounceMs);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [input, key, lookup, debounceMs]);

  const hasRows = input != null && input.length > 0;
  const checks =
    found && key !== null && found.key === key ? found.checks : null;
  const status: CheckStatus = !hasRows
    ? "idle"
    : checks
      ? "ready"
      : failedKey !== null && failedKey === key
        ? "failed"
        : "checking";
  const includeRepeats = include !== null && include.key === key && include.on;
  const partialMode: PartialMode =
    partialChoice !== null && partialChoice.key === key
      ? partialChoice.mode
      : "newPart";
  const matches = checks ? checks.map((c) => c.match) : null;
  const held = matches ? matches.map((m) => m !== "new") : null;

  const setIncludeRepeats = useCallback(
    (on: boolean) => setInclude(key ? { key, on } : null),
    [key],
  );
  const setPartialMode = useCallback(
    (mode: PartialMode) => setPartialChoice(key ? { key, mode } : null),
    [key],
  );
  const reset = useCallback(() => {
    setFound(null);
    setFailedKey(null);
    setInclude(null);
    setPartialChoice(null);
  }, []);

  return {
    status,
    /** Per row: how it sits against your history; null until there is an answer. */
    checks,
    matches,
    /** Per row: a repeat or only partly there; null until there is an answer. */
    flags: held,
    /** Rows that are all already there. */
    repeats: matches ? matches.filter((m) => m === "repeat").length : 0,
    /** Rows that are only partly there (usually a sale added to a sheet since it was imported). */
    partial: matches ? matches.filter((m) => m === "partial").length : 0,
    includeRepeats,
    setIncludeRepeats,
    partialMode,
    setPartialMode,
    reset,
    /**
     * The rows to add, for rows made of transactions (an import): what is new, repeats if asked,
     * and partly-there rows as `partialMode` says. A row added as its new part carries `lotId`.
     */
    plan<R extends { transactions: ReadonlyArray<DupTx> }>(
      rows: ReadonlyArray<R>,
    ) {
      return planImport(rows, checks, { includeRepeats, partial: partialMode });
    },
    /** The rows to add, for single-transaction rows (a paste): without repeats unless asked. */
    keep<R>(list: ReadonlyArray<R>): R[] {
      return list.filter((_, i) => includeRepeats || !held?.[i]);
    },
  };
}
