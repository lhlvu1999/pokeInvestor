import { describe, expect, it } from "vitest";
import {
  gradeLabel,
  guessSnkrdunkGrade,
  isSnkrdunkBasis,
  isSnkrdunkGrade,
  isValuedAtSale,
  parseGradePrices,
  parseSearchResults,
  parsePriceText,
  parseProductRef,
  parseProductTitle,
  parseSoldOn,
  productPath,
  quoteForGrade,
  scoreCandidate,
  searchKeywordFor,
  soldAgeDays,
} from "./snkrdunk";

// Trimmed from a real product page (class names and structure as served).
const cells = (rows: [string, string][]) =>
  rows
    .map(
      ([l, p]) =>
        `<li><label><span class="purchase-card__size-cell"><span class="purchase-card__size-cell-label-text" data-v-1>${l}</span><span class="purchase-card__size-cell-price" data-v-1>${p}</span></span></label></li>`,
    )
    .join("");

const PAGE = `<html><head><title>M Rayquaza EX: PROMO[S8a-P 024/025](Promo Card Pack 25th Anniversary Edition) | SNKRDUNK</title></head><body>
<ul>${cells([
  ["A", "US $63~"],
  ["PSA 10", "US $115~"],
  ["PSA 9", "US $48~"],
  ["PSA 8 or under", "Out of Stock"],
  ["BGS 9.5", "US $1,472~"],
])}</ul>
<ul>${cells([["PSA 10", "US $999~"]])}</ul></body></html>`;

describe("parseProductRef", () => {
  it("takes a bare id", () => expect(parseProductRef(" 98534 ")).toBe("98534"));
  it("takes the page address, with the query string", () => {
    expect(
      parseProductRef(
        "https://snkrdunk.com/en/trading-cards/98534?slide=right&query_id=16af578a",
      ),
    ).toBe("98534");
  });
  it("takes an address without the language part", () => {
    expect(parseProductRef("https://snkrdunk.com/trading-cards/98534")).toBe(
      "98534",
    );
  });
  it("refuses other hosts, other pages and junk", () => {
    expect(
      parseProductRef("https://evil.example/en/trading-cards/98534"),
    ).toBeNull();
    expect(
      parseProductRef("https://snkrdunk.com/en/v1/products/summaries"),
    ).toBeNull();
    expect(
      parseProductRef("https://snkrdunk.com/en/sneakers/98534"),
    ).toBeNull();
    expect(parseProductRef("98534; rm -rf")).toBeNull();
    expect(parseProductRef("")).toBeNull();
  });
});

describe("productPath", () => {
  it("only ever builds the product page path", () => {
    expect(productPath("98534")).toBe("/en/trading-cards/98534");
  });
  it("rejects anything that is not digits", () => {
    expect(() => productPath("../v1/account")).toThrow();
    expect(() => productPath("98534/../../x")).toThrow();
    expect(() => productPath("")).toThrow();
  });
});

describe("parsePriceText", () => {
  it("reads dollars, thousands separators and the ~ mark", () => {
    expect(parsePriceText("US $115~")).toEqual({
      kind: "price",
      minor: 11500,
      currency: "USD",
    });
    expect(parsePriceText("US $1,472~")).toEqual({
      kind: "price",
      minor: 147200,
      currency: "USD",
    });
    expect(parsePriceText("US $15,710")).toEqual({
      kind: "price",
      minor: 1571000,
      currency: "USD",
    });
    expect(parsePriceText("US $9.50~")).toEqual({
      kind: "price",
      minor: 950,
      currency: "USD",
    });
  });
  it("treats Out of Stock as no price", () => {
    expect(parsePriceText("Out of Stock")).toEqual({ kind: "none" });
  });
  it("does not guess at other currencies or formats", () => {
    expect(parsePriceText("¥17,000~").kind).toBe("unknown");
    expect(parsePriceText("").kind).toBe("unknown");
  });
});

