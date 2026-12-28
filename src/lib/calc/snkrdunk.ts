/**
 * Reading a SNKRDUNK trading-card page (pure: no network, no database).
 *
 * The public product page, `https://snkrdunk.com/en/trading-cards/<id>`, already
 * contains the lowest asking price for every grade, e.g. "PSA 10 / US $115~".
 * That is all we read. We never call the site's internal `/en/v1/...` endpoints
 * (its robots.txt disallows them) and never request any other path; see
 * `productPath`.
 *
 * What the number means: SNKRDUNK shows the cheapest ask ("from", the `~`), not a
 * sold price, and a grade nobody is selling shows "Out of Stock" instead of a
 * price. Both are handled below.
 */

/** The graded condition buckets SNKRDUNK offers, and the label its page prints. */
export const SNKRDUNK_GRADES = [
  { key: "psa_10", label: "PSA 10" },
  { key: "psa_9", label: "PSA 9" },
  { key: "psa_8_below", label: "PSA 8 or under" },
  { key: "bgs_10_black", label: "BGS 10 BL" },
  { key: "bgs_10_gold", label: "BGS 10 GL" },
  { key: "bgs_9_5", label: "BGS 9.5" },
  { key: "bgs_9_below", label: "BGS 9 or under" },
  { key: "ars_10_plus", label: "ARS 10(+)" },
  { key: "ars_10", label: "ARS 10" },
  { key: "ars_9", label: "ARS 9" },
  { key: "ars_8_below", label: "ARS 8 or under" },
  { key: "other_grading_company", label: "Other Graded" },
] as const;

export type SnkrdunkGradeKey = (typeof SNKRDUNK_GRADES)[number]["key"];

export const DEFAULT_SNKRDUNK_GRADE: SnkrdunkGradeKey = "psa_10";

export function isSnkrdunkGrade(key: string): key is SnkrdunkGradeKey {
  return SNKRDUNK_GRADES.some((g) => g.key === key);
}

export function gradeLabel(key: string): string | null {
  return SNKRDUNK_GRADES.find((g) => g.key === key)?.label ?? null;
}

/** Which SNKRDUNK number values a slab: the lowest ask, or the last sale you typed in. */
export type SnkrdunkBasis = "ask" | "sold";

export function isSnkrdunkBasis(v: string): v is SnkrdunkBasis {
  return v === "ask" || v === "sold";
}

/**
 * Whether a slab is valued at the last SNKRDUNK sale you typed in, rather than at the ask.
 * Its price is then written once (when the sale is entered) and the daily refresh leaves
 * it alone, so it does not move and its age is expected, not a sign of a stuck refresh.
 */
export function isValuedAtSale(item: {
  snkrdunkPriceBasis: string | null;
  snkrdunkSoldCents: number | null;
}): boolean {
  return item.snkrdunkPriceBasis === "sold" && item.snkrdunkSoldCents != null;
}

/**
 * A sale date typed as YYYY-MM-DD. Must be a real calendar date and not in the
 * future (one day of slack: it is usually "today" where the person lives, which
 * can be tomorrow in UTC).
 */
export function parseSoldOn(
  input: string,
  now: Date,
): { ok: true; iso: string } | { ok: false; error: string } {
  const text = input.trim();
  const m = text.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return { ok: false, error: "Enter the sale date as a date." };
  const t = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  const d = new Date(t);
  if (
    d.getUTCFullYear() !== Number(m[1]) ||
    d.getUTCMonth() !== Number(m[2]) - 1 ||
    d.getUTCDate() !== Number(m[3])
  ) {
    return { ok: false, error: "That is not a real date." };
  }
  if (t > now.getTime() + 24 * 60 * 60 * 1000) {
    return { ok: false, error: "The sale date cannot be in the future." };
  }
  return { ok: true, iso: text };
}

/** Whole days from a YYYY-MM-DD sale date to now (never negative). */
export function soldAgeDays(iso: string, now: Date): number {
  const [y, mo, d] = iso.split("-").map(Number);
  return Math.max(0, Math.floor((now.getTime() - Date.UTC(y, mo - 1, d)) / 86_400_000));
}

/**
 * The grade an item name says it is ("slab psa 10 Rayquaza EX 024 JP" -> psa_10), so
 * the linking screen can pre-select it. Null when the name doesn't settle it (no
 * grade, or a BGS 10 that doesn't say Black or Gold label): the person picks.
 */
