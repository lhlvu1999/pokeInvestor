import { describe, expect, it } from "vitest";
import {
  GROUPS,
  GROUP_LABELS,
  cohorts,
  monthOf,
  parseGroup,
  returnsBy,
  type GroupedFlows,
  type ItemFlows,
} from "./cohorts";

const d = (iso: string) => new Date(iso);
const flows = (over: Partial<ItemFlows> = {}): ItemFlows => ({
  bought: [],
  sold: [],
  held: [],
  onTheWay: [],
  ...over,
});

describe("monthOf", () => {
  it("takes the UTC month", () => {
    expect(monthOf(d("2026-03-15T10:00:00Z"))).toBe("2026-03");
    // 23:30 UTC on the 31st is still March, whatever the local zone.
    expect(monthOf(d("2026-03-31T23:30:00Z"))).toBe("2026-03");
    expect(monthOf(d("2026-04-01T00:00:00Z"))).toBe("2026-04");
  });
});

describe("cohorts", () => {
  it("is empty with nothing bought", () => {
    const c = cohorts([]);
    expect(c.rows).toEqual([]);
    expect(c.total).toMatchObject({
      units: 0,
      invested: 0,
      gain: 0,
      gainPct: null,
    });
  });

  it("works out a month's gain from what came in, what is held and what it cost", () => {
    // January: 10 units for 1000. 4 sold for 800; 6 held, worth 900 today.
    const c = cohorts([
      flows({
        bought: [{ at: d("2026-01-10T00:00:00Z"), qty: 10, amount: 1000 }],
        sold: [{ boughtAt: d("2026-01-10T00:00:00Z"), qty: 4, proceeds: 800 }],
        held: [
          {
            boughtAt: d("2026-01-10T00:00:00Z"),
            qty: 6,
            value: 900,
            atCost: false,
          },
        ],
      }),
    ]);
    expect(c.rows).toHaveLength(1);
    const r = c.rows[0];
    expect(r).toMatchObject({
      key: "2026-01",
      label: "Jan 2026",
      units: 10,
      invested: 1000,
      soldUnits: 4,
      proceeds: 800,
      heldUnits: 6,
      heldValue: 900,
      gain: 700,
    });
    expect(r.gainPct).toBeCloseTo(0.7, 12);
    expect(r.soldShare).toBeCloseTo(0.4, 12);
  });

  it("counts units on the way at cost, flagged as at cost", () => {
    const c = cohorts([
      flows({
        bought: [{ at: d("2026-02-01T00:00:00Z"), qty: 2, amount: 500 }],
        onTheWay: [{ boughtAt: d("2026-02-01T00:00:00Z"), qty: 2, cost: 500 }],
      }),
    ]);
    expect(c.rows[0]).toMatchObject({
      heldUnits: 2,
      heldValue: 500,
      atCostValue: 500,
      gain: 0,
    });
  });

  it("flags held units that have no market price as at cost", () => {
    const c = cohorts([
      flows({
        bought: [{ at: d("2026-02-01T00:00:00Z"), qty: 2, amount: 300 }],
        held: [
          {
            boughtAt: d("2026-02-01T00:00:00Z"),
            qty: 2,
            value: 300,
            atCost: true,
          },
        ],
      }),
    ]);
    expect(c.rows[0].atCostValue).toBe(300);
  });

  it("puts each purchase in its own month and lists the newest month first", () => {
    const c = cohorts([
      flows({
        bought: [
          { at: d("2026-01-10T00:00:00Z"), qty: 1, amount: 100 },
          { at: d("2026-03-10T00:00:00Z"), qty: 1, amount: 100 },
          { at: d("2026-02-10T00:00:00Z"), qty: 1, amount: 100 },
        ],
      }),
    ]);
    expect(c.rows.map((r) => r.key)).toEqual(["2026-03", "2026-02", "2026-01"]);
  });

  it("merges several items into the same month", () => {
    const c = cohorts([
      flows({
        bought: [{ at: d("2026-01-02T00:00:00Z"), qty: 1, amount: 100 }],
        held: [
          {
            boughtAt: d("2026-01-02T00:00:00Z"),
            qty: 1,
            value: 150,
            atCost: false,
          },
        ],
      }),
      flows({
        bought: [{ at: d("2026-01-20T00:00:00Z"), qty: 3, amount: 300 }],
        held: [
          {
            boughtAt: d("2026-01-20T00:00:00Z"),
            qty: 3,
            value: 240,
            atCost: false,
          },
        ],
      }),
    ]);
    expect(c.rows).toHaveLength(1);
    expect(c.rows[0]).toMatchObject({
      units: 4,
      invested: 400,
      heldValue: 390,
      gain: -10,
    });
  });

  it("credits a sale to the month its units were bought, not the month they were sold", () => {
    const c = cohorts([
      flows({
        bought: [
          { at: d("2026-01-02T00:00:00Z"), qty: 1, amount: 100 },
          { at: d("2026-05-02T00:00:00Z"), qty: 1, amount: 100 },
        ],
        sold: [{ boughtAt: d("2026-01-02T00:00:00Z"), qty: 1, proceeds: 180 }],
        held: [
          {
            boughtAt: d("2026-05-02T00:00:00Z"),
            qty: 1,
            value: 90,
            atCost: false,
          },
        ],
      }),
    ]);
    const byMonth = Object.fromEntries(c.rows.map((r) => [r.key, r.gain]));
    expect(byMonth).toEqual({ "2026-01": 80, "2026-05": -10 });
  });

  it("gives a gain of nothing, and no percentage, for a month where nothing was paid", () => {
    const c = cohorts([
      flows({
        bought: [{ at: d("2026-01-02T00:00:00Z"), qty: 1, amount: 0 }],
        held: [
          {
            boughtAt: d("2026-01-02T00:00:00Z"),
            qty: 1,
            value: 50,
            atCost: false,
          },
        ],
      }),
    ]);
    expect(c.rows[0].gain).toBe(50);
    expect(c.rows[0].gainPct).toBeNull();
  });

  it("totals the months, so the gains add up", () => {
    const c = cohorts([
      flows({
        bought: [
          { at: d("2026-01-02T00:00:00Z"), qty: 2, amount: 200 },
          { at: d("2026-02-02T00:00:00Z"), qty: 2, amount: 400 },
        ],
        sold: [{ boughtAt: d("2026-01-02T00:00:00Z"), qty: 1, proceeds: 160 }],
        held: [
          {
            boughtAt: d("2026-01-02T00:00:00Z"),
            qty: 1,
            value: 120,
            atCost: false,
          },
          {
            boughtAt: d("2026-02-02T00:00:00Z"),
            qty: 2,
            value: 350,
            atCost: false,
          },
        ],
      }),
    ]);
    expect(c.total).toMatchObject({
      label: "All months",
      units: 4,
      invested: 600,
      soldUnits: 1,
      proceeds: 160,
      heldUnits: 3,
      heldValue: 470,
      gain: 30,
    });
    expect(c.rows.reduce((a, r) => a + r.gain, 0)).toBe(c.total.gain);
    expect(c.total.gainPct).toBeCloseTo(30 / 600, 12);
  });

  it("rounds money to whole minor units", () => {
    const c = cohorts([
      flows({
        bought: [{ at: d("2026-01-02T00:00:00Z"), qty: 3, amount: 100 }],
        sold: [
          { boughtAt: d("2026-01-02T00:00:00Z"), qty: 1, proceeds: 33.4 },
          { boughtAt: d("2026-01-02T00:00:00Z"), qty: 1, proceeds: 33.4 },
        ],
      }),
    ]);
    expect(c.rows[0].proceeds).toBe(67);
    expect(Number.isInteger(c.rows[0].gain)).toBe(true);
  });

  it("does not change what it is given", () => {
    const input = [
      flows({
        bought: [{ at: d("2026-01-02T00:00:00Z"), qty: 1, amount: 100 }],
        sold: [{ boughtAt: d("2026-01-02T00:00:00Z"), qty: 1, proceeds: 120 }],
      }),
    ];
    const before = JSON.stringify(input);
    cohorts(input);
    expect(JSON.stringify(input)).toBe(before);
  });
});

