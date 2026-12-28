/** Sorting for the crypto tables (pure). Missing values (null) always go last, whichever way you sort. */

export type Dir = "asc" | "desc";

export const flip = (d: Dir): Dir => (d === "asc" ? "desc" : "asc");

export const isDir = (v: unknown): v is Dir => v === "asc" || v === "desc";

/** A new array ordered by `key`; ties keep their original order. */
export function sortRows<T>(
  rows: ReadonlyArray<T>,
  key: (row: T) => number | string | null,
  dir: Dir,
): T[] {
  const sign = dir === "asc" ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i, k: key(row) }))
    .sort((a, b) => {
      const an = a.k == null || (typeof a.k === "number" && Number.isNaN(a.k));
      const bn = b.k == null || (typeof b.k === "number" && Number.isNaN(b.k));
      if (an || bn) return an === bn ? a.i - b.i : an ? 1 : -1;
      const c =
        typeof a.k === "string" || typeof b.k === "string"
          ? String(a.k).localeCompare(String(b.k), undefined, { sensitivity: "base" })
          : (a.k as number) - (b.k as number);
      return c === 0 ? a.i - b.i : c * sign;
    })
    .map((x) => x.row);
}