export function guessSnkrdunkGrade(
  name: string,
  tags: ReadonlyArray<string> = [],
): SnkrdunkGradeKey | null {
  const text = `${name} ${tags.join(" ")}`.toLowerCase();
  const psa = text.match(/\bpsa\s*(\d{1,2})\b/);
  if (psa) {
    const n = Number(psa[1]);
    if (n === 10) return "psa_10";
    if (n === 9) return "psa_9";
    return n >= 1 && n <= 8 ? "psa_8_below" : null;
  }
  const bgs = text.match(/\bbgs\s*(\d{1,2}(?:\.5)?)\b/);
  if (bgs) {
    const n = Number(bgs[1]);
    if (n === 10) {
      if (/\b(black|bl)\b/.test(text)) return "bgs_10_black";
      if (/\b(gold|gl|pristine)\b/.test(text)) return "bgs_10_gold";
      return null;
    }
    return n === 9.5 ? "bgs_9_5" : n <= 9 ? "bgs_9_below" : null;
  }
  if (/\b(cgc|sgc|tag)\s*\d/.test(text)) return "other_grading_company";
  return null;
}

/* ------------------------------------------------------------------ */
/* Finding the card: search keyword, results, match score             */
/* ------------------------------------------------------------------ */

/**
 * A slab name as a search keyword: the card's name and number, without the
 * collector wording ("slab psa 10 Rayquaza EX 024 JP" -> "rayquaza ex 024").
 */
export function searchKeywordFor(name: string): string {
  return name
    .toLowerCase()
    .replace(/_+/g, " ")
    .replace(/\b(psa|bgs|cgc|sgc|tag|ars)\s*\d{1,2}(?:\.5)?\b/g, " ")
    .replace(/\b(slab|slabbed|graded|jp|jap|japan|japanese)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export type SnkrdunkCandidate = {
  id: string;
  title: string;
  url: string;
  imageUrl: string | null;
  /** The card's own "from" price as printed ("US $41~"), when the result had one. */
  fromPrice: string | null;
};

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * The distinct trading cards in a search response, best-ranked first. The response
 * repeats a card once for the catalogue entry and once per used listing, so they
 * are collapsed by product id. Anything unexpected is skipped, never guessed at.
 */
export function parseSearchResults(json: unknown, max = 5): SnkrdunkCandidate[] {
  if (!isRecord(json) || !isRecord(json.search)) return [];
  const lists = [json.search.rankingProducts, json.search.products];
  const out = new Map<string, SnkrdunkCandidate>();
  for (const list of lists) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      if (!isRecord(raw)) continue;
      if (raw.productTypeGB !== "tradingCardSingle") continue;
      const m = typeof raw.productCode === "string" ? raw.productCode.match(/^SW---(\d{1,12})$/) : null;
      if (!m || typeof raw.name !== "string" || raw.name === "") continue;
      const id = m[1];
      const price = isRecord(raw.price) ? raw.price : null;
      const fromPrice =
        raw.isUsed === false && price && typeof price.value === "number" && typeof price.currencySymbol === "string"
          ? `${price.currencySymbol}${price.value}${typeof price.suffix === "string" ? price.suffix : ""}`
          : null;
      const prev = out.get(id);
      if (prev) {
        if (!prev.fromPrice && fromPrice) prev.fromPrice = fromPrice;
        continue;
      }
      out.set(id, {
        id,
        title: raw.name,
        url: `https://snkrdunk.com${productPath(id)}`,
        imageUrl: typeof raw.thumbnailUrl === "string" ? raw.thumbnailUrl : null,
        fromPrice,
      });
    }
  }
  return [...out.values()].slice(0, max);
}

export type MatchConfidence = "strong" | "likely" | "check";

/**
 * How well a result's title fits the slab name: the share of keyword words found in
 * the title, and whether every number in the name (card number) is in the title too.
 * A hint for the person, not a verdict: names are written differently on each side.
 */
export function scoreCandidate(
  keyword: string,
  title: string,
): { score: number; numberMatch: boolean | null; confidence: MatchConfidence } {
  const hay = title.toLowerCase();
  const words = keyword.split(/\s+/).filter(Boolean);
  if (words.length === 0) return { score: 0, numberMatch: null, confidence: "check" };
  const found = (w: string) =>
    /^\d+$/.test(w) ? new RegExp(`(?<!\\d)${w}(?!\\d)`).test(hay) : hay.includes(w);
  const numbers = words.filter((w) => /\d/.test(w));
  const matched = words.filter(found).length;
  const score = matched / words.length;
  const numberMatch = numbers.length === 0 ? null : numbers.every(found);
  const confidence: MatchConfidence =
    score >= 0.99 && numberMatch !== false
      ? "strong"
      : score >= 0.6 && numberMatch === true
        ? "likely"
        : "check";
  return { score, numberMatch, confidence };
}

/**
 * The product id from what a person pastes: the page address
 * (`https://snkrdunk.com/en/trading-cards/98534?slide=right&query_id=...`, with or
 * without the language part) or just the number. Null when it is neither.
 */
