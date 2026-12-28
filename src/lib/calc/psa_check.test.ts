import { describe, expect, it } from "vitest";
import type { PsaCert } from "./psa";
import {
  checkSlab,
  gradeInName,
  normalizeNumber,
  numbersInName,
  type CheckItem,
} from "./psa_check";

const cert = (over: Partial<PsaCert> = {}): PsaCert => ({
  certNumber: "12345678",
  year: "2023",
  brand: "POKEMON JAPANESE SV3-RAGING SURF",
  category: "TCG Cards",
  subject: "CHARIZARD EX",
  cardNumber: "134",
  variety: null,
  cardGrade: "GEM MT 10",
  gradeDescription: "GEM-MT",
  labelType: null,
  itemStatus: null,
  totalPopulation: null,
  populationHigher: null,
  ...over,
});
const item = (over: Partial<CheckItem> = {}): CheckItem => ({
  name: "slab psa 10 Charizard ex 134/108 jp",
  cardNumber: null,
  snkrdunkGrade: "psa_10",
  ...over,
});
const kinds = (r: ReturnType<typeof checkSlab>) =>
  r.findings.map((f) => `${f.level}:${f.kind}`);

describe("gradeInName", () => {
  it("reads the grader and grade, with or without a space", () => {
    expect(gradeInName("slab psa 10 Charizard")).toEqual({
      grader: "psa",
      grade: "10",
    });
    expect(gradeInName("slab psa10 pikachu VMax 265/S-P jp")).toEqual({
      grader: "psa",
      grade: "10",
    });
    expect(gradeInName("Umbreon BGS 9.5")).toEqual({
      grader: "bgs",
      grade: "9.5",
    });
    expect(gradeInName("Charizard 4/102 Base Set")).toBeNull();
  });
});

describe("card numbers", () => {
  it("makes numbers comparable", () => {
    expect(normalizeNumber("201/165")).toBe("201");
    expect(normalizeNumber("044")).toBe("44");
    expect(normalizeNumber("SWSH050")).toBe("SWSH50");
    expect(normalizeNumber(" swsh 050 ")).toBe("SWSH50");
    expect(normalizeNumber("340/SM-P")).toBe("340");
  });

  it("finds the numbers in the names this app actually has", () => {
    expect(numbersInName("slab psa 10 Charizard ex 134/108 jp")).toEqual([
      "134",
    ]);
    expect(numbersInName("slab psa 10 Psyduck 199 JP")).toEqual(["199"]);
    expect(numbersInName("slab psa 10 Eevee VMAX SWSH087")).toEqual(["SWSH87"]);
    expect(numbersInName("slab psa 10 victini 340/SM-P JP")).toEqual(["340"]);
    expect(numbersInName("slab psa10 pikachu VMax 265/S-P jp")).toEqual([
      "265",
    ]);
    expect(numbersInName("slab psa 10 Paldean Wooper 102/094")).toEqual([
      "102",
    ]);
    expect(numbersInName("psa 10 ______'s Pikachu 24")).toEqual(["24"]);
  });

  it("does not mistake the grade for a card number", () => {
    expect(numbersInName("slab psa 10 Charizard ex")).toEqual([]);
    expect(numbersInName("slab psa10 Charizard ex")).toEqual([]);
  });
});

describe("checkSlab: a slab that agrees", () => {
  it("matches", () => {
    const r = checkSlab(item(), cert());
    expect(r.verdict).toBe("match");
    expect(r.findings).toEqual([]);
    expect(r.suggestedName).toBe("slab psa 10 Charizard ex 134 JP");
    expect(r.suggestedSnkrdunkGrade).toBe("psa_10");
  });

  it("is not fooled by how names are written", () => {
    expect(
      checkSlab(
        item({ name: "slab psa 10 N's Zekrom 210 JP" }),
        cert({ subject: "N'S ZEKROM", cardNumber: "210" }),
      ).verdict,
    ).toBe("match");
    expect(
      checkSlab(
        item({ name: "slab psa 10 Reshiram & Zekrom GX 036/049 JP" }),
        cert({ subject: "RESHIRAM & ZEKROM-GX", cardNumber: "36" }),
      ).verdict,
    ).toBe("match");
    expect(
      checkSlab(
        item({ name: "slab psa 10 Origin Forme Dialga VSTAR 260/172 jp" }),
        cert({ subject: "ORIGIN FORME DIALGA VSTAR", cardNumber: "260" }),
      ).verdict,
    ).toBe("match");
  });

  it("lets PSA leave off a promo prefix, or the name leave it off", () => {
    expect(
      checkSlab(
        item({ name: "slab psa 10 Eevee VMAX SWSH087", snkrdunkGrade: null }),
        cert({
          subject: "EEVEE VMAX",
          cardNumber: "087",
          brand: "POKEMON SWORD & SHIELD PROMO",
        }),
      ).verdict,
    ).toBe("match");
    expect(
      checkSlab(
        item({ name: "slab psa 10 Eevee VMAX 087", snkrdunkGrade: null }),
        cert({
          subject: "EEVEE VMAX",
          cardNumber: "SWSH087",
          brand: "POKEMON PROMO",
        }),
      ).verdict,
    ).toBe("match");
  });

  it("uses the item's own card number when the name has none", () => {
    const r = checkSlab(
      item({ name: "slab psa 10 Mega Lucario ex", cardNumber: "033" }),
      cert({ subject: "MEGA LUCARIO EX", cardNumber: "33", brand: "POKEMON" }),
    );
    expect(kinds(r)).not.toContain("unclear:number");
    expect(kinds(r)).not.toContain("mismatch:number");
  });
});

