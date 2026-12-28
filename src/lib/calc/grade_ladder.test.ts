import { describe, expect, it } from "vitest";
import { buildLadder, ladderNotes, ratioText } from "./grade_ladder";
import type { ParsedPrice } from "./snkrdunk";

const ask = (dollars: number): ParsedPrice => ({
  kind: "price",
  minor: Math.round(dollars * 100),
  currency: "USD",
});
const none: ParsedPrice = { kind: "none" };
const page = (entries: Array<[string, ParsedPrice]>) => new Map(entries);

describe("buildLadder", () => {
  const prices = page([
    ["PSA 9", ask(48)],
    ["PSA 10", ask(115)],
    ["PSA 8 or under", none],
    ["BGS 9.5", ask(70)],
    ["Some Future Grade", ask(5)],
  ]);

  it("lists the grades the page has, in the app's order, and nothing else", () => {
    expect(buildLadder(prices, "psa_10").map((r) => r.label)).toEqual([
      "PSA 10",
      "PSA 9",
      "PSA 8 or under",
      "BGS 9.5",
    ]);
  });
  it("marks the grade the slab is linked at", () => {
    const rows = buildLadder(prices, "psa_9");
    expect(rows.filter((r) => r.yours).map((r) => r.key)).toEqual(["psa_9"]);
  });
  it("reads asks as cents and out of stock as no price", () => {
    const rows = buildLadder(prices, null);
    expect(rows[0]).toMatchObject({
      key: "psa_10",
      state: "ask",
      cents: 11500,
    });
    expect(rows[2]).toMatchObject({
      key: "psa_8_below",
      state: "none",
      cents: null,
    });
    expect(rows.some((r) => r.yours)).toBe(false);
  });
  it("keeps a price it cannot read as unknown", () => {
    const rows = buildLadder(
      page([["PSA 10", { kind: "unknown", text: "¥1,000" }]]),
      "psa_10",
    );
    expect(rows[0]).toMatchObject({ state: "unknown", cents: null });
  });
  it("is empty for a page with none of the grades", () => {
    expect(buildLadder(page([]), "psa_10")).toEqual([]);
  });
});

describe("ratioText", () => {
  it("shows one decimal under ten and none above", () => {
    expect(ratioText(2.396)).toBe("2.4×");
    expect(ratioText(1)).toBe("1.0×");
    expect(ratioText(12.6)).toBe("13×");
  });
});

describe("ladderNotes", () => {
  const notesFor = (entries: Array<[string, ParsedPrice]>, grade: string) =>
    ladderNotes(buildLadder(page(entries), grade));

  it("says how far a PSA 10 asks above the PSA 9", () => {
    const notes = notesFor(
      [
        ["PSA 10", ask(115)],
        ["PSA 9", ask(48)],
      ],
      "psa_10",
    );
    expect(notes).toEqual([
      { kind: "step", text: "PSA 10 asks 2.4× the PSA 9 ask." },
    ]);
  });
  it("says both steps for a grade in the middle", () => {
    const notes = notesFor(
      [
        ["PSA 10", ask(120)],
        ["PSA 9", ask(40)],
        ["PSA 8 or under", ask(20)],
      ],
      "psa_9",
    );
    expect(notes.map((n) => n.text)).toEqual([
      "PSA 9 asks 2.0× the PSA 8 or under ask.",
      "PSA 10 asks 3.0× this grade's ask.",
    ]);
  });
  it("skips a neighbour with no ask and compares with the next one down", () => {
    const notes = notesFor(
      [
        ["PSA 10", ask(100)],
        ["PSA 9", none],
        ["PSA 8 or under", ask(25)],
      ],
      "psa_10",
    );
    expect(notes).toEqual([
      { kind: "step", text: "PSA 10 asks 4.0× the PSA 8 or under ask." },
    ]);
  });
  it("flags a PSA 10 that asks less than the PSA 9", () => {
    const notes = notesFor(
      [
        ["PSA 10", ask(30)],
        ["PSA 9", ask(48)],
      ],
      "psa_10",
    );
    expect(notes).toHaveLength(1);
    expect(notes[0].kind).toBe("inverted");
    expect(notes[0].text).toContain("PSA 10 ask is below the PSA 9 ask");
  });
  it("flags it from the lower grade's side too", () => {
    const notes = notesFor(
      [
        ["PSA 10", ask(30)],
        ["PSA 9", ask(48)],
      ],
      "psa_9",
    );
    expect(notes).toHaveLength(1);
    expect(notes[0].kind).toBe("inverted");
  });
  it("treats equal asks as a step of 1.0×, not as inverted", () => {
    const notes = notesFor(
      [
        ["PSA 10", ask(50)],
        ["PSA 9", ask(50)],
      ],
      "psa_10",
    );
    expect(notes).toEqual([
      { kind: "step", text: "PSA 10 asks 1.0× the PSA 9 ask." },
    ]);
  });
  it("compares a slab only with its own grading company", () => {
    const notes = notesFor(
      [
        ["BGS 9.5", ask(70)],
        ["PSA 10", ask(30)],
        ["PSA 9", ask(48)],
      ],
      "bgs_9_5",
    );
    expect(notes).toEqual([]);
  });
  it("says so when nobody is selling the slab's grade", () => {
    const notes = notesFor(
      [
        ["PSA 10", none],
        ["PSA 9", ask(48)],
      ],
      "psa_10",
    );
    expect(notes).toEqual([
      {
        kind: "missing",
        text: "Nobody is selling PSA 10 right now, so there is no ask to price this slab from.",
      },
    ]);
  });
  it("says so when the slab's price cannot be read", () => {
    const notes = notesFor(
      [["PSA 10", { kind: "unknown", text: "?" }]],
      "psa_10",
    );
    expect(notes[0].kind).toBe("missing");
  });
  it("has nothing to say when the page does not list the slab's grade", () => {
    expect(notesFor([["PSA 9", ask(48)]], "psa_10")).toEqual([]);
  });
  it("has nothing to say for a grade alone in its company", () => {
    expect(
      notesFor([["Other Graded", ask(10)]], "other_grading_company"),
    ).toEqual([]);
  });
});
