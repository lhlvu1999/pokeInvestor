/**
 * Fold repeated transactions in the History list into one line. Logging a box at a time puts
 * dozens of identical lines in a row (the same product, bought the same day for the same price),
 * which buries everything else. A group is only a way of drawing them: each transaction is
 * still its own row underneath, with its own edit and delete.
 *
 * Two transactions are repeats when they are the same product, direction and reason, in the same
 * currency, on the same day, at the same price per unit, with the same note and funding.
 * Pure: no database.
 */

export type GroupableRow = {
  id: string;
  itemId: string;
  type: "buy" | "sell";
  quantity: number;
  finalValueCents: number;
  currency: string;
  /** ISO timestamp. */
  occurredAt: string;
  note: string | null;
  exitReason: string | null;
  funding: string | null;
  /** What a sale's units cost; null when unknown or not a sale. */
  cost: number | null;
};

export type RowGroup<T extends GroupableRow> = {
  /** Stable for the same repeats: the first row's id. */
  key: string;
  rows: T[];
  quantity: number;
  total: number;
  /** The summed cost of a group of sales, or null unless every row has one. */
  cost: number | null;
};

/** The viewer's own calendar day: the same day the list prints for a row. */
export function localDayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

/** What one unit came to, rounded to a whole minor unit. */
export const unitOf = (
  r: Pick<GroupableRow, "finalValueCents" | "quantity">,
) => (r.quantity > 0 ? Math.round(r.finalValueCents / r.quantity) : 0);

function keyOf(r: GroupableRow, dayOf: (iso: string) => string): string {
  return [
    r.itemId,
    r.type,
    r.exitReason ?? "",
    r.currency,
    dayOf(r.occurredAt),
    unitOf(r),
    r.note ?? "",
    r.funding ?? "",
  ].join("\u0000");
}

/**
 * Group the rows, keeping the order they came in: a group sits where its first row was, and
 * rows inside it keep their order. A row with no repeats is a group of one. Sorted or filtered
 * input stays sorted or filtered, since nothing is moved past a row it was not already beside.
 */
export function groupRepeats<T extends GroupableRow>(
  rows: ReadonlyArray<T>,
  dayOf: (iso: string) => string = localDayKey,
): RowGroup<T>[] {
  const at = new Map<string, number>();
  const groups: RowGroup<T>[] = [];
  for (const r of rows) {
    const k = keyOf(r, dayOf);
    const i = at.get(k);
    if (i == null) {
      at.set(k, groups.length);
      groups.push({
        key: r.id,
        rows: [r],
        quantity: r.quantity,
        total: r.finalValueCents,
        cost: r.cost,
      });
    } else {
      const g = groups[i];
      g.rows.push(r);
      g.quantity += r.quantity;
      g.total += r.finalValueCents;
      g.cost = g.cost != null && r.cost != null ? g.cost + r.cost : null;
    }
  }
  return groups;
}

/** Every row as a group of its own: the list as it is with nothing combined. */
export function ungrouped<T extends GroupableRow>(
  rows: ReadonlyArray<T>,
): RowGroup<T>[] {
  return rows.map((r) => ({
    key: r.id,
    rows: [r],
    quantity: r.quantity,
    total: r.finalValueCents,
    cost: r.cost,
  }));
}

/** A group of one is just a row. */
export const isRepeat = (g: RowGroup<GroupableRow>) => g.rows.length > 1;

/** Whether every id in the group is in `selected`, and whether some (but not all) are. */
export function selectionOf(
  g: RowGroup<GroupableRow>,
  selected: ReadonlySet<string>,
): { all: boolean; some: boolean } {
  const n = g.rows.filter((r) => selected.has(r.id)).length;
  return { all: n === g.rows.length, some: n > 0 && n < g.rows.length };
}
