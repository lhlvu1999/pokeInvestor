import { describe, expect, it } from "vitest";
import { flip, isDir, sortRows } from "./crypto_sort";

const rows = [
  { n: "b", v: 2 },
  { n: "a", v: null },
  { n: "c", v: 10 },
  { n: "d", v: 2 },
];

describe("sortRows", () => {
  it("sorts numbers both ways", () => {
    expect(sortRows(rows, (r) => r.v, "asc").map((r) => r.n)).toEqual(["b", "d", "c", "a"]);
    expect(sortRows(rows, (r) => r.v, "desc").map((r) => r.n)).toEqual(["c", "b", "d", "a"]);
  });

  it("puts missing values last in either direction", () => {
    expect(sortRows(rows, (r) => r.v, "asc").at(-1)?.n).toBe("a");
    expect(sortRows(rows, (r) => r.v, "desc").at(-1)?.n).toBe("a");
    expect(sortRows([{ v: NaN }, { v: 1 }], (r) => r.v, "asc").map((r) => r.v)).toEqual([1, NaN]);
  });

  it("keeps ties in their original order", () => {
    expect(sortRows(rows, (r) => r.v, "desc").filter((r) => r.v === 2).map((r) => r.n)).toEqual(["b", "d"]);
  });

  it("sorts text without regard to case", () => {
    const names = [{ n: "bitcoin" }, { n: "Cardano" }, { n: "Aave" }];
    expect(sortRows(names, (r) => r.n, "asc").map((r) => r.n)).toEqual(["Aave", "bitcoin", "Cardano"]);
    expect(sortRows(names, (r) => r.n, "desc").map((r) => r.n)).toEqual(["Cardano", "bitcoin", "Aave"]);
  });

  it("does not change the input", () => {
    const copy = [...rows];
    sortRows(rows, (r) => r.v, "asc");
    expect(rows).toEqual(copy);
  });
});

describe("dir helpers", () => {
  it("flips and validates", () => {
    expect(flip("asc")).toBe("desc");
    expect(isDir("desc")).toBe(true);
    expect(isDir("up")).toBe(false);
  });
});
