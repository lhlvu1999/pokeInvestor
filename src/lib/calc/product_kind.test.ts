import { describe, expect, it } from "vitest";
import { PRODUCT_KIND_LABELS, productKind } from "./product_kind";

describe("productKind", () => {
  it.each([
    ["Chaos Rising Booster Box 36 packs", "box"],
    ["surging sparks booster box 36 packs", "box"],
    ["Chaos Rising Half Booster Box", "box"],
    ["Mega Dream ex Booster Box", "box"],
    ["Black Bolt Elite Trainer Box", "etb"],
    ["Chaos Rising Pokemon Center Elite Trainer Box", "etb"],
    ["Mega Evolution Elite Trainer Box [Mega Lucario]", "etb"],
    ["Surging Sparks Booster Bundle", "bundle"],
    [
      "Prismatic Evolutions Booster Bundle + Surprise Box Bundle (Sam's Club)",
      "bundle",
    ],
    ["Mega Evolution ME01 Booster Box Case", "case"],
    ["Prismatic Evolutions 25 Booster Bundle Case", "case"],
    ["Premium Poster Collection Case", "case"],
    ["Pitch Black Booster Box Case", "case"],
    ["Azure Legends Tin (International Version)", "tin"],
    ["Pokemon Stacking Tin: Treasures of Ruin", "tin"],
    ["Prismatic Evolutions Mini Tin Display", "tin"],
    ["Ascended Heroes Mini Tin", "tin"],
    ["Enhanced 2-Pack Blister Pack [Articuno, Zapdos, & Moltres]", "blister"],
    ["Prismatic Evolutions 2Blister [Eevee]", "blister"],
    ["Pokemon Holiday Calendar 2025", "calendar"],
    ["Pokémon Day 2026 Collection Box", "collection"],
    ["Premium Poster Collection: Mega Lucario", "collection"],
    ["First Partner Illustration Collection (Series 1)", "collection"],
    ["Greninja EX & Kingdra EX Special Collection Box", "collection"],
    ["Ruler of the Black Flame Deck Build Box", "collection"],
    ["Ascended Heroes Mega Emboar ex Box", "collection"],
    ["Prismatic Evolutions Tech Sticker Collection", "collection"],
    ["slab psa 10 Charizard V 307/190 jp", "other"],
    ["Pikachu ex 238/191 Special Illustration Rare PSA 10", "other"],
    ["Charizard Premium Collection Tin BGS 9.5", "other"],
    ["Something unexpected", "other"],
    ["", "other"],
  ] as const)("calls %j a %s", (name, kind) => {
    expect(productKind(name)).toBe(kind);
  });

  it("still reads a sealed product that merely mentions a grader's word", () => {
    // "tag" and "cgc" only count as a slab with a grade after them.
    expect(productKind("Tag Team Collection Box")).toBe("collection");
  });

  it("is case-insensitive", () => {
    expect(productKind("BLACK BOLT ELITE TRAINER BOX")).toBe("etb");
  });

  it("prefers a case over what is in it, and a tin over a display of it", () => {
    expect(productKind("Elite Trainer Box Case")).toBe("case");
    expect(productKind("Mini Tin Display Booster Box")).toBe("tin");
  });

  it("has a label for every kind", () => {
    const kinds = [
      "box",
      "etb",
      "bundle",
      "case",
      "tin",
      "blister",
      "calendar",
      "collection",
      "other",
    ] as const;
    for (const k of kinds) expect(PRODUCT_KIND_LABELS[k]).toBeTruthy();
  });
});