describe("parseGradePrices", () => {
  it("keeps the first occurrence of each label", () => {
    const m = parseGradePrices(PAGE);
    expect(m.get("PSA 10")).toEqual({
      kind: "price",
      minor: 11500,
      currency: "USD",
    });
    expect(m.get("PSA 8 or under")).toEqual({ kind: "none" });
    expect(m.size).toBe(5);
  });
  it("falls back to the wishlist sheet markup", () => {
    const html = `<span class="wishlist-sheet__label body-base" x>PSA 10</span><span class="wishlist-sheet__price body-sm" x>US $115~</span>`;
    expect(parseGradePrices(html).get("PSA 10")).toEqual({
      kind: "price",
      minor: 11500,
      currency: "USD",
    });
  });
  it("is empty when the page has no price list", () => {
    expect(parseGradePrices("<html></html>").size).toBe(0);
  });
});

describe("parseProductTitle", () => {
  it("drops the site suffix", () => {
    expect(parseProductTitle(PAGE)).toBe(
      "M Rayquaza EX: PROMO[S8a-P 024/025](Promo Card Pack 25th Anniversary Edition)",
    );
  });
  it("is null without a title", () =>
    expect(parseProductTitle("<html></html>")).toBeNull());
  it("decodes named and numeric entities", () => {
    expect(
      parseProductTitle(
        "<title>Charizard ex SAR[SV3 134/108](Expansion Pack &#34;Ruler of the Black Flame&#34;) | SNKRDUNK</title>",
      ),
    ).toBe(
      'Charizard ex SAR[SV3 134/108](Expansion Pack "Ruler of the Black Flame")',
    );
    expect(
      parseProductTitle(
        "<title>Pikachu &amp; Zekrom &#x27;s &quot;GX&quot; &unknown; | SNKRDUNK</title>",
      ),
    ).toBe('Pikachu & Zekrom \'s "GX" &unknown;');
  });
});

describe("quoteForGrade", () => {
  it("returns the PSA 10 ask", () => {
    const q = quoteForGrade(PAGE, "psa_10");
    expect(q).toMatchObject({
      ok: true,
      minor: 11500,
      currency: "USD",
      grade: "psa_10",
    });
  });
  it("reports a grade nobody is selling", () => {
    expect(quoteForGrade(PAGE, "psa_8_below")).toMatchObject({
      ok: false,
      reason: "out_of_stock",
    });
  });
  it("reports a grade the page does not list", () => {
    expect(quoteForGrade(PAGE, "ars_10")).toMatchObject({
      ok: false,
      reason: "no_grade",
    });
  });
  it("reports an unreadable page instead of a wrong number", () => {
    expect(
      quoteForGrade("<html><title>x | SNKRDUNK</title></html>", "psa_10"),
    ).toMatchObject({
      ok: false,
      reason: "unreadable",
    });
  });
});

describe("grades", () => {
  it("knows its keys and labels", () => {
    expect(isSnkrdunkGrade("psa_10")).toBe(true);
    expect(isSnkrdunkGrade("psa 10")).toBe(false);
    expect(gradeLabel("bgs_10_gold")).toBe("BGS 10 GL");
    expect(gradeLabel("nope")).toBeNull();
  });
});

describe("guessSnkrdunkGrade", () => {
  it("reads PSA grades from real item names", () => {
    expect(guessSnkrdunkGrade("slab psa 10 Rayquaza EX 024 JP")).toBe("psa_10");
    expect(guessSnkrdunkGrade("slab psa10 pikachu VMax 265/S-P jp")).toBe(
      "psa_10",
    );
    expect(guessSnkrdunkGrade("slab ex psa 10 zapdos ex 204/165 JP")).toBe(
      "psa_10",
    );
    expect(guessSnkrdunkGrade("slab psa 9 Deoxys GG12/GG70")).toBe("psa_9");
    expect(
      guessSnkrdunkGrade("slab psa 8 Raichu & Alolan Raichu GX 54/236"),
    ).toBe("psa_8_below");
  });
  it("reads the grade from tags when the name has none", () => {
    expect(guessSnkrdunkGrade("Charizard ex 134/108", ["slab", "psa 9"])).toBe(
      "psa_9",
    );
  });
  it("maps BGS and other graders, and refuses to guess an unlabelled BGS 10", () => {
    expect(guessSnkrdunkGrade("bgs 9.5 Umbreon")).toBe("bgs_9_5");
    expect(guessSnkrdunkGrade("bgs 9 Umbreon")).toBe("bgs_9_below");
    expect(guessSnkrdunkGrade("bgs 10 black label Umbreon")).toBe(
      "bgs_10_black",
    );
    expect(guessSnkrdunkGrade("bgs 10 Umbreon")).toBeNull();
    expect(guessSnkrdunkGrade("slab tag 10 oricorio ex 024")).toBe(
      "other_grading_company",
    );
    expect(guessSnkrdunkGrade("cgc 9 Mew")).toBe("other_grading_company");
  });
  it("is null for a name with no grade", () => {
    expect(guessSnkrdunkGrade("Charizard ex 134/108")).toBeNull();
    expect(guessSnkrdunkGrade("30th Celebration Elite Trainer Box")).toBeNull();
  });
});

