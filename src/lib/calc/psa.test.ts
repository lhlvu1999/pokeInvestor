import { describe, expect, it } from "vitest";
import {
  certNote,
  gradeNumber,
  isJapanese,
  parseCertNumber,
  parsePsaResponse,
  psaCertUrl,
  searchTextFor,
  slabName,
  snkrdunkGradeFor,
  titleCaseSubject,
  type PsaCert,
} from "./psa";

const cert = (over: Partial<PsaCert> = {}): PsaCert => ({
  certNumber: "12345678",
  year: "2023",
  brand: "POKEMON JAPANESE SV2A-POKEMON CARD 151",
  category: "TCG Cards",
  subject: "CHARIZARD EX",
  cardNumber: "201",
  variety: "SPECIAL ART RARE",
  cardGrade: "GEM MT 10",
  gradeDescription: "GEM-MT",
  labelType: "LC1",
  itemStatus: "Active",
  totalPopulation: 1234,
  populationHigher: 0,
  ...over,
});

describe("parseCertNumber", () => {
  it("takes the digits, with stray spaces and dashes", () => {
    expect(parseCertNumber("12345678")).toBe("12345678");
    expect(parseCertNumber("  1234 5678 ")).toBe("12345678");
    expect(parseCertNumber("12-345-678")).toBe("12345678");
  });
  it("takes the number from PSA's verification page address", () => {
    expect(parseCertNumber("https://www.psacard.com/cert/12345678/psa")).toBe(
      "12345678",
    );
    expect(parseCertNumber("https://psacard.com/cert/87654321")).toBe(
      "87654321",
    );
  });
  it("refuses anything else", () => {
    expect(parseCertNumber("")).toBeNull();
    expect(parseCertNumber("12345")).toBeNull(); // too short
    expect(parseCertNumber("12345678901")).toBeNull(); // too long
    expect(parseCertNumber("abc12345678")).toBeNull();
    expect(parseCertNumber("../../etc/passwd")).toBeNull();
    expect(parseCertNumber("https://evil.example/cert/12345678")).toBeNull();
    expect(parseCertNumber("https://www.psacard.com/pop/12345678")).toBeNull();
  });
  it("builds PSA's page address", () => {
    expect(psaCertUrl("12345678")).toBe(
      "https://www.psacard.com/cert/12345678",
    );
  });
});

describe("parsePsaResponse", () => {
  const hit = {
    IsValidRequest: true,
    ServerMessage: "Request successful",
    PSACert: {
      CertNumber: "12345678",
      Year: "2023",
      Brand: "POKEMON JAPANESE SV2A-POKEMON CARD 151",
      Category: "TCG Cards",
      Subject: "CHARIZARD EX",
      CardNumber: "201",
      Variety: "SPECIAL ART RARE",
      CardGrade: "GEM MT 10",
      GradeDescription: "GEM-MT",
      LabelType: "LC1",
      ItemStatus: "Active",
      TotalPopulation: 1234,
      PopulationHigher: 0,
      SpecID: 99,
    },
  };

  it("reads a hit", () => {
    const r = parsePsaResponse(hit, "12345678");
    expect(r).toEqual({ ok: true, cert: cert() });
  });

  it("leaves out what PSA did not give, and what is the wrong kind of value", () => {
    const r = parsePsaResponse(
      {
        PSACert: {
          Subject: "  PIKACHU  ",
          CardGrade: "NM-MT 8",
          Year: 1999,
          Variety: "",
          TotalPopulation: "n/a",
          PopulationHigher: -3,
        },
      },
      "55555555",
    );
    expect(r.ok).toBe(true);
    if (r.ok) {
      expect(r.cert).toMatchObject({
        certNumber: "55555555", // falls back to the number asked for
        subject: "PIKACHU",
        year: "1999",
        variety: null,
        totalPopulation: null,
        populationHigher: null,
      });
    }
  });

  it("says so when the number is not valid", () => {
    expect(
      parsePsaResponse(
        { IsValidRequest: false, ServerMessage: "Invalid CertNo" },
        "1",
      ),
    ).toMatchObject({ ok: false, reason: "invalid_cert" });
  });

  it("says so when PSA has no record", () => {
    expect(
      parsePsaResponse(
        { IsValidRequest: true, ServerMessage: "No data found" },
        "12345678",
      ),
    ).toMatchObject({
      ok: false,
      reason: "not_found",
      message: "PSA has no record of certificate 12345678.",
    });
    expect(
      parsePsaResponse({ IsValidRequest: true, PSACert: null }, "12345678"),
    ).toMatchObject({ reason: "not_found" });
    expect(
      parsePsaResponse({ ServerMessage: "No data found" }, "12345678"),
    ).toMatchObject({ reason: "not_found" });
  });

  it("does not guess from an answer it cannot read", () => {
    expect(parsePsaResponse(null, "1")).toMatchObject({ reason: "unreadable" });
    expect(parsePsaResponse("<html>", "1")).toMatchObject({
      reason: "unreadable",
    });
    expect(parsePsaResponse([], "1")).toMatchObject({ reason: "unreadable" });
    // An object with no card and no "request was fine" marker is not "no such card".
    expect(parsePsaResponse({ something: "else" }, "1")).toMatchObject({
      reason: "unreadable",
    });
    expect(parsePsaResponse({ PSACert: null }, "1")).toMatchObject({
      reason: "unreadable",
    });
    expect(parsePsaResponse({ PSACert: { Variety: "X" } }, "1")).toMatchObject({
      reason: "unreadable",
    });
  });
});

