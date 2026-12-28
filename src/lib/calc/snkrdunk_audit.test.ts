import { describe, expect, it } from "vitest";
import {
  auditLink,
  nameCoverage,
  numbersInTitle,
  summarizeAudits,
  type LinkAuditInput,
} from "./snkrdunk_audit";

const input = (over: Partial<LinkAuditInput> = {}): LinkAuditInput => ({
  name: "slab psa 10 Charizard ex 201/165 jp",
  cardNumber: null,
  title: 'Charizard ex SAR [SV2a 201/165](Enhanced Expansion Pack "Pokemon Card 151")',
  ...over,
});

describe("numbersInTitle", () => {
  it("takes the card number, not the set code or the set's name", () => {
    expect(numbersInTitle('Charizard ex SAR [SV2a 201/165](Enhanced Expansion Pack "Pokemon Card 151")')).toEqual(["201"]);
    expect(numbersInTitle("Giratina VSTAR [s12a 261/172](VSTAR Universe)")).toEqual(["261"]);
    expect(numbersInTitle("Victini [SM-P 340/SM-P]")).toEqual(["340"]);
  });
  it("falls back to loose numbers when there is no pair", () => {
    expect(numbersInTitle("Eevee VMAX SWSH087")).toEqual(["SWSH87"]);
    expect(numbersInTitle("Pikachu")).toEqual([]);
  });
});

describe("auditLink", () => {
  it("is ok for the right card", () => {
    expect(auditLink(input())).toEqual({ status: "ok", findings: [] });
  });

  it("is not fooled by how the names are written", () => {
    expect(
      auditLink(input({ name: "slab psa 10 N's Zekrom 210 JP", title: "N's Zekrom SAR [SV9a 210/190](High Class Pack)" })).status,
    ).toBe("ok");
    expect(
      auditLink(input({ name: "slab psa 10 Reshiram & Zekrom GX 036/049 JP", title: "Reshiram & Zekrom GX SR [SM11b 36/49]" })).status,
    ).toBe("ok");
    expect(
      auditLink(input({ name: "slab psa10 pikachu VMax 265/S-P jp", title: "Pikachu VMAX [S-P 265/S-P](Promo)" })).status,
    ).toBe("ok");
  });

  it("uses the item's own card number when the name has none", () => {
    expect(
      auditLink(input({ name: "slab psa 10 Mega Lucario ex", cardNumber: "033", title: "Mega Lucario ex [MEP 033/MEP](Promo)" })).status,
    ).toBe("ok");
  });

  it("calls a different card number a mismatch", () => {
    const r = auditLink(input({ title: "Charizard ex SAR [SV2a 349/190](Shiny Treasure)" }));
    expect(r.status).toBe("mismatch");
    expect(r.findings).toEqual([
      {
        kind: "number",
        level: "mismatch",
        message: "The slab's card number is 201, but the SNKRDUNK card is 349.",
      },
    ]);
  });

  it("is only unclear when the name reads differently", () => {
    const r = auditLink(input({ title: "Lizardon ex SAR [SV2a 201/165]" }));
    expect(r.status).toBe("check");
    expect(r.findings.map((f) => `${f.level}:${f.kind}`)).toEqual(["unclear:subject"]);
  });

  it("puts a mismatch ahead of an unclear finding", () => {
    expect(auditLink(input({ title: "Mewtwo ex SAR [SV2a 150/165]" })).status).toBe("mismatch");
  });

  it("cannot compare a number that is missing on either side, and says nothing then", () => {
    expect(auditLink(input({ name: "slab psa 10 Charizard ex jp" })).status).toBe("ok");
    expect(auditLink(input({ title: "Charizard ex SAR (Promo)" })).status).toBe("ok");
  });

  it("has nothing to say before the title has been read", () => {
    expect(auditLink(input({ title: null }))).toEqual({ status: "no_title", findings: [] });
    expect(auditLink(input({ title: "  " }))).toEqual({ status: "no_title", findings: [] });
  });
});

describe("nameCoverage and summary", () => {
  it("ignores grader, language and numbers in the name", () => {
    expect(nameCoverage("slab psa 10 Charizard ex 201/165 jp", "Charizard ex SAR")).toBe(1);
    expect(nameCoverage("slab psa 10 jp", "Anything")).toBe(1);
    expect(nameCoverage("slab psa 10 Charizard ex", "Pikachu")).toBe(0);
  });

  it("does not count a card-type word as the card matching", () => {
    // "ex" is in both, but they are different Pokémon.
    expect(nameCoverage("slab psa 10 Charizard ex 201/165 jp", "Lizardon ex SAR")).toBe(0);
    expect(nameCoverage("slab psa 10 Giratina VSTAR 261/172 JP", "Giratina VSTAR SAR")).toBe(1);
    // A name that is only a type word still has something to compare.
    expect(nameCoverage("slab psa 10 ex", "Charizard ex")).toBe(1);
  });

  it("counts each status", () => {
    const audits = [
      auditLink(input()),
      auditLink(input()),
      auditLink(input({ title: "Mewtwo ex [SV2a 150/165]" })),
      auditLink(input({ title: "Lizardon ex [SV2a 201/165]" })),
      auditLink(input({ title: null })),
    ];
    expect(summarizeAudits(audits)).toEqual({ mismatch: 1, check: 1, ok: 2, noTitle: 1 });
  });
});
