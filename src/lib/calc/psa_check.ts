/**
 * Checking a slab you already own against its PSA certificate (pure: no network, no
 * database).
 *
 * Slab names are typed by hand, so a grade or a card number can be wrong, and a wrong
 * grade is not cosmetic: a slab linked to SNKRDUNK is priced from the ask for the grade
 * it is linked at. Given PSA's record of the certificate, this lists what disagrees
 * with the item.
 *
 * Two levels, on purpose. A **mismatch** is something that is plainly different (the
 * name says PSA 10, PSA graded it 9). Something merely **unclear** is only worth a look
 * (the name leaves out the card number, or spells the subject differently): names are
 * free text, and so is PSA's wording of brands and subjects, so those are never called
 * wrong outright.
 */

import {
  gradeNumber,
  isJapanese,
  slabName,
  snkrdunkGradeFor,
  titleCaseSubject,
  type PsaCert,
} from "./psa";
import { gradeLabel, type SnkrdunkGradeKey } from "./snkrdunk";

export type CheckItem = {
  name: string;
  cardNumber: string | null;
  /** The SNKRDUNK grade bucket the item is linked at, if it is linked. */
  snkrdunkGrade: string | null;
};

export type FindingKind =
  "grade" | "number" | "subject" | "language" | "snkrdunk_grade";

export type Finding = {
  kind: FindingKind;
  level: "mismatch" | "unclear";
  message: string;
};

export type Verdict = "match" | "check" | "mismatch";

export type CheckResult = {
  verdict: Verdict;
  findings: Finding[];
  /** The name in the app's slab form, from PSA's details. */
  suggestedName: string;
  /** The SNKRDUNK grade bucket PSA's grade falls in; null when it has no number. */
  suggestedSnkrdunkGrade: SnkrdunkGradeKey | null;
};

/** The grader and grade a slab's name claims ("slab psa 10 …", "psa10", "BGS 9.5"). */
const GRADE_IN_NAME = /\b(psa|bgs|cgc|sgc|ars)\s*(10|\d(?:\.5)?)\b/i;

export function gradeInName(
  name: string,
): { grader: string; grade: string } | null {
  const m = name.match(GRADE_IN_NAME);
  return m ? { grader: m[1].toLowerCase(), grade: m[2] } : null;
}

/** "SWSH050" -> "SWSH50", "044" -> "44", "201/165" -> "201": comparable card numbers. */
export function normalizeNumber(raw: string): string {
  const first = raw.split("/")[0].trim().toUpperCase().replace(/[\s-]/g, "");
  const m = first.match(/^([A-Z]*)0*(\d+)$/);
  return m ? `${m[1]}${m[2]}` : first;
}

/** Every card-number-looking token in a name, once the grade phrase is taken out. */
export function numbersInName(name: string): string[] {
  const text = name.replace(GRADE_IN_NAME, " ");
  const out: string[] = [];
  for (const m of text.matchAll(
    /(?<![A-Za-z0-9])([A-Za-z]{0,5}\d{1,4})(?:\/[A-Za-z0-9-]+)?(?![A-Za-z0-9])/g,
  )) {
    out.push(normalizeNumber(m[1]));
  }
  return out;
}

const letters = (n: string) => n.replace(/\d/g, "");
const digits = (n: string) => n.replace(/\D/g, "");

/** Same number, allowing PSA to leave off a "SWSH"-style prefix the name has (or the reverse). */
export function sameNumber(a: string, b: string): boolean {
  if (a === b) return true;
  return digits(a) === digits(b) && (letters(a) === "" || letters(b) === "");
}

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKC")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

/** How much of PSA's subject shows up in the name: 1 = every word. */
function subjectCoverage(subject: string, name: string): number {
  const need = words(subject);
  if (need.length === 0) return 1;
  const have = new Set(words(name));
  return need.filter((w) => have.has(w)).length / need.length;
}

const JP_IN_NAME = /\b(jp|jap|japan|japanese)\b/i;