describe("returnsBy", () => {
  const grouped = (
    key: string,
    label: string,
    over: Partial<ItemFlows> = {},
  ): GroupedFlows => ({ key, label, ...flows(over) });

  it("is empty with nothing bought", () => {
    const g = returnsBy([]);
    expect(g.rows).toEqual([]);
    expect(g.total).toMatchObject({
      label: "Everything",
      invested: 0,
      gain: 0,
    });
  });

  it("puts all of an item's history in its own group, whenever it was bought", () => {
    const g = returnsBy([
      grouped("etb", "Elite Trainer Boxes", {
        bought: [
          { at: d("2026-01-02T00:00:00Z"), qty: 1, amount: 100 },
          { at: d("2026-06-02T00:00:00Z"), qty: 1, amount: 100 },
        ],
        sold: [{ boughtAt: d("2026-01-02T00:00:00Z"), qty: 1, proceeds: 150 }],
        held: [
          {
            boughtAt: d("2026-06-02T00:00:00Z"),
            qty: 1,
            value: 90,
            atCost: false,
          },
        ],
      }),
    ]);
    expect(g.rows).toHaveLength(1);
    expect(g.rows[0]).toMatchObject({
      key: "etb",
      label: "Elite Trainer Boxes",
      units: 2,
      invested: 200,
      proceeds: 150,
      heldValue: 90,
      gain: 40,
    });
  });

  it("merges items that share a group and lists the group with the most money put in first", () => {
    const buyOf = (amount: number) => ({
      bought: [{ at: d("2026-01-02T00:00:00Z"), qty: 1, amount }],
    });
    const g = returnsBy([
      grouped("box", "Booster boxes", buyOf(100)),
      grouped("case", "Cases", buyOf(900)),
      grouped("box", "Booster boxes", buyOf(250)),
    ]);
    expect(g.rows.map((r) => [r.key, r.invested])).toEqual([
      ["case", 900],
      ["box", 350],
    ]);
  });

  it("breaks ties on the money put in by label", () => {
    const buyOf = {
      bought: [{ at: d("2026-01-02T00:00:00Z"), qty: 1, amount: 100 }],
    };
    const g = returnsBy([
      grouped("b", "Beta", buyOf),
      grouped("a", "Alpha", buyOf),
    ]);
    expect(g.rows.map((r) => r.label)).toEqual(["Alpha", "Beta"]);
  });

  it("totals to the same figures as the months do", () => {
    const a = flows({
      bought: [
        { at: d("2026-01-02T00:00:00Z"), qty: 2, amount: 200 },
        { at: d("2026-02-02T00:00:00Z"), qty: 1, amount: 150 },
      ],
      sold: [{ boughtAt: d("2026-01-02T00:00:00Z"), qty: 1, proceeds: 180 }],
      held: [
        {
          boughtAt: d("2026-01-02T00:00:00Z"),
          qty: 1,
          value: 130,
          atCost: false,
        },
        {
          boughtAt: d("2026-02-02T00:00:00Z"),
          qty: 1,
          value: 100,
          atCost: true,
        },
      ],
    });
    const b = flows({
      bought: [{ at: d("2026-03-02T00:00:00Z"), qty: 1, amount: 400 }],
      onTheWay: [{ boughtAt: d("2026-03-02T00:00:00Z"), qty: 1, cost: 400 }],
    });
    const byMonth = cohorts([a, b]).total;
    const byKind = returnsBy([
      { ...a, key: "x", label: "X" },
      { ...b, key: "y", label: "Y" },
    ]).total;
    expect({ ...byKind, key: "", label: "" }).toEqual({
      ...byMonth,
      key: "",
      label: "",
    });
  });
});

describe("parseGroup", () => {
  it("reads the group a value names and falls back to months", () => {
    expect(parseGroup("kind")).toBe("kind");
    expect(parseGroup("set")).toBe("set");
    expect(parseGroup("month")).toBe("month");
    expect(parseGroup(["set", "kind"])).toBe("set");
    expect(parseGroup("nope")).toBe("month");
    expect(parseGroup(undefined)).toBe("month");
    expect(parseGroup("")).toBe("month");
  });

  it("names every group", () => {
    for (const g of GROUPS) expect(GROUP_LABELS[g].length).toBeGreaterThan(0);
  });
});
