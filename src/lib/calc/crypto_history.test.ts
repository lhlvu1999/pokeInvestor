import { describe, expect, it } from "vitest";
import { fromRows, isFresh, keepFrom, RefreshBudget, savedAgo, toRows, HISTORY_FRESH_MS } from "./crypto_history";

const DAY = 86_400_000;
const T0 = Date.parse("2026-12-01T00:00:00Z");

describe("toRows / fromRows", () => {
  it("keeps one row per UTC day, the latest reading winning, oldest first", () => {
    const rows = toRows([
      { t: T0 + DAY + 3_600_000, price: 12 },
      { t: T0, price: 10 },
      { t: T0 + DAY, price: 11 },
    ]);
    expect(rows).toEqual([
      { day: "2026-12-01", price: 10 },
      { day: "2026-12-02", price: 12 },
    ]);
  });

  it("drops zero, negative and non-finite prices", () => {
    expect(toRows([{ t: T0, price: 0 }, { t: T0 + DAY, price: -1 }, { t: T0 + 2 * DAY, price: NaN }, { t: T0 + 3 * DAY, price: 5 }])).toEqual([{ day: "2026-12-04", price: 5 }]);
  });

  it("round-trips to midnight points", () => {
    const pts = fromRows([{ day: "2026-12-02", price: 12 }, { day: "2026-12-01", price: 10 }]);
    expect(pts).toEqual([{ t: T0, price: 10 }, { t: T0 + DAY, price: 12 }]);
  });

  it("ignores bad rows when reading back", () => {
    expect(fromRows([{ day: "nonsense", price: 1 }, { day: "2026-12-01", price: 0 }])).toEqual([]);
  });
});

describe("isFresh", () => {
  const now = Date.parse("2026-12-28T12:00:00Z");
  it("is fresh inside the window and stale outside or when never fetched", () => {
    expect(isFresh(new Date(now - 60_000), now)).toBe(true);
    expect(isFresh(new Date(now - HISTORY_FRESH_MS - 1), now)).toBe(false);
    expect(isFresh(null, now)).toBe(false);
  });
});

describe("keepFrom", () => {
  it("is a little over a year back", () => {
    expect(keepFrom(Date.parse("2026-12-28T12:00:00Z"))).toBe("2025-12-23");
  });
});

describe("RefreshBudget", () => {
  it("allows up to the limit in a window, then again after it passes", () => {
    const b = new RefreshBudget(2, 1000);
    expect([b.take(0), b.take(10), b.take(20)]).toEqual([true, true, false]);
    expect(b.take(1100)).toBe(true);
  });
});

describe("savedAgo", () => {
  const now = Date.parse("2026-12-28T12:00:00Z");
  it("reads naturally", () => {
    expect(savedAgo(new Date(now - 60_000), now)).toBe("1 minute ago");
    expect(savedAgo(new Date(now - 5 * 3_600_000), now)).toBe("5 hours ago");
    expect(savedAgo(new Date(now - 3 * DAY), now)).toBe("3 days ago");
    expect(savedAgo(new Date(now + 5000), now)).toBe("0 minutes ago");
  });
});
