import { describe, expect, it } from "vitest";
import { inDayRange, isDayKey, localDayOf } from "./history_filter";

// Built from local parts so the tests do not depend on the machine's time zone.
const at = (y: number, m: number, d: number, h = 12, min = 0) =>
  new Date(y, m - 1, d, h, min).toISOString();

describe("isDayKey", () => {
  it("accepts a real calendar day", () => {
    expect(isDayKey("2026-02-28")).toBe(true);
    expect(isDayKey("2024-02-29")).toBe(true);
  });
  it("rejects what is not one", () => {
    expect(isDayKey("2026-02-30")).toBe(false);
    expect(isDayKey("2026-13-01")).toBe(false);
    expect(isDayKey("2025-02-29")).toBe(false);
    expect(isDayKey("2026-2-3")).toBe(false);
    expect(isDayKey("")).toBe(false);
    expect(isDayKey(null)).toBe(false);
    expect(isDayKey(20260101)).toBe(false);
  });
});

describe("localDayOf", () => {
  it("is the day on the viewer's calendar, whatever the time", () => {
    expect(localDayOf(at(2026, 3, 5, 0, 5))).toBe("2026-03-05");
    expect(localDayOf(at(2026, 3, 5, 23, 55))).toBe("2026-03-05");
  });
  it("pads months and days", () => {
    expect(localDayOf(at(2026, 1, 2))).toBe("2026-01-02");
  });
});

describe("inDayRange", () => {
  it("includes both ends of the range", () => {
    expect(inDayRange(at(2026, 3, 5, 0, 1), "2026-03-05", "2026-03-10")).toBe(
      true,
    );
    expect(
      inDayRange(at(2026, 3, 10, 23, 59), "2026-03-05", "2026-03-10"),
    ).toBe(true);
  });
  it("leaves out the days either side", () => {
    expect(inDayRange(at(2026, 3, 4, 23, 59), "2026-03-05", "2026-03-10")).toBe(
      false,
    );
    expect(inDayRange(at(2026, 3, 11, 0, 1), "2026-03-05", "2026-03-10")).toBe(
      false,
    );
  });
  it("is open at an end that is missing or not a day", () => {
    expect(inDayRange(at(2020, 1, 1), null, "2026-03-10")).toBe(true);
    expect(inDayRange(at(2030, 1, 1), "2026-03-05", null)).toBe(true);
    expect(inDayRange(at(2030, 1, 1), "nonsense", "also nonsense")).toBe(true);
    expect(inDayRange(at(2030, 1, 1), null, null)).toBe(true);
  });
  it("holds nothing when the range runs backwards", () => {
    expect(inDayRange(at(2026, 3, 7), "2026-03-10", "2026-03-05")).toBe(false);
  });
  it("works for a single day", () => {
    expect(inDayRange(at(2026, 3, 7), "2026-03-07", "2026-03-07")).toBe(true);
    expect(inDayRange(at(2026, 3, 8), "2026-03-07", "2026-03-07")).toBe(false);
  });
});
