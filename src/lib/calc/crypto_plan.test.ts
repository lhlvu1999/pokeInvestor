import { describe, expect, it } from "vitest";
import { cleanNote, horizonLabel, isHorizon, NOTE_MAX, reviewStatus, reviewText } from "./crypto_plan";

describe("reviewStatus", () => {
  const today = "2026-12-28";
  it("buckets by how far away the date is", () => {
    expect(reviewStatus("2026-12-20", today)).toEqual({ kind: "overdue", days: -8 });
    expect(reviewStatus("2026-12-28", today)).toEqual({ kind: "soon", days: 0 });
    expect(reviewStatus("2027-01-04", today)).toEqual({ kind: "soon", days: 7 });
    expect(reviewStatus("2027-01-05", today)).toEqual({ kind: "later", days: 8 });
  });
  it("is null with no usable date", () => {
    expect(reviewStatus(null, today)).toBeNull();
    expect(reviewStatus("not a date", today)).toBeNull();
  });
  it("counts across a month and year end", () => {
    expect(reviewStatus("2027-03-01", "2026-12-28")?.days).toBe(63);
  });
});

describe("reviewText", () => {
  it("reads naturally", () => {
    expect(reviewText(null)).toBe("No review date");
    expect(reviewText({ kind: "overdue", days: -1 })).toBe("Review overdue by 1 day");
    expect(reviewText({ kind: "overdue", days: -8 })).toBe("Review overdue by 8 days");
    expect(reviewText({ kind: "soon", days: 0 })).toBe("Review today");
    expect(reviewText({ kind: "soon", days: 1 })).toBe("Review in 1 day");
    expect(reviewText({ kind: "later", days: 30 })).toBe("Review in 30 days");
  });
});

describe("horizons and notes", () => {
  it("knows the three horizons", () => {
    expect(isHorizon("mid")).toBe(true);
    expect(isHorizon("forever")).toBe(false);
    expect(horizonLabel("long")).toBe("Long term");
  });
  it("trims and caps notes", () => {
    expect(cleanNote("  hello\r\nworld  ")).toBe("hello\nworld");
    expect(cleanNote("x".repeat(NOTE_MAX + 50))).toHaveLength(NOTE_MAX);
    expect(cleanNote("   ")).toBe("");
  });
});
