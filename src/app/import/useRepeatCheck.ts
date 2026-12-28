"use client";

import { useCallback, useMemo } from "react";
import { findImportDuplicates } from "@/lib/server/import";
import { useRepeatFlags } from "./useRepeatFlags";

type CheckRow = {
  itemDisplayName: string;
  transactions: ReadonlyArray<{
    type: "buy" | "sell";
    quantity: number;
    amountMinor: number;
    occurredAt: Date;
  }>;
};

/**
 * Which of the rows about to be imported are already in your history (see `calc/import_dupes`),
 * through `useRepeatFlags`. The rows are checked in the import's currency.
 */
export function useRepeatCheck(rows: CheckRow[] | null, currency: string) {
  const key = useMemo(
    () =>
      rows
        ? JSON.stringify([
            currency,
            rows.map((r) => [r.itemDisplayName, r.transactions]),
          ])
        : null,
    [rows, currency],
  );
  const lookup = useCallback(
    async (list: CheckRow[]) => {
      const res = await findImportDuplicates({
        currency,
        rows: list.map((r) => ({
          itemDisplayName: r.itemDisplayName,
          transactions: [...r.transactions],
        })),
      });
      return res.ok ? res.data : null;
    },
    [currency],
  );
  return useRepeatFlags(rows, key, lookup);
}