describe("parseSoldOn", () => {
  const now = new Date("2026-11-27T03:00:00Z");
  it("accepts a real date up to today", () => {
    expect(parseSoldOn("2026-11-20", now)).toEqual({
      ok: true,
      iso: "2026-11-20",
    });
    expect(parseSoldOn("2026-11-27", now)).toEqual({
      ok: true,
      iso: "2026-11-27",
    });
  });
  it("allows tomorrow (a timezone ahead of UTC) but not later", () => {
    expect(parseSoldOn("2026-11-28", now).ok).toBe(true);
    expect(parseSoldOn("2026-11-29", now)).toMatchObject({ ok: false });
  });
  it("rejects junk and impossible dates", () => {
    expect(parseSoldOn("", now).ok).toBe(false);
    expect(parseSoldOn("20/11/2026", now).ok).toBe(false);
    expect(parseSoldOn("2026-02-30", now)).toMatchObject({
      ok: false,
      error: "That is not a real date.",
    });
  });
});

describe("soldAgeDays / basis", () => {
  it("counts whole days", () => {
    expect(soldAgeDays("2026-11-20", new Date("2026-11-27T10:00:00Z"))).toBe(7);
    expect(soldAgeDays("2026-11-27", new Date("2026-11-27T10:00:00Z"))).toBe(0);
    expect(soldAgeDays("2026-11-28", new Date("2026-11-27T10:00:00Z"))).toBe(0);
  });
  it("knows its two bases", () => {
    expect(isSnkrdunkBasis("ask")).toBe(true);
    expect(isSnkrdunkBasis("sold")).toBe(true);
    expect(isSnkrdunkBasis("last")).toBe(false);
  });
});

describe("searchKeywordFor", () => {
  it("keeps the card name and number, drops the collector wording", () => {
    expect(searchKeywordFor("slab psa 10 Rayquaza EX 024 JP")).toBe(
      "rayquaza ex 024",
    );
    expect(searchKeywordFor("slab psa10 pikachu VMax 265/S-P jp")).toBe(
      "pikachu vmax 265/s-p",
    );
    expect(searchKeywordFor("slab psa 9 Deoxys GG12/GG70")).toBe(
      "deoxys gg12/gg70",
    );
    expect(searchKeywordFor("slab tag 10 oricorio ex 024")).toBe(
      "oricorio ex 024",
    );
    expect(searchKeywordFor("slab bgs 9.5 Umbreon VMAX 215/203")).toBe(
      "umbreon vmax 215/203",
    );
  });
});

