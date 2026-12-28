import { describe, expect, it } from "vitest";
import {
  canAddNewPart,
  checkRows,
  matchRows,
  planImport,
  type DupRow,
  type DupTx,
  type ExistingTx,
} from "./import_dupes";

const at = (iso: string) => new Date(iso);
const tx = (over: Partial<DupTx> = {}): DupTx => ({
  type: "buy",
  quantity: 1,
  amountMinor: 2_850_000,
  occurredAt: at("2025-10-13T09:00:00Z"),
  ...over,
});
const have = (over: Partial<ExistingTx> = {}): ExistingTx => ({
  itemName: "Prismatic Evolutions Elite Trainer Box",
  ...tx(),
  ...over,
});
const row = (
  transactions: DupTx[] = [tx()],
  itemName = "Prismatic Evolutions Elite Trainer Box",
): DupRow => ({ itemName, transactions });

const sale = tx({
  type: "sell",
  amountMinor: 3_500_000,
  occurredAt: at("2025-11-01T17:00:00Z"),
});

describe("matchRows", () => {
  it("calls a row that matches a transaction you already have a repeat", () => {
    expect(matchRows([row()], [have()])).toEqual(["repeat"]);
  });

  it("calls a row new when the product, direction, units, amount or day differs", () => {
    const rows = [
      row([tx()], "Another product"),
      row([tx({ type: "sell" })]),
      row([tx({ quantity: 2 })]),
      row([tx({ amountMinor: 2_900_000 })]),
      row([tx({ occurredAt: at("2025-10-14T09:00:00Z") })]),
    ];
    expect(matchRows(rows, [have()])).toEqual([
      "new",
      "new",
      "new",
      "new",
      "new",
    ]);
  });

  it("ignores capital letters in the product name", () => {
    expect(
      matchRows(
        [row([tx()], "PRISMATIC EVOLUTIONS ELITE TRAINER BOX")],
        [have()],
      ),
    ).toEqual(["repeat"]);
  });

  it("goes by the calendar day, whatever the time of day", () => {
    // A purchase typed in by hand at 16:11 local and an import stamped at 09:00 UTC: same day.
    expect(
      matchRows(
        [row([tx({ occurredAt: at("2025-10-13T09:00:00Z") })])],
        [have({ occurredAt: at("2025-10-13T01:11:00Z") })],
      ),
    ).toEqual(["repeat"]);
  });

  it("matches one-to-one: 32 in the file against 32 already there are all repeats", () => {
    const rows = Array.from({ length: 32 }, () => row());
    const existing = Array.from({ length: 32 }, () => have());
    expect(matchRows(rows, existing).every((m) => m === "repeat")).toBe(true);
  });

  it("calls only as many repeats as are already there when the file has more", () => {
    const rows = Array.from({ length: 40 }, () => row());
    const existing = Array.from({ length: 32 }, () => have());
    const m = matchRows(rows, existing);
    expect(m.filter((x) => x === "repeat")).toHaveLength(32);
    expect(m.filter((x) => x === "new")).toHaveLength(8);
    // The repeats come first, in row order.
    expect(m.slice(0, 32).every((x) => x === "repeat")).toBe(true);
  });

  it("does not call rows repeats beyond what exists", () => {
    expect(matchRows([row(), row(), row()], [have()])).toEqual([
      "repeat",
      "new",
      "new",
    ]);
  });

  it("calls a purchase-and-sale row a repeat only when both halves are already there", () => {
    expect(matchRows([row([tx(), sale])], [have(), have(sale)])).toEqual([
      "repeat",
    ]);
  });

  it("calls a row partial when the purchase is there but the sale is new (an updated sheet)", () => {
    expect(matchRows([row([tx(), sale])], [have()])).toEqual(["partial"]);
  });

  it("calls a row partial when only the sale is there", () => {
    expect(matchRows([row([tx(), sale])], [have(sale)])).toEqual(["partial"]);
  });

  it("uses up the purchase a partial row matched, so a later identical purchase is new", () => {
    expect(matchRows([row([tx(), sale]), row()], [have()])).toEqual([
      "partial",
      "new",
    ]);
  });

  it("does not use up one existing transaction twice within a row", () => {
    const twice = row([tx(), tx()]);
    // One existing purchase accounts for one of the two: the row is partly there.
    expect(matchRows([twice], [have()])).toEqual(["partial"]);
    expect(matchRows([twice], [have(), have()])).toEqual(["repeat"]);
  });

  it("is all new with nothing in your history, and empty for no rows", () => {
    expect(matchRows([row(), row()], [])).toEqual(["new", "new"]);
    expect(matchRows([], [have()])).toEqual([]);
  });

  it("calls a row with no transactions new", () => {
    expect(matchRows([{ itemName: "x", transactions: [] }], [have()])).toEqual([
      "new",
    ]);
  });
});

