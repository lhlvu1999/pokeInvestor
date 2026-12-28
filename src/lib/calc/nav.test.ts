import { existsSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { NAV, placeOf, searchPages, TABS } from "./nav";

const all = NAV.flatMap((g) => g.items);

describe("the app's map", () => {
  it("lists each page once, and every one exists", () => {
    const hrefs = all.map((i) => i.href);
    expect(new Set(hrefs).size).toBe(hrefs.length);
    const missing = hrefs.filter((h) => !existsSync(join(process.cwd(), "src/app", h, "page.tsx")));
    expect(missing).toEqual([]);
  });

  it("gives every entry a description", () => {
    expect(all.filter((i) => i.description.trim().length < 10)).toEqual([]);
  });

  it("points each phone tab at a listed page", () => {
    for (const t of TABS) expect(all.some((i) => i.href === t.href)).toBe(true);
  });
});

describe("placeOf", () => {
  it("picks the most specific entry", () => {
    expect(placeOf("/")?.item.label).toBe("Home");
    expect(placeOf("/catalog/insights")?.item.label).toBe("Set trends");
    expect(placeOf("/catalog/sets/123")?.item.label).toBe("Sets");
    expect(placeOf("/crypto")?.item.label).toBe("Portfolio");
    expect(placeOf("/crypto/coin/solana")?.item.label).toBe("Research");
    expect(placeOf("/items/abc")?.item.label).toBe("Items");
  });

  it("sends pages without an entry to the one they belong to", () => {
    expect(placeOf("/transactions/new")?.item.href).toBe("/history");
    expect(placeOf("/import")?.item.href).toBe("/history");
    expect(placeOf("/stock-count")?.item.href).toBe("/items");
    expect(placeOf("/catalog/links")?.item.href).toBe("/items");
  });

  it("does not match on a shared beginning of a word", () => {
    expect(placeOf("/itemsx")).toBeNull();
    expect(placeOf("/login")).toBeNull();
  });
});

describe("searchPages", () => {
  it("finds a page by the start of any word in its name", () => {
    expect(searchPages("simu").map((p) => p.href)).toEqual(["/crypto/simulate"]);
    expect(searchPages("calendar").map((p) => p.href)).toEqual(["/catalog/calendar"]);
  });
  it("narrows by group, so the two transaction lists can be told apart", () => {
    expect(searchPages("crypto buys").map((p) => p.href)).toEqual(["/crypto/transactions"]);
    expect(searchPages("buys").map((p) => p.href).sort()).toEqual(["/crypto/transactions", "/history"]);
  });
  it("is empty for no match or nothing typed", () => {
    expect(searchPages("zzz")).toEqual([]);
    expect(searchPages("  ")).toEqual([]);
  });
});
