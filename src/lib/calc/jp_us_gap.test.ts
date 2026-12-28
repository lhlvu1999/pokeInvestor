import { describe, expect, it } from "vitest";
import {
  MAX_AGE_DAYS,
  gapRow,
  gapRows,
  gapSentence,
  gapText,
  summarize,
  usSearchName,
  verdictOf,
  type GapInput,
} from "./jp_us_gap";

const NOW = new Date("2026-11-30T12:00:00Z");
const DAY = 86_400_000;
const ago = (days: number) => new Date(NOW.getTime() - days * DAY);

const input = (over: Partial<GapInput> = {}): GapInput => ({
  kind: "item",
  itemId: "i1",
  name: "slab psa 10 Charizard ex 201 JP",
  held: 1,
  jp: { cents: 1_000_000, currency: "VND", at: ago(1) },
  us: {
    cents: 1_300_000,
    currency: "VND",
    at: ago(2),
    confidence: "high",
    sampleSize: 12,
    totalMatching: 40,
    query: "Pokemon psa 10 Charizard ex 201 jp",
  },
  ...over,
});
const us = (over: Partial<NonNullable<GapInput["us"]>> = {}) => ({
  ...(input().us as NonNullable<GapInput["us"]>),
  ...over,
});

describe("gapRow", () => {
  it("is the US ask over the Japan ask, minus one", () => {
    const r = gapRow(input(), NOW);
    expect(r.status).toBe("compared");
    expect(r.gap).toBeCloseTo(0.3);
    expect(r.verdict).toBe("jp_cheaper");
  });

  it("is negative when the US ask is the lower one", () => {
    const r = gapRow(input({ us: us({ cents: 800_000 }) }), NOW);
    expect(r.gap).toBeCloseTo(-0.2);
    expect(r.verdict).toBe("us_cheaper");
  });

  it("calls anything within 5% either way similar", () => {
    expect(verdictOf(0.05)).toBe("similar");
    expect(verdictOf(-0.05)).toBe("similar");
    expect(verdictOf(0.0501)).toBe("jp_cheaper");
    expect(verdictOf(-0.0501)).toBe("us_cheaper");
  });

  it("shows but does not count a weak US match", () => {
    const r = gapRow(input({ us: us({ confidence: "low" }) }), NOW);
    expect(r.status).toBe("weak");
    expect(r.gap).toBeCloseTo(0.3); // shown
  });

  it("says what is missing", () => {
    expect(gapRow(input({ jp: null }), NOW)).toMatchObject({
      status: "no_jp",
      gap: null,
      verdict: null,
    });
    expect(gapRow(input({ us: null }), NOW)).toMatchObject({
      status: "no_us",
      gap: null,
    });
    expect(
      gapRow(input({ jp: { cents: 0, currency: "VND", at: ago(1) } }), NOW)
        .status,
    ).toBe("no_jp");
    expect(gapRow(input({ us: us({ cents: 0 }) }), NOW).status).toBe("no_us");
  });

  it("does not compare different currencies", () => {
    expect(gapRow(input({ us: us({ currency: "USD" }) }), NOW)).toMatchObject({
      status: "mismatch",
      gap: null,
    });
  });

  it("does not compare a price that is too old, on either side", () => {
    const old = ago(MAX_AGE_DAYS + 1);
    expect(gapRow(input({ us: us({ at: old }) }), NOW).status).toBe("stale");
    expect(
      gapRow(input({ jp: { cents: 1_000_000, currency: "VND", at: old } }), NOW)
        .status,
    ).toBe("stale");
    const edge = ago(MAX_AGE_DAYS);
    expect(gapRow(input({ us: us({ at: edge }) }), NOW).status).toBe(
      "compared",
    );
  });
});

describe("gapRows ordering", () => {
  it("puts compared cards first, widest gap at the top, then the rest", () => {
    const rows = gapRows(
      [
        input({ itemId: "none", name: "A none", us: null }),
        input({
          itemId: "small",
          name: "B small",
          us: us({ cents: 1_100_000 }),
        }),
        input({
          itemId: "weak",
          name: "C weak",
          us: us({ confidence: "low" }),
        }),
        input({ itemId: "wide", name: "D wide", us: us({ cents: 1_900_000 }) }),
        input({ itemId: "neg", name: "E neg", us: us({ cents: 700_000 }) }),
        input({ itemId: "nojp", name: "F nojp", jp: null }),
      ],
      NOW,
    );
    expect(rows.map((r) => r.itemId)).toEqual([
      "wide",
      "small",
      "neg",
      "weak",
      "none",
      "nojp",
    ]);
  });

  it("breaks ties by what you hold, then by name", () => {
    const rows = gapRows(
      [
        input({ itemId: "b", name: "B", held: 0, us: null }),
        input({ itemId: "a", name: "A", held: 0, us: null }),
        input({ itemId: "h", name: "Z", held: 2, us: null }),
      ],
      NOW,
    );
    expect(rows.map((r) => r.itemId)).toEqual(["h", "a", "b"]);
  });
});