describe("checkSlab: grade", () => {
  it("flags a wrong grade as a mismatch, and a grade linked wrongly at SNKRDUNK too", () => {
    const r = checkSlab(item(), cert({ cardGrade: "MINT 9" }));
    expect(r.verdict).toBe("mismatch");
    expect(kinds(r)).toEqual(["mismatch:grade", "mismatch:snkrdunk_grade"]);
    expect(r.findings[0].message).toBe(
      "The name says PSA 10, but PSA graded it 9 (MINT 9).",
    );
    expect(r.findings[1].message).toContain("PSA 10");
    expect(r.findings[1].message).toContain("PSA 9");
    expect(r.suggestedSnkrdunkGrade).toBe("psa_9");
    expect(r.suggestedName).toBe("slab psa 9 Charizard ex 134 JP");
  });

  it("flags a SNKRDUNK link at the wrong grade even when the name is right", () => {
    const r = checkSlab(item({ snkrdunkGrade: "psa_9" }), cert());
    expect(kinds(r)).toEqual(["mismatch:snkrdunk_grade"]);
  });

  it("does not look at SNKRDUNK when the slab is not linked", () => {
    expect(
      kinds(
        checkSlab(item({ snkrdunkGrade: null }), cert({ cardGrade: "MINT 9" })),
      ),
    ).toEqual(["mismatch:grade"]);
  });

  it("flags another grader's name on a PSA cert", () => {
    const r = checkSlab(
      item({
        name: "slab bgs 9.5 Charizard ex 134/108 jp",
        snkrdunkGrade: null,
      }),
      cert(),
    );
    expect(r.findings[0]).toMatchObject({ kind: "grade", level: "mismatch" });
    expect(r.findings[0].message).toContain("BGS 9.5");
  });

  it("is only unclear when the name does not give a grade, or PSA's has no number", () => {
    const noGrade = checkSlab(
      item({ name: "Charizard ex 134/108 jp" }),
      cert(),
    );
    expect(kinds(noGrade)).toEqual(["unclear:grade"]);
    expect(noGrade.findings[0].message).toBe(
      "The name does not say the grade. PSA graded it 10.",
    );
    expect(noGrade.verdict).toBe("check");

    const authentic = checkSlab(
      item({ snkrdunkGrade: null }),
      cert({ cardGrade: "AUTHENTIC", gradeDescription: "Authentic" }),
    );
    expect(kinds(authentic)).toEqual(["unclear:grade"]);
  });

  it("treats 9.0 and 9 as the same grade", () => {
    expect(
      checkSlab(
        item({
          name: "slab psa 9 Charizard ex 134/108 jp",
          snkrdunkGrade: "psa_9",
        }),
        cert({ cardGrade: "MINT 9" }),
      ).verdict,
    ).toBe("match");
  });
});

describe("checkSlab: number, subject and language", () => {
  it("flags a different card number as a mismatch", () => {
    const r = checkSlab(
      item({ name: "slab psa 10 Charizard ex 349/190 jp" }),
      cert(),
    );
    expect(kinds(r)).toEqual(["mismatch:number"]);
    expect(r.findings[0].message).toBe(
      "PSA has card number 134, but the name has 349.",
    );
  });

  it("is only unclear when the name has no number at all", () => {
    const r = checkSlab(item({ name: "slab psa 10 Charizard ex jp" }), cert());
    expect(kinds(r)).toEqual(["unclear:number"]);
  });

  it("is unclear, not wrong, when the subject reads differently", () => {
    const r = checkSlab(
      item({ name: "slab psa 10 Lizardon 134/108 jp" }),
      cert(),
    );
    expect(kinds(r)).toEqual(["unclear:subject"]);
    expect(r.verdict).toBe("check");
  });

  it("is unclear, never a mismatch, about language", () => {
    const noJp = checkSlab(
      item({ name: "slab psa 10 Charizard ex 134/108" }),
      cert(),
    );
    expect(kinds(noJp)).toEqual(["unclear:language"]);
    const extraJp = checkSlab(
      item({ name: "slab psa 10 Charizard ex 134/108 jp" }),
      cert({ brand: "POKEMON SWORD & SHIELD" }),
    );
    expect(kinds(extraJp)).toEqual(["unclear:language"]);
    // No brand from PSA: nothing to compare with.
    expect(
      kinds(checkSlab(item(), cert({ brand: null, category: null }))),
    ).toEqual([]);
  });

  it("puts a mismatch ahead of unclear findings in the verdict", () => {
    const r = checkSlab(
      item({ name: "slab psa 9 Lizardon 134/108 jp" }),
      cert(),
    );
    expect(kinds(r)).toContain("mismatch:grade");
    expect(kinds(r)).toContain("unclear:subject");
    expect(r.verdict).toBe("mismatch");
  });
});
