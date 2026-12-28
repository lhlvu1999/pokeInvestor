import { describe, expect, it } from "vitest";
import { activeProblem, problemUpdate } from "./price_problem";

describe("problemUpdate", () => {
  it("keeps eBay's own words for too few listings", () => {
    const msg =
      "Not enough comparable eBay listings to price this item. Try setting a custom eBay search query on the item.";
    expect(problemUpdate({ status: "no_data", message: msg })).toEqual({ kind: "set", note: msg });
  });
  it("keeps an error's message, and says something when there is none", () => {
    expect(problemUpdate({ status: "error", message: "  eBay returned 500  " })).toEqual({
      kind: "set",
      note: "eBay returned 500",
    });
    expect(problemUpdate({ status: "error" })).toEqual({ kind: "set", note: "The price could not be read." });
    expect(problemUpdate({ status: "no_data" })).toMatchObject({ kind: "set" });
  });
  it("explains a low-confidence estimate that was not kept", () => {
    const u = problemUpdate({ status: "skipped", confidence: "low", sampleSize: 3 });
    expect(u).toEqual({
      kind: "set",
      note: "The eBay estimate was too uncertain to keep: low confidence (3 matching listings). Set a price by hand, or give the item a better eBay search.",
    });
    expect(problemUpdate({ status: "skipped", sampleSize: 1 })).toMatchObject({
      note: expect.stringContaining("(1 matching listing)"),
    });
    expect(problemUpdate({ status: "skipped" })).toMatchObject({
      note: expect.stringContaining("too uncertain to keep."),
    });
  });
  it("records nothing for a saved, held or skipped-by-cooldown result", () => {
    for (const status of ["saved", "held", "cooldown"] as const) {
      expect(problemUpdate({ status, message: "whatever" })).toEqual({ kind: "none" });
    }
  });
  it("cuts a very long message", () => {
    const u = problemUpdate({ status: "error", message: "x".repeat(2000) });
    expect(u.kind === "set" && u.note.length).toBeLessThanOrEqual(300);
    expect(u.kind === "set" && u.note.endsWith("…")).toBe(true);
  });
});

describe("activeProblem", () => {
  const tried = new Date("2026-11-30T03:00:00Z");
  const before = new Date("2026-09-07T03:00:00Z");
  const after = new Date("2026-11-30T09:00:00Z");
  it("applies while the newest price is older than the failed attempt", () => {
    expect(activeProblem("too few", tried, before)).toEqual({ note: "too few", at: tried });
  });
  it("applies to an item with no price at all", () => {
    expect(activeProblem("too few", tried, null)).toEqual({ note: "too few", at: tried });
  });
  it("is moot once a price was stored after the attempt", () => {
    expect(activeProblem("too few", tried, after)).toBeNull();
    expect(activeProblem("too few", tried, tried)).toBeNull();
  });
  it("is null when nothing was recorded", () => {
    expect(activeProblem(null, tried, before)).toBeNull();
    expect(activeProblem("", tried, before)).toBeNull();
    expect(activeProblem("too few", null, before)).toBeNull();
    expect(activeProblem(undefined, undefined, before)).toBeNull();
  });
});
