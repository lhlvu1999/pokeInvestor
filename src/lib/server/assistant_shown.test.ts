import { describe, expect, it } from "vitest";
import { recentlyShown, rememberShown } from "./assistant_shown";

describe("figures a page showed", () => {
  it("come back for the same page and settings, in any order, and for no other", () => {
    rememberShown("simulate", "coin=bitcoin&amount=5", "A", 0);
    expect(recentlyShown("simulate", "amount=5&coin=bitcoin", 1)).toBe("A");
    expect(recentlyShown("simulate", "amount=6&coin=bitcoin", 1)).toBeNull();
    expect(recentlyShown("coin", "amount=5&coin=bitcoin", 1)).toBeNull();
  });
  it("are replaced when the page is drawn again, and dropped after an hour", () => {
    rememberShown("coin", "id=x", "old", 0);
    rememberShown("coin", "id=x", "new", 1000);
    expect(recentlyShown("coin", "id=x", 2000)).toBe("new");
    expect(recentlyShown("coin", "id=x", 1000 + 60 * 60_000)).toBeNull();
  });
  it("do not pile up: the oldest go first", () => {
    for (let i = 0; i < 60; i++) rememberShown("compare", `coins=${i}`, String(i), 0);
    expect(recentlyShown("compare", "coins=59", 1)).toBe("59");
    expect(recentlyShown("compare", "coins=20", 1)).toBe("20");
    expect(recentlyShown("compare", "coins=19", 1)).toBeNull();
  });
});
