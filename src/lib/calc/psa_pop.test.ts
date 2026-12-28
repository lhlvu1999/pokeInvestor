import { describe, expect, it } from "vitest";
import {
  parsePopulation,
  populationAge,
  populationChange,
  populationOf,
  populationText,
} from "./psa_pop";

describe("populationOf", () => {
  it("takes the total and the higher count from a cert", () => {
    expect(
      populationOf({ totalPopulation: 4212, populationHigher: 38 }),
    ).toEqual({
      total: 4212,
      higher: 38,
    });
  });
  it("keeps a total with no higher count", () => {
    expect(
      populationOf({ totalPopulation: 90, populationHigher: null }),
    ).toEqual({
      total: 90,
      higher: null,
    });
  });
  it("is null without a total", () => {
    expect(
      populationOf({ totalPopulation: null, populationHigher: 5 }),
    ).toBeNull();
  });
  it("keeps zero: a slab can be the only one graded at its grade", () => {
    expect(populationOf({ totalPopulation: 0, populationHigher: 0 })).toEqual({
      total: 0,
      higher: 0,
    });
  });
});

describe("parsePopulation", () => {
  it("accepts whole non-negative counts", () => {
    expect(parsePopulation({ total: 12, higher: 3 })).toEqual({
      total: 12,
      higher: 3,
    });
    expect(parsePopulation({ total: 12, higher: null })).toEqual({
      total: 12,
      higher: null,
    });
    expect(parsePopulation({ total: 12 })).toEqual({ total: 12, higher: null });
  });
  it("rejects anything that is not a population", () => {
    for (const bad of [
      null,
      undefined,
      "12",
      [],
      {},
      { total: -1, higher: 0 },
      { total: 1.5, higher: 0 },
      { total: "12", higher: 0 },
      { total: 12, higher: -3 },
      { total: 12, higher: "3" },
      { total: Number.NaN, higher: 0 },
      { total: Number.POSITIVE_INFINITY, higher: 0 },
      { total: 99_999_999, higher: 0 },
    ]) {
      expect(parsePopulation(bad)).toBeNull();
    }
  });
});

describe("populationText", () => {
  it("says none higher for a top-of-population slab", () => {
    expect(populationText({ total: 4212, higher: 0 })).toBe(
      "4,212 graded at this grade, none higher",
    );
  });
  it("says how many are higher", () => {
    expect(populationText({ total: 4212, higher: 1038 })).toBe(
      "4,212 graded at this grade, 1,038 higher",
    );
  });
  it("leaves the higher part out when PSA did not say", () => {
    expect(populationText({ total: 7, higher: null })).toBe(
      "7 graded at this grade",
    );
  });
});

describe("populationChange", () => {
  it("says up, down and unchanged", () => {
    expect(populationChange(4100, 4212)).toBe("up 112 since the last read");
    expect(populationChange(4212, 4200)).toBe("down 12 since the last read");
    expect(populationChange(4212, 4212)).toBe("unchanged since the last read");
  });
  it("has nothing to say for a first read", () => {
    expect(populationChange(null, 4212)).toBeNull();
  });
  it("groups thousands", () => {
    expect(populationChange(1000, 3500)).toBe("up 2,500 since the last read");
  });
});

describe("populationAge", () => {
  const now = new Date("2026-11-30T12:00:00Z");
  it("gives the age of the read", () => {
    expect(populationAge(new Date("2026-11-18T12:00:00Z"), now)).toBe(
      "read 12d ago",
    );
    expect(populationAge(new Date("2026-11-30T09:00:00Z"), now)).toBe(
      "read 3h ago",
    );
  });
  it("is empty when never read", () => {
    expect(populationAge(null, now)).toBe("");
  });
});
