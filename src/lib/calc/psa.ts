/**
 * PSA certificate lookups (pure: no network, no database).
 *
 * PSA's public API (`GET /publicapi/cert/GetByCertNumber/{certNumber}`, bearer token)
 * answers a certificate number with the card's details. What is read from it is the
 * documented shape of `PublicPSACert` (see PSA's swagger spec): `Subject`, `Year`,
 * `Brand`, `CardNumber`, `Variety`, `CardGrade`, `GradeDescription`, `Category`,
 * `LabelType`, `ItemStatus`, `SpecID` and the population counts. Everything is read
 * defensively, because a lookup only ever fills in a form the person then reviews:
 * an unexpected value is left blank, never guessed at.
 *
 * The result is a starting point for a new slab item: its name (in the form the app
 * already uses, "slab psa 10 Charizard ex 201 JP"), card number, a note, and what to
 * search SNKRDUNK for.
 */

import { guessSnkrdunkGrade, type SnkrdunkGradeKey } from "./snkrdunk";

/** PSA's own page for a certificate. */
export function psaCertUrl(certNumber: string): string {
  return `https://www.psacard.com/cert/${certNumber}`;
}

/**
 * The certificate number from what a person types or pastes: the digits, or PSA's
 * verification page address (`https://www.psacard.com/cert/12345678/psa`). Null when it
 * is neither. Real numbers are 7 to 9 digits; a wider range is accepted and PSA says
 * whether it exists.
 */
export function parseCertNumber(input: string): string | null {
  const text = input.trim();
  const plain = text.replace(/[\s-]/g, "");
  if (/^\d{6,10}$/.test(plain)) return plain;
  try {
    const url = new URL(text);
    if (url.hostname !== "psacard.com" && url.hostname !== "www.psacard.com")
      return null;
    const m = url.pathname.match(/^\/cert\/(\d{6,10})(?:\/|$)/);
    return m ? m[1] : null;
  } catch {
    return null;
  }
}

export type PsaCert = {
  certNumber: string;
  year: string | null;
  brand: string | null;
  category: string | null;
  subject: string | null;
  cardNumber: string | null;
  variety: string | null;
  /** The grade as PSA words it, e.g. "GEM MT 10". */
  cardGrade: string | null;
  gradeDescription: string | null;
  labelType: string | null;
  itemStatus: string | null;
  /** Cards PSA has graded at this grade for this card, and at a higher grade. */
  totalPopulation: number | null;
  populationHigher: number | null;
};

export type PsaLookup =
  | { ok: true; cert: PsaCert }
  | {
      ok: false;
      reason: "invalid_cert" | "not_found" | "unreadable";
      message: string;
    };

const isRecord = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

/** A trimmed non-empty string (numbers are accepted as text), else null. */
function text(v: unknown): string | null {
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  if (typeof v !== "string") return null;
  const t = v.replace(/\s+/g, " ").trim();
  return t === "" ? null : t;
}

function count(v: unknown): number | null {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) && n >= 0 ? Math.round(n) : null;
}

/**
 * Read PSA's answer. PSA says a request that is not a valid number comes back as
 * `IsValidRequest: false` ("Invalid CertNo"), a valid number with no record as
 * `IsValidRequest: true` with "No data found", and a hit with "Request successful"
 * and the `PSACert` object.
 */
export function parsePsaResponse(json: unknown, certNumber: string): PsaLookup {
  if (!isRecord(json)) {
    return {
      ok: false,
      reason: "unreadable",
      message: "PSA answered with something unreadable.",
    };
  }
  if (json.IsValidRequest === false) {
    return {
      ok: false,
      reason: "invalid_cert",
      message: "PSA says that is not a valid certificate number.",
    };
  }
  const raw = json.PSACert;
  if (!isRecord(raw)) {
    // No card in the answer. That is "no such certificate" only when PSA says the
    // request itself was fine; any other shape is something this does not understand.
    const saidNoData =
      json.IsValidRequest === true ||
      /no data/i.test(typeof json.ServerMessage === "string" ? json.ServerMessage : "");
    return saidNoData
      ? {
          ok: false,
          reason: "not_found",
          message: `PSA has no record of certificate ${certNumber}.`,
        }
      : {
          ok: false,
          reason: "unreadable",
          message: "PSA answered with something unreadable.",
        };
  }
  const cert: PsaCert = {
    certNumber: text(raw.CertNumber) ?? certNumber,
    year: text(raw.Year),
    brand: text(raw.Brand),
    category: text(raw.Category),
    subject: text(raw.Subject),
    cardNumber: text(raw.CardNumber),
    variety: text(raw.Variety),
    cardGrade: text(raw.CardGrade),
    gradeDescription: text(raw.GradeDescription),
    labelType: text(raw.LabelType),
    itemStatus: text(raw.ItemStatus),
    totalPopulation: count(raw.TotalPopulation),
    populationHigher: count(raw.PopulationHigher),
  };
  if (!cert.subject && !cert.cardGrade && !cert.gradeDescription) {
    return {
      ok: false,
      reason: "unreadable",
      message: "PSA's answer had no card details in it.",
    };
  }
  return { ok: true, cert };
}