/** What disagrees between an item and PSA's record of its certificate. */
export function checkSlab(item: CheckItem, cert: PsaCert): CheckResult {
  const findings: Finding[] = [];
  const add = (f: Finding) => findings.push(f);

  // Grade.
  const claimed = gradeInName(item.name);
  const real = gradeNumber(cert);
  if (claimed && claimed.grader !== "psa") {
    add({
      kind: "grade",
      level: "mismatch",
      message: `The name says ${claimed.grader.toUpperCase()} ${claimed.grade}, but this is a PSA certificate.`,
    });
  } else if (claimed && real) {
    if (Number(claimed.grade) !== Number(real)) {
      add({
        kind: "grade",
        level: "mismatch",
        message: `The name says PSA ${claimed.grade}, but PSA graded it ${real}${cert.cardGrade ? ` (${cert.cardGrade})` : ""}.`,
      });
    }
  } else if (!claimed) {
    add({
      kind: "grade",
      level: "unclear",
      message: real
        ? `The name does not say the grade. PSA graded it ${real}.`
        : "The name does not say the grade.",
    });
  } else if (!real) {
    add({
      kind: "grade",
      level: "unclear",
      message: `PSA's grade has no number${cert.cardGrade ? ` (${cert.cardGrade})` : ""}, so it cannot be compared with PSA ${claimed.grade}.`,
    });
  }

  // Card number.
  if (cert.cardNumber) {
    const psa = normalizeNumber(cert.cardNumber);
    const candidates = numbersInName(item.name);
    if (item.cardNumber) candidates.push(normalizeNumber(item.cardNumber));
    if (candidates.length === 0) {
      add({
        kind: "number",
        level: "unclear",
        message: `The name has no card number. PSA has #${cert.cardNumber}.`,
      });
    } else if (!candidates.some((c) => sameNumber(c, psa))) {
      add({
        kind: "number",
        level: "mismatch",
        message: `PSA has card number ${cert.cardNumber}, but the name has ${[...new Set(candidates)].join(", ")}.`,
      });
    }
  }

  // Subject.
  if (cert.subject && subjectCoverage(cert.subject, item.name) < 0.6) {
    add({
      kind: "subject",
      level: "unclear",
      message: `PSA lists the card as "${titleCaseSubject(cert.subject, cert.year)}", which the name does not match.`,
    });
  }

  // Language (PSA's wording of the brand is not guaranteed, so never a hard mismatch).
  const jpName = JP_IN_NAME.test(item.name);
  if (isJapanese(cert) && !jpName) {
    add({
      kind: "language",
      level: "unclear",
      message: "PSA files it as Japanese, but the name does not say JP.",
    });
  } else if (!isJapanese(cert) && jpName && cert.brand) {
    add({
      kind: "language",
      level: "unclear",
      message: `The name says JP, but PSA's brand is "${cert.brand}".`,
    });
  }

  // The SNKRDUNK link: priced at the grade it is linked at, whatever the name says.
  const suggestedSnkrdunkGrade = snkrdunkGradeFor(cert);
  if (
    item.snkrdunkGrade &&
    suggestedSnkrdunkGrade &&
    item.snkrdunkGrade !== suggestedSnkrdunkGrade
  ) {
    add({
      kind: "snkrdunk_grade",
      level: "mismatch",
      message: `It is linked to SNKRDUNK at ${gradeLabel(item.snkrdunkGrade) ?? item.snkrdunkGrade}, so it is priced at that grade, but PSA graded it ${gradeLabel(suggestedSnkrdunkGrade) ?? suggestedSnkrdunkGrade}.`,
    });
  }

  const verdict: Verdict = findings.some((f) => f.level === "mismatch")
    ? "mismatch"
    : findings.length > 0
      ? "check"
      : "match";
  return {
    verdict,
    findings,
    suggestedName: slabName(cert),
    suggestedSnkrdunkGrade,
  };
}