export function parseProductRef(input: string): string | null {
  const text = input.trim();
  if (/^\d{1,12}$/.test(text)) return text;
  try {
    const url = new URL(text);
    if (url.hostname !== "snkrdunk.com" && url.hostname !== "www.snkrdunk.com")
      return null;
    const m = url.pathname.match(/\/trading-cards\/(\d{1,12})\/?$/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

/**
 * The only path this app ever requests from SNKRDUNK. The id must be digits, so a
 * stored value can never steer the request anywhere else.
 */
export function productPath(id: string): string {
  if (!/^\d{1,12}$/.test(id))
    throw new Error(`Not a SNKRDUNK product id: ${id}`);
  return `/en/trading-cards/${id}`;
}

export type ParsedPrice =
  | { kind: "price"; minor: number; currency: "USD" }
  | { kind: "none" } // "Out of Stock": nobody is selling that grade
  | { kind: "unknown"; text: string }; // a format we do not understand

/** "US $1,234~" -> 123400 USD cents; "Out of Stock" -> none; anything else -> unknown. */
export function parsePriceText(raw: string): ParsedPrice {
  const text = raw
    .replace(/&nbsp;| /g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (/^out of stock$/i.test(text)) return { kind: "none" };
  const m = text.match(
    /^US \$\s?(\d{1,3}(?:,\d{3})*|\d+)(?:\.(\d{1,2}))?\s?~?$/,
  );
  if (!m) return { kind: "unknown", text };
  const dollars = Number(m[1].replace(/,/g, ""));
  const cents = m[2] ? Number(m[2].padEnd(2, "0")) : 0;
  return { kind: "price", minor: dollars * 100 + cents, currency: "USD" };
}

/**
 * Every grade the page lists, label -> price. The page prints the list more than
 * once (purchase panel, wishlist sheet), so the first occurrence of a label wins.
 */
export function parseGradePrices(html: string): Map<string, ParsedPrice> {
  const out = new Map<string, ParsedPrice>();
  const patterns = [
    /purchase-card__size-cell-label-text[^>]*>([^<]+)<\/span>\s*<span[^>]*purchase-card__size-cell-price[^>]*>([^<]+)<\/span>/g,
    /wishlist-sheet__label[^>]*>([^<]+)<\/span>\s*<span[^>]*wishlist-sheet__price[^>]*>([^<]+)<\/span>/g,
  ];
  for (const re of patterns) {
    for (const m of html.matchAll(re)) {
      const label = m[1].trim();
      if (!out.has(label)) out.set(label, parsePriceText(m[2]));
    }
    if (out.size > 0) break;
  }
  return out;
}

/** The few HTML entities a page title uses: named ones and numeric (&#34; &#x27;). */
function decodeEntities(text: string): string {
  const named: Record<string, string> = { amp: "&", quot: '"', apos: "'", lt: "<", gt: ">", nbsp: " " };
  return text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (whole, body: string) => {
    if (body[0] === "#") {
      const code = body[1].toLowerCase() === "x" ? parseInt(body.slice(2), 16) : parseInt(body.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : whole;
    }
    return named[body.toLowerCase()] ?? whole;
  });
}

/** The card's name as the page titles it, without the site suffix. */
export function parseProductTitle(html: string): string | null {
  const m = html.match(/<title>([\s\S]*?)<\/title>/i);
  if (!m) return null;
  const title = decodeEntities(m[1].replace(/\s*\|\s*SNKRDUNK\s*$/i, ""))
    .replace(/\s+/g, " ")
    .trim();
  return title.length > 0 ? title : null;
}

export type SnkrdunkQuote =
  | {
      ok: true;
      title: string | null;
      minor: number;
      currency: "USD";
      grade: SnkrdunkGradeKey;
    }
  | {
      ok: false;
      reason: "no_grade" | "out_of_stock" | "unreadable";
      title: string | null;
      message: string;
    };

/** The ask for one grade on a fetched page, or why there isn't one. */
export function quoteForGrade(
  html: string,
  grade: SnkrdunkGradeKey,
): SnkrdunkQuote {
  const title = parseProductTitle(html);
  const label = gradeLabel(grade) as string;
  const prices = parseGradePrices(html);
  if (prices.size === 0) {
    return {
      ok: false,
      reason: "unreadable",
      title,
      message:
        "Could not find any prices on the SNKRDUNK page (its layout may have changed).",
    };
  }
  const found = prices.get(label);
  if (!found) {
    return {
      ok: false,
      reason: "no_grade",
      title,
      message: `This SNKRDUNK page has no "${label}" option.`,
    };
  }
  if (found.kind === "none") {
    return {
      ok: false,
      reason: "out_of_stock",
      title,
      message: `${label} is out of stock on SNKRDUNK (no asking price).`,
    };
  }
  if (found.kind === "unknown") {
    return {
      ok: false,
      reason: "unreadable",
      title,
      message: `Could not read the ${label} price "${found.text}" (only US dollar prices are supported).`,
    };
  }
  return {
    ok: true,
    title,
    minor: found.minor,
    currency: found.currency,
    grade,
  };
}