/**
 * The numeric grade in PSA's wording ("GEM MT 10" -> "10", "NM-MT 8.5" -> "8.5"), or
 * null for a grade with no number (an authentic-only slab). Looks at the grade first,
 * then its description.
 */
export function gradeNumber(
  cert: Pick<PsaCert, "cardGrade" | "gradeDescription">,
): string | null {
  for (const field of [cert.cardGrade, cert.gradeDescription]) {
    const m = field?.match(/(?<![\d.])(10|[1-9](?:\.5)?)(?![\d.])/);
    if (m) return m[1];
  }
  return null;
}

/** True for a Japanese-language card, as PSA files it ("POKEMON JAPANESE SV2A-..."). */
export function isJapanese(cert: Pick<PsaCert, "brand" | "category">): boolean {
  return /\bjapan(ese)?\b/i.test(`${cert.brand ?? ""} ${cert.category ?? ""}`);
}

/** Words that keep their own capitals in a card name. */
const KEEP_UPPER = new Set(["VMAX", "VSTAR", "GX", "V", "VUNION", "BREAK"]);

/**
 * PSA writes the subject in capitals ("CHARIZARD EX"). Rewritten the way names are
 * usually typed: "Charizard ex", "Giratina VSTAR", "N's Reshiram". "EX" is lower case
 * on the modern cards (2023 on) and capitals on the older ones.
 */
export function titleCaseSubject(
  subject: string,
  year: string | null = null,
): string {
  const modern = Number(year) >= 2023;
  return subject
    .trim()
    .split(/\s+/)
    .map((word) => {
      const upper = word.toUpperCase();
      if (KEEP_UPPER.has(upper)) return upper;
      if (upper === "EX") return modern ? "ex" : "EX";
      return word
        .toLowerCase()
        .replace(/(^|[-'’./])([a-z])/g, (_m, sep: string, ch: string) =>
          // "N's" keeps the s lower case; "Mr. Mime" and "Ho-Oh" capitalise each part.
          sep === "'" || sep === "’" ? sep + ch : sep + ch.toUpperCase(),
        );
    })
    .join(" ");
}

/** The card's name and number as people search for it: "Charizard ex 201". */
export function searchTextFor(cert: PsaCert): string {
  const name = cert.subject ? titleCaseSubject(cert.subject, cert.year) : "";
  return [name, cert.cardNumber].filter(Boolean).join(" ");
}

/**
 * The item name in the form the app already uses for slabs, e.g.
 * "slab psa 10 Charizard ex 201 JP". A grade with no number is written as PSA words it.
 */
export function slabName(cert: PsaCert): string {
  const grade =
    gradeNumber(cert) ??
    (cert.gradeDescription ?? cert.cardGrade ?? "").toLowerCase();
  return [
    "slab",
    "psa",
    grade,
    searchTextFor(cert),
    isJapanese(cert) ? "JP" : "",
  ]
    .filter((p) => p !== "")
    .join(" ");
}

/** A one-line description for the note: where the details came from. */
export function certNote(cert: PsaCert): string {
  const parts = [
    `PSA cert ${cert.certNumber}`,
    cert.year,
    cert.brand,
    cert.variety,
    cert.cardGrade,
  ].filter((p): p is string => Boolean(p));
  return parts.join(" · ");
}

/** The SNKRDUNK grade bucket this slab falls in, or null when its grade has no number. */
export function snkrdunkGradeFor(cert: PsaCert): SnkrdunkGradeKey | null {
  return guessSnkrdunkGrade(slabName(cert));
}