describe("summarize", () => {
  const rows = gapRows(
    [
      input({ itemId: "1", us: us({ cents: 1_400_000 }) }), // +40
      input({ itemId: "2", us: us({ cents: 1_200_000 }) }), // +20
      input({ itemId: "3", us: us({ cents: 900_000 }) }), // -10
      input({ itemId: "4", us: us({ cents: 1_020_000 }) }), // +2 similar
      input({ itemId: "5", us: us({ confidence: "low" }) }), // weak
      input({ itemId: "6", us: null }), // no us
      input({ itemId: "7", us: us({ at: ago(30) }) }), // stale
      input({ itemId: "8", jp: null }), // no jp
    ],
    NOW,
  );

  it("counts only trustworthy comparisons, and takes the middle gap", () => {
    const s = summarize(rows);
    expect(s).toMatchObject({
      compared: 4,
      jpCheaper: 2,
      usCheaper: 1,
      similar: 1,
      weak: 1,
      needLookup: 2, // the one with no US price, and the stale one
    });
    // gaps sorted: -0.10, 0.02, 0.20, 0.40 -> middle two average 0.11
    expect(s.median).toBeCloseTo(0.11);
  });

  it("has no median with nothing compared, and an odd count takes the middle one", () => {
    expect(summarize([]).median).toBeNull();
    expect(summarize(rows.filter((r) => r.itemId === "6")).median).toBeNull();
    const three = gapRows(
      [
        input({ itemId: "1", us: us({ cents: 1_400_000 }) }),
        input({ itemId: "2", us: us({ cents: 1_200_000 }) }),
        input({ itemId: "3", us: us({ cents: 900_000 }) }),
      ],
      NOW,
    );
    expect(summarize(three).median).toBeCloseTo(0.2);
  });
});

describe("wording", () => {
  it("writes the gap as a signed percent", () => {
    expect(gapText(0.32)).toBe("+32%");
    expect(gapText(-0.121)).toBe("−12%");
    expect(gapText(0.001)).toBe("0%");
  });
  it("says it in a sentence", () => {
    expect(gapSentence(0.32)).toBe("US 32% above Japan");
    expect(gapSentence(-0.12)).toBe("US 12% below Japan");
    expect(gapSentence(0.03)).toBe("about the same");
    expect(gapSentence(-0.05)).toBe("about the same");
  });
});

describe("usSearchName", () => {
  it("leaves a name that already says who graded it", () => {
    expect(usSearchName("slab psa 10 Charizard ex 201 JP", "psa_10")).toBe(
      "slab psa 10 Charizard ex 201 JP",
    );
    expect(usSearchName("Charizard ex 201 PSA10", "psa_9")).toBe("Charizard ex 201 PSA10");
    expect(usSearchName("Umbreon BGS 9.5", null)).toBe("Umbreon BGS 9.5");
  });

  it("adds the grade SNKRDUNK is being asked about when the name lacks one", () => {
    expect(usSearchName("Charizard ex 201", "psa_10")).toBe("Charizard ex 201 PSA 10");
    expect(usSearchName("  Charizard ex 201 ", "psa_9")).toBe("Charizard ex 201 PSA 9");
    expect(usSearchName("Umbreon VMAX", "bgs_10_black")).toBe("Umbreon VMAX BGS 10 Black Label");
    expect(usSearchName("Umbreon VMAX", "bgs_9_5")).toBe("Umbreon VMAX BGS 9.5");
  });

  it("uses the name as it is when the grade is a range or unknown", () => {
    expect(usSearchName("Pikachu", "psa_8_below")).toBe("Pikachu");
    expect(usSearchName("Pikachu", "other_grading_company")).toBe("Pikachu");
    expect(usSearchName("Pikachu", null)).toBe("Pikachu");
    expect(usSearchName("Pikachu", "nonsense")).toBe("Pikachu");
  });
});
