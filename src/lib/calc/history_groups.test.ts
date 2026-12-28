import { describe, expect, it } from "vitest";
import {
  groupRepeats,
  isRepeat,
  selectionOf,
  ungrouped,
  unitOf,
  type GroupableRow,
} from "./history_groups";

let n = 0;
const tx = (over: Partial<GroupableRow> = {}): GroupableRow => ({
  id: `t${n++}`,
  itemId: "eevee",
  type: "buy",
  quantity: 1,
  finalValueCents: 2_850_000,
  currency: "VND",
  occurredAt: "2025-10-13T05:00:00.000Z",
  note: null,
  exitReason: null,
  funding: null,
  cost: null,
  ...over,
});

/** Group by UTC day so the tests do not depend on the machine's time zone. */
const utcDay = (iso: string) => iso.slice(0, 10);
const group = (rows: GroupableRow[]) => groupRepeats(rows, utcDay);

describe("groupRepeats", () => {
  it("folds the same product, day and price into one group, adding up units and money", () => {
    const [g, ...rest] = group([
      tx(),
      tx({ occurredAt: "2025-10-13T09:00:00.000Z" }),
      tx({ quantity: 3, finalValueCents: 8_550_000 }),
    ]);
    expect(rest).toEqual([]);
    expect(g.rows).toHaveLength(3);
    expect(g.quantity).toBe(5);
    expect(g.total).toBe(2_850_000 + 2_850_000 + 8_550_000);
    expect(isRepeat(g)).toBe(true);
  });

  it("keeps different days, prices, products, directions and notes apart", () => {
    const groups = group([
      tx(),
      tx({ occurredAt: "2025-10-14T05:00:00.000Z" }),
      tx({ finalValueCents: 2_900_000 }),
      tx({ itemId: "other" }),
      tx({ type: "sell" }),
      tx({ note: "from a friend" }),
      tx({ funding: "rolled" }),
      tx({ currency: "USD" }),
      tx({ type: "sell", exitReason: "gifted" }),
    ]);
    expect(groups).toHaveLength(9);
    expect(groups.every((g) => !isRepeat(g))).toBe(true);
  });

  it("puts a group where its first row was, so a sort or filter order survives", () => {
    const a1 = tx({ id: "a1", itemId: "a" });
    const b1 = tx({ id: "b1", itemId: "b" });
    const a2 = tx({ id: "a2", itemId: "a" });
    const c1 = tx({ id: "c1", itemId: "c" });
    const groups = group([a1, b1, a2, c1]);
    expect(groups.map((g) => g.rows.map((r) => r.id))).toEqual([
      ["a1", "a2"],
      ["b1"],
      ["c1"],
    ]);
  });

  it("treats a row that is the only one of its kind as a group of one", () => {
    const [g] = group([tx()]);
    expect(g.rows).toHaveLength(1);
    expect(isRepeat(g)).toBe(false);
    expect(g.quantity).toBe(1);
  });

  it("is keyed by its first row, whatever joins it later", () => {
    const [g] = group([tx({ id: "first" }), tx({ id: "second" })]);
    expect(g.key).toBe("first");
  });

  it("sums the cost of a group of sales only when every sale has one", () => {
    const sell = (cost: number | null) =>
      tx({ type: "sell", finalValueCents: 5_000_000, cost });
    expect(group([sell(2_000_000), sell(2_500_000)])[0].cost).toBe(4_500_000);
    expect(group([sell(2_000_000), sell(null)])[0].cost).toBeNull();
    expect(group([sell(null)])[0].cost).toBeNull();
  });

  it("counts two prices that round to the same unit as the same price", () => {
    // 3 units for 8,550,001 is 2,850,000.33 each; 1 for 2,850,000.
    const groups = group([
      tx(),
      tx({ quantity: 3, finalValueCents: 8_550_001 }),
    ]);
    expect(groups).toHaveLength(1);
  });

  it("returns nothing for nothing", () => {
    expect(group([])).toEqual([]);
  });

  it("uses the viewer's own day by default", () => {
    // Midday on one calendar day is the same local day wherever the viewer is.
    const groups = groupRepeats([
      tx({ occurredAt: "2025-10-13T11:00:00.000Z" }),
      tx({ occurredAt: "2025-10-13T12:30:00.000Z" }),
    ]);
    expect(groups).toHaveLength(1);
  });
});

describe("unitOf", () => {
  it("rounds to a whole minor unit and survives a zero quantity", () => {
    expect(unitOf({ finalValueCents: 100, quantity: 3 })).toBe(33);
    expect(unitOf({ finalValueCents: 100, quantity: 0 })).toBe(0);
  });
});

describe("selectionOf", () => {
  const [g] = group([tx({ id: "x" }), tx({ id: "y" }), tx({ id: "z" })]);
  it("says whether all, some or none of a group is selected", () => {
    expect(selectionOf(g, new Set(["x", "y", "z"]))).toEqual({
      all: true,
      some: false,
    });
    expect(selectionOf(g, new Set(["x"]))).toEqual({ all: false, some: true });
    expect(selectionOf(g, new Set())).toEqual({ all: false, some: false });
    expect(selectionOf(g, new Set(["unrelated"]))).toEqual({
      all: false,
      some: false,
    });
  });
});

describe("ungrouped", () => {
  it("makes each row a group of its own, in order, with its own figures", () => {
    const a = tx({ id: "a", quantity: 2, finalValueCents: 5_700_000, cost: 9 });
    const b = tx({ id: "b" });
    const groups = ungrouped([a, b]);
    expect(groups.map((g) => g.key)).toEqual(["a", "b"]);
    expect(groups.every((g) => !isRepeat(g))).toBe(true);
    expect(groups[0]).toMatchObject({ quantity: 2, total: 5_700_000, cost: 9 });
  });
  it("is empty for no rows", () => {
    expect(ungrouped([])).toEqual([]);
  });
});
