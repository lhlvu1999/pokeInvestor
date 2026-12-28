/**
 * Which rows of a spreadsheet are already in your history, so importing the same file twice (or an
 * updated file that still holds last month's rows) does not double everything.
 *
 * A transaction matches one you already have when it is the same product (ignoring capital
 * letters), the same direction, the same units, the same amount and the same calendar day. The
 * import stamps its rows at fixed times on the date written, so the day is the UTC day. Matching is
 * one-to-one: logging a box at a time puts dozens of identical transactions in a day, and 32 in the
 * file against 32 already there are 32 repeats, while 40 against 32 are 32 repeats and 8 new ones.
 * A row (a purchase and its optional sale) is a repeat only when every transaction in it is; when only
 * some are, it is "partial" and importing it would enter the part that is already there a second time.
 *
 * Exact matching only. It misses a duplicate whose amount or day differs, which is the same as not
 * checking; it never flags something merely similar. Pure: no database.
 */

import { itemMatchKey } from "../import";

export type DupTx = {
  type: "buy" | "sell";
  quantity: number;
  amountMinor: number;
  occurredAt: Date;
};

export type DupRow = {
  itemName: string;
  transactions: ReadonlyArray<DupTx>;
};

export type ExistingTx = DupTx & {
  itemName: string;
  /** The import row it came in with (a purchase and its sale share one); null for one typed in. */
  lotId?: string | null;
};

const dayOf = (d: Date) => d.toISOString().slice(0, 10);

function keyOf(itemName: string, t: DupTx): string {
  return [
    itemMatchKey(itemName),
    t.type,
    t.quantity,
    t.amountMinor,
    dayOf(t.occurredAt),
  ].join("\u0000");
}

/**
 * How a row sits against your history: "repeat" when all of it is already there, "partial" when
 * some of it is (a purchase you already have, with a sale that is new: the usual shape of a sheet
 * that was updated after an earlier import), and "new" when none of it is.
 */
export type RowMatch = "new" | "repeat" | "partial";

export type RowCheck = {
  match: RowMatch;
  /** For each transaction of the row, whether it matched one you already have. */
  matched: boolean[];
  /**
   * For a partial row: the import row the matched purchase came in with, so a new sale can join it
   * (`null` when that purchase was typed in, which a sale then draws on like any other). Undefined
   * when no transaction of the row matched.
   */
  lotId: string | null | undefined;
};

/**
 * Match each row against `existing`. Each existing transaction can account for one incoming
 * transaction only, taken in row order, and a transaction a row matched is used up even when the
 * rest of the row is new, so the same purchase is not matched again by a later identical row.
 */
export function checkRows(
  rows: ReadonlyArray<DupRow>,
  existing: ReadonlyArray<ExistingTx>,
): RowCheck[] {
  const left = new Map<string, ExistingTx[]>();
  for (const e of existing) {
    const k = keyOf(e.itemName, e);
    const list = left.get(k);
    if (list) list.push(e);
    else left.set(k, [e]);
  }
  return rows.map((row) => {
    const matched: boolean[] = [];
    let lotId: string | null | undefined;
    for (const t of row.transactions) {
      const hit = left.get(keyOf(row.itemName, t))?.shift();
      matched.push(hit != null);
      if (hit != null && lotId === undefined) lotId = hit.lotId ?? null;
    }
    const n = matched.filter(Boolean).length;
    const match: RowMatch =
      n === 0 ? "new" : n === row.transactions.length ? "repeat" : "partial";
    return { match, matched, lotId };
  });
}

/** Just how each row sits (see `checkRows` for what it matched). */
export function matchRows(
  rows: ReadonlyArray<DupRow>,
  existing: ReadonlyArray<ExistingTx>,
): RowMatch[] {
  return checkRows(rows, existing).map((c) => c.match);
}

/**
 * What to do with a row that is only partly in your history:
 * - "newPart": add only what is new (the sale), joined to the purchase that is already there;
 * - "skip": leave the row out;
 * - "all": add the whole row again (the purchase is then in twice).
 */
export type PartialMode = "newPart" | "skip" | "all";

/**
 * A partial row's new part can be joined to the purchase already there only when what matched is
 * the purchase and what is new is a sale: the shape of a sheet updated after an earlier import.
 * Anything else (a sale that is there but its purchase is new, two purchases of which one matched)
 * has no safe way to attach, so it is held back instead.
 */
export function canAddNewPart(
  row: Pick<DupRow, "transactions">,
  check: Pick<RowCheck, "matched">,
): boolean {
  if (row.transactions.length !== check.matched.length) return false;
  let hasNew = false;
  for (let i = 0; i < row.transactions.length; i++) {
    const t = row.transactions[i];
    if (check.matched[i]) {
      if (t.type !== "buy") return false;
    } else {
      if (t.type !== "sell") return false;
      hasNew = true;
    }
  }
  return hasNew;
}

/**
 * The rows to add: everything that is new, repeats only when `includeRepeats`, and partial rows as
 * `partial` says. A row added as its new part carries the id of the import row its purchase came in
 * with (`lotId`), so its sale draws on that purchase. Without an answer from the check (null) every
 * row is added as it is.
 */
export function planImport<R extends Pick<DupRow, "transactions">>(
  rows: ReadonlyArray<R>,
  checks: ReadonlyArray<RowCheck> | null,
  opts: { includeRepeats: boolean; partial: PartialMode },
): (R & { lotId?: string | null })[] {
  if (!checks) return rows.map((r) => ({ ...r }));
  const out: (R & { lotId?: string | null })[] = [];
  rows.forEach((row, i) => {
    const check = checks[i];
    if (!check || check.match === "new") {
      out.push({ ...row });
    } else if (check.match === "repeat") {
      if (opts.includeRepeats) out.push({ ...row });
    } else if (opts.partial === "all") {
      out.push({ ...row });
    } else if (opts.partial === "newPart" && canAddNewPart(row, check)) {
      out.push({
        ...row,
        transactions: row.transactions.filter((_, ti) => !check.matched[ti]),
        lotId: check.lotId ?? null,
      });
    }
  });
  return out;
}