describe("gradeNumber", () => {
  it.each([
    ["GEM MT 10", null, "10"],
    ["GEM-MT 10", null, "10"],
    ["MINT 9", null, "9"],
    ["NM-MT 8.5", null, "8.5"],
    ["NM 7 (OC)", null, "7"],
    [null, "GEM-MT 10", "10"],
    ["AUTHENTIC", "Authentic", null],
    [null, null, null],
  ])("%s / %s -> %s", (cardGrade, gradeDescription, expected) => {
    expect(gradeNumber({ cardGrade, gradeDescription })).toBe(expected);
  });
  it("does not take part of a larger number", () => {
    expect(
      gradeNumber({ cardGrade: "1999", gradeDescription: null }),
    ).toBeNull();
  });
});

describe("isJapanese", () => {
  it("reads PSA's brand and category", () => {
    expect(isJapanese(cert())).toBe(true);
    expect(
      isJapanese(cert({ brand: "POKEMON GAME", category: "TCG Cards" })),
    ).toBe(false);
    expect(
      isJapanese(cert({ brand: "POKEMON", category: "Japanese TCG" })),
    ).toBe(true);
    expect(isJapanese(cert({ brand: null, category: null }))).toBe(false);
  });
});

describe("titleCaseSubject", () => {
  it("writes a name the way people type it", () => {
    expect(titleCaseSubject("PIKACHU")).toBe("Pikachu");
    expect(titleCaseSubject("GIRATINA VSTAR")).toBe("Giratina VSTAR");
    expect(titleCaseSubject("PIKACHU VMAX")).toBe("Pikachu VMAX");
    expect(titleCaseSubject("N'S RESHIRAM")).toBe("N's Reshiram");
    expect(titleCaseSubject("HO-OH")).toBe("Ho-Oh");
    expect(titleCaseSubject("MR. MIME")).toBe("Mr. Mime");
    expect(titleCaseSubject("  Dark   Charizard ")).toBe("Dark Charizard");
  });
  it("writes ex in lower case from 2023 and in capitals before", () => {
    expect(titleCaseSubject("CHARIZARD EX", "2023")).toBe("Charizard ex");
    expect(titleCaseSubject("RAYQUAZA EX", "2005")).toBe("Rayquaza EX");
    expect(titleCaseSubject("RAYQUAZA EX")).toBe("Rayquaza EX");
  });
});

describe("slabName", () => {
  it("uses the form the app already uses", () => {
    expect(slabName(cert())).toBe("slab psa 10 Charizard ex 201 JP");
  });
  it("leaves JP off an English card", () => {
    expect(
      slabName(
        cert({
          brand: "POKEMON SWSH VIVID VOLTAGE",
          subject: "PIKACHU",
          cardNumber: "044",
          year: "2020",
          cardGrade: "MINT 9",
        }),
      ),
    ).toBe("slab psa 9 Pikachu 044");
  });
  it("keeps a half grade", () => {
    expect(slabName(cert({ cardGrade: "NM-MT+ 8.5", brand: "POKEMON" }))).toBe(
      "slab psa 8.5 Charizard ex 201",
    );
  });
  it("words a grade with no number as PSA does, and copes with missing parts", () => {
    expect(
      slabName(
        cert({
          cardGrade: "AUTHENTIC",
          gradeDescription: "Authentic",
          brand: "POKEMON",
        }),
      ),
    ).toBe("slab psa authentic Charizard ex 201");
    expect(
      slabName(cert({ subject: null, cardNumber: null, brand: "POKEMON" })),
    ).toBe("slab psa 10");
  });
});

describe("searchTextFor, certNote, snkrdunkGradeFor", () => {
  it("searches by name and number", () => {
    expect(searchTextFor(cert())).toBe("Charizard ex 201");
    expect(searchTextFor(cert({ cardNumber: null }))).toBe("Charizard ex");
  });
  it("notes where the details came from", () => {
    expect(certNote(cert())).toBe(
      "PSA cert 12345678 · 2023 · POKEMON JAPANESE SV2A-POKEMON CARD 151 · SPECIAL ART RARE · GEM MT 10",
    );
    expect(
      certNote(
        cert({ year: null, brand: null, variety: null, cardGrade: null }),
      ),
    ).toBe("PSA cert 12345678");
  });
  it("puts the slab in SNKRDUNK's grade bucket", () => {
    expect(snkrdunkGradeFor(cert())).toBe("psa_10");
    expect(snkrdunkGradeFor(cert({ cardGrade: "MINT 9" }))).toBe("psa_9");
    expect(snkrdunkGradeFor(cert({ cardGrade: "NM-MT 8" }))).toBe(
      "psa_8_below",
    );
    expect(
      snkrdunkGradeFor(
        cert({ cardGrade: "AUTHENTIC", gradeDescription: "Authentic" }),
      ),
    ).toBeNull();
  });
});