// Shaped like a real response: the catalogue entry, then used listings of the same card.
const entry = (
  code: string,
  name: string,
  used: boolean,
  value: number | null,
) => ({
  productCode: code,
  productTypeGB: "tradingCardSingle",
  isUsed: used,
  name,
  thumbnailUrl: `https://cdn.example/${code}.webp`,
  price:
    value == null
      ? null
      : { currencySymbol: "US $", value, suffix: used ? null : "~" },
});
const RESPONSE = {
  search: {
    rankingProducts: [
      entry(
        "SW---98534",
        "M Rayquaza EX: PROMO[S8a-P 024/025](Promo Card Pack 25th Anniversary Edition)",
        false,
        41,
      ),
    ],
    products: [
      entry(
        "SW---98534",
        "M Rayquaza EX: PROMO[S8a-P 024/025](Promo Card Pack 25th Anniversary Edition)",
        false,
        41,
      ),
      entry(
        "SW---98534",
        "M Rayquaza EX: PROMO[S8a-P 024/025](Promo Card Pack 25th Anniversary Edition)",
        true,
        629,
      ),
      entry(
        "SW---111",
        "Rayquaza ex RR [SV5 024/066](Expansion Pack)",
        false,
        3,
      ),
      {
        productCode: "SW---222",
        productTypeGB: "sneaker",
        isUsed: false,
        name: "A shoe",
        price: null,
      },
      {
        productCode: "weird",
        productTypeGB: "tradingCardSingle",
        name: "Bad code",
        price: null,
      },
    ],
  },
};

describe("parseSearchResults", () => {
  it("collapses a card's listings into one candidate, best-ranked first", () => {
    const c = parseSearchResults(RESPONSE);
    expect(c.map((x) => x.id)).toEqual(["98534", "111"]);
    expect(c[0]).toMatchObject({
      url: "https://snkrdunk.com/en/trading-cards/98534",
      fromPrice: "US $41~",
      imageUrl: "https://cdn.example/SW---98534.webp",
    });
  });
  it("skips other product types and malformed entries", () => {
    expect(parseSearchResults(RESPONSE).some((x) => x.id === "222")).toBe(
      false,
    );
  });
  it("respects the maximum", () => {
    expect(parseSearchResults(RESPONSE, 1)).toHaveLength(1);
  });
  it("returns nothing for an unexpected response", () => {
    expect(parseSearchResults(null)).toEqual([]);
    expect(parseSearchResults({ search: {} })).toEqual([]);
    expect(parseSearchResults("<html>")).toEqual([]);
  });
});

describe("scoreCandidate", () => {
  const rayquaza =
    "M Rayquaza EX: PROMO[S8a-P 024/025](Promo Card Pack 25th Anniversary Edition)";
  it("is strong when every word and the number are in the title", () => {
    expect(scoreCandidate("rayquaza ex 024", rayquaza)).toMatchObject({
      confidence: "strong",
      numberMatch: true,
      score: 1,
    });
  });
  it("matches a number inside a longer card number", () => {
    expect(
      scoreCandidate(
        "charizard ex 134/108",
        'Charizard ex SAR[SV3 134/108](Expansion Pack "Ruler of the Black Flame")',
      ).confidence,
    ).toBe("strong");
  });
  it("flags a card whose number differs", () => {
    const r = scoreCandidate("rayquaza ex 099", rayquaza);
    expect(r.numberMatch).toBe(false);
    expect(r.confidence).toBe("check");
  });
  it("does not match a number that is only part of another number", () => {
    expect(scoreCandidate("mew 02", "Mew [M6a 120/103]").numberMatch).toBe(
      false,
    );
  });
  it("is likely when the name is partly missing but the number fits", () => {
    expect(
      scoreCandidate("mega lucario ex 033", "Lucario ex SAR [M1 033/063]")
        .confidence,
    ).toBe("likely");
  });
  it("is check for an empty keyword", () => {
    expect(scoreCandidate("", rayquaza).confidence).toBe("check");
  });
});

describe("isValuedAtSale", () => {
  it("needs both the sold basis and a sale to value it at", () => {
    expect(isValuedAtSale({ snkrdunkPriceBasis: "sold", snkrdunkSoldCents: 35_100 })).toBe(true);
    expect(isValuedAtSale({ snkrdunkPriceBasis: "sold", snkrdunkSoldCents: null })).toBe(false);
    expect(isValuedAtSale({ snkrdunkPriceBasis: "ask", snkrdunkSoldCents: 35_100 })).toBe(false);
    expect(isValuedAtSale({ snkrdunkPriceBasis: null, snkrdunkSoldCents: null })).toBe(false);
  });
});
