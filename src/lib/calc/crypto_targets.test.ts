import { describe, expect, it } from "vitest";
import { allocationDrift, BAND_PTS, checkSum, parsePercent } from "./crypto_targets";

const held = (id: string, dollars: number) => ({ id, symbol: id.toUpperCase(), name: id, valueCents: dollars * 100 });
const targets = (o: Record<string, number>) =>
  new Map(Object.entries(o).map(([id, pct]) => [id, { pct, symbol: id.toUpperCase(), name: id }]));

describe("allocationDrift", () => {
  it("compares today's shares with the targets and says what would close the gap", () => {
    const r = allocationDrift([held("btc", 7000), held("eth", 3000)], targets({ btc: 50, eth: 50 }));
    const btc = r.rows.find((x) => x.id === "btc")!;
    const eth = r.rows.find((x) => x.id === "eth")!;
    expect(btc.currentPct).toBeCloseTo(70);
    expect(btc.driftPts).toBeCloseTo(20);
    expect(btc.status).toBe("over");
    expect(btc.deltaCents).toBeCloseTo(-2000 * 100); // sell $2,000
    expect(eth.status).toBe("under");
    expect(eth.deltaCents).toBeCloseTo(2000 * 100); // buy $2,000
    expect(r.totalCents).toBe(1_000_000);
  });

  it("treats a coin exactly at the edge of the band as on target, and just past it as off", () => {
    const edge = allocationDrift([held("a", 5500), held("b", 4500)], targets({ a: 50, b: 50 }));
    expect(edge.rows.map((x) => x.status)).toEqual(["on", "on"]);
    const past = allocationDrift([held("a", 5501), held("b", 4499)], targets({ a: 50, b: 50 }));
    expect(past.rows.map((x) => x.status).sort()).toEqual(["over", "under"]);
  });

  it("calls a coin within the band on target", () => {
    const r = allocationDrift([held("a", 5500), held("b", 4500)], targets({ a: 50, b: 50 }));
    expect(r.rows.every((x) => x.status === "on")).toBe(true);
    expect(BAND_PTS).toBe(5);
  });

  it("includes a coin you target but do not hold, as a full gap", () => {
    const r = allocationDrift([held("btc", 1000)], targets({ btc: 80, sol: 20 }));
    const sol = r.rows.find((x) => x.id === "sol")!;
    expect(sol.currentPct).toBe(0);
    expect(sol.status).toBe("under");
    expect(sol.deltaCents).toBeCloseTo(200 * 100);
  });

  it("shows a held coin with no target, without any drift or trade", () => {
    const r = allocationDrift([held("btc", 600), held("doge", 400)], targets({ btc: 100 }));
    const doge = r.rows.find((x) => x.id === "doge")!;
    expect(doge.targetPct).toBeNull();
    expect(doge.driftPts).toBeNull();
    expect(doge.status).toBeNull();
    expect(doge.deltaCents).toBeNull();
    expect(doge.currentPct).toBeCloseTo(40);
  });

  it("puts coins with targets first, biggest target first", () => {
    const r = allocationDrift([held("z", 100), held("a", 100), held("b", 100)], targets({ a: 20, b: 60 }));
    expect(r.rows.map((x) => x.id)).toEqual(["b", "a", "z"]);
  });

  it("reports the target total and what is left unassigned", () => {
    const r = allocationDrift([held("a", 100)], targets({ a: 60, b: 15 }));
    expect(r.targetSum).toBe(75);
    expect(r.unassignedPct).toBe(25);
    expect(allocationDrift([], targets({ a: 100 })).unassignedPct).toBe(0);
  });

  it("has no gap amounts when nothing is held yet", () => {
    const r = allocationDrift([], targets({ a: 100 }));
    expect(r.totalCents).toBe(0);
    expect(r.rows[0].currentPct).toBe(0);
    expect(r.rows[0].deltaCents).toBeNull();
  });

  it("ignores unpriced or empty holdings in the total", () => {
    const r = allocationDrift([held("a", 100), { id: "b", symbol: "B", name: "b", valueCents: 0 }], targets({}));
    expect(r.totalCents).toBe(10_000);
    expect(r.rows.find((x) => x.id === "b")!.currentPct).toBe(0);
  });
});

describe("parsePercent", () => {
  it("accepts plain numbers and a trailing %", () => {
    expect(parsePercent("25")).toBe(25);
    expect(parsePercent(" 12.5% ")).toBe(12.5);
    expect(parsePercent("12,5")).toBe(12.5);
    expect(parsePercent("100")).toBe(100);
  });
  it("rejects zero, over 100 and non-numbers with a message", () => {
    expect(typeof parsePercent("0")).toBe("string");
    expect(typeof parsePercent("101")).toBe("string");
    expect(typeof parsePercent("-5")).toBe("string");
    expect(typeof parsePercent("abc")).toBe("string");
    expect(typeof parsePercent("")).toBe("string");
    expect(typeof parsePercent("1e2")).toBe("string");
  });
});

describe("checkSum", () => {
  it("allows up to exactly 100", () => {
    expect(checkSum([60, 30], 10)).toBeNull();
    expect(checkSum([33.3, 33.3], 33.4)).toBeNull();
  });
  it("refuses more than 100 and says the total", () => {
    expect(checkSum([60, 30], 15)).toBe("Your targets would add up to 105%, over 100%. Lower another target first.");
  });
});