describe("checkRows", () => {
  it("says which transactions of a row matched, in the row's order", () => {
    const [c] = checkRows([row([tx(), sale])], [have()]);
    expect(c.match).toBe("partial");
    expect(c.matched).toEqual([true, false]);
  });

  it("carries the import row the matched purchase came in with, so a new sale can join it", () => {
    const [c] = checkRows([row([tx(), sale])], [have({ lotId: "lot-1" })]);
    expect(c.lotId).toBe("lot-1");
  });

  it("gives null for a matched purchase that was typed in, and undefined when nothing matched", () => {
    expect(
      checkRows([row([tx(), sale])], [have({ lotId: null })])[0].lotId,
    ).toBeNull();
    expect(checkRows([row([tx(), sale])], [have()])[0].lotId).toBeNull();
    expect(checkRows([row()], [])[0].lotId).toBeUndefined();
  });

  it("hands out existing purchases in order, so two identical rows join two different lots", () => {
    const out = checkRows(
      [row([tx(), sale]), row([tx(), sale])],
      [have({ lotId: "a" }), have({ lotId: "b" })],
    );
    expect(out.map((c) => c.lotId)).toEqual(["a", "b"]);
  });

  it("gives the same answers as matchRows", () => {
    const rows = [row(), row([tx(), sale]), row([tx({ quantity: 9 })])];
    const existing = [have()];
    expect(checkRows(rows, existing).map((c) => c.match)).toEqual(
      matchRows(rows, existing),
    );
  });
});

describe("canAddNewPart", () => {
  const both = row([tx(), sale]);
  it("is true when the purchase is there and the sale is new", () => {
    expect(canAddNewPart(both, { matched: [true, false] })).toBe(true);
  });
  it("is false when the sale is there and the purchase is new, or two purchases with one matched", () => {
    expect(canAddNewPart(both, { matched: [false, true] })).toBe(false);
    expect(
      canAddNewPart(row([tx(), tx({ quantity: 2 })]), {
        matched: [true, false],
      }),
    ).toBe(false);
  });
  it("is false when nothing is new or the lengths disagree", () => {
    expect(canAddNewPart(both, { matched: [true, true] })).toBe(false);
    expect(canAddNewPart(both, { matched: [true] })).toBe(false);
  });
});

describe("planImport", () => {
  const rows = [
    row([tx({ quantity: 7 })]), // new
    row(), // repeat
    row([tx(), sale]), // partial: purchase there, sale new
  ];
  // One purchase for the repeat row, and one (from import row "lot-9") for the partial row.
  const checks = checkRows(rows, [have(), have({ lotId: "lot-9" })]);
  const names = (out: { transactions: readonly DupTx[] }[]) =>
    out.map((r) => r.transactions.map((t) => t.type + t.quantity));

  it("sorts out the rows: new ones in, repeats out, a partial row as its new part joined to its lot", () => {
    const out = planImport(rows, checks, {
      includeRepeats: false,
      partial: "newPart",
    });
    expect(names(out)).toEqual([["buy7"], ["sell1"]]);
    expect(out[1].lotId).toBe("lot-9");
    // The rows that are added whole carry no lot, so they get a new one.
    expect(out[0].lotId).toBeUndefined();
  });

  it("leaves a partial row out when asked to", () => {
    const out = planImport(rows, checks, {
      includeRepeats: false,
      partial: "skip",
    });
    expect(names(out)).toEqual([["buy7"]]);
  });

  it("adds a partial row whole, again, when asked to", () => {
    const out = planImport(rows, checks, {
      includeRepeats: false,
      partial: "all",
    });
    expect(names(out)).toEqual([["buy7"], ["buy1", "sell1"]]);
    expect(out[1].lotId).toBeUndefined();
  });

  it("adds the repeats too when asked to", () => {
    const out = planImport(rows, checks, {
      includeRepeats: true,
      partial: "newPart",
    });
    expect(names(out)).toEqual([["buy7"], ["buy1"], ["sell1"]]);
  });

  it("holds back a partial row that cannot be attached, whatever else", () => {
    const odd = [row([tx(), sale])];
    const c = checkRows(odd, [have(sale)]); // the sale is there, the purchase is new
    expect(
      planImport(odd, c, { includeRepeats: true, partial: "newPart" }),
    ).toEqual([]);
  });

  it("gives null for the lot when the matched purchase was typed in", () => {
    const c = checkRows([row([tx(), sale])], [have({ lotId: null })]);
    const out = planImport([row([tx(), sale])], c, {
      includeRepeats: false,
      partial: "newPart",
    });
    expect(out[0].lotId).toBeNull();
  });

  it("adds every row as it is without an answer from the check", () => {
    const out = planImport(rows, null, {
      includeRepeats: false,
      partial: "newPart",
    });
    expect(out).toHaveLength(3);
    expect(out[2].transactions).toHaveLength(2);
  });

  it("does not change the rows it is given", () => {
    const before = JSON.stringify(rows);
    planImport(rows, checks, { includeRepeats: false, partial: "newPart" });
    expect(JSON.stringify(rows)).toBe(before);
  });
});
