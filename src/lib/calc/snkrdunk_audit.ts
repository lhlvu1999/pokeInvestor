/**
 * Checking a slab's SNKRDUNK link against the card's title (pure: no network, no
 * database).
 *
 * A slab linked to SNKRDUNK is priced from the card page it is linked to, so a link to
 * the wrong card (a different number, a neighbouring card in the set) quietly gives the
 * slab the wrong price. SNKRDUNK's page prints the card's title ("Charizard ex SAR
 * [SV2a 201/165](…)"), and the app reads it on every refresh. This compares that title
 * with the slab's name and card number.
 *
 * As with the PSA check, only a plainly different card number is a **mismatch**: names
 * are free text on both sides, so a name that reads differently is only **unclear**.
 */

import {
  normalizeNumber,
  numbersInName,
  sameNumber,
} from "./psa_check";

export type LinkAuditInput = {
  name: string;
  cardNumber: string | null;
  /** The linked card's title as read from SNKRDUNK; null when not read yet. */
  title: string | null;
};

export type LinkAuditFinding = {
  kind: "number" | "subject";
  level: "mismatch" | "unclear";
  message: string;
};

export type LinkAuditStatus = "no_title" | "ok" | "check" | "mismatch";

export type LinkAudit = {
  status: LinkAuditStatus;
  findings: LinkAuditFinding[];
};

/**
 * The card numbers a SNKRDUNK title carries. The numerator of "201/165" counts; when a
 * title has such pairs, loose numbers elsewhere in it (a set called "Card 151") are
 * not mistaken for the card's number.
 */
export function numbersInTitle(title: string): string[] {
  const pairs = [
    ...title.matchAll(/(?<![A-Za-z0-9])([A-Za-z]{0,5}\d{1,4})\/(?:[A-Za-z0-9-]+)/g),
  ].map((m) => normalizeNumber(m[1]));
  return pairs.length > 0 ? pairs : numbersInName(title);
}

/** Words in a slab's name that say nothing about which card it is. */
const NOISE = new Set([
  "slab",
  "slabbed",
  "graded",
  "psa",
  "bgs",
  "cgc",
  "sgc",
  "ars",
  "jp",
  "jap",
  "japan",
  "japanese",
]);

const words = (s: string) =>
  s
    .toLowerCase()
    .normalize("NFKC")
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .split(" ")
    .filter(Boolean);

/** Card-type words many different cards share: they do not say which card it is. */
const CARD_TYPE = new Set(["ex", "gx", "v", "vmax", "vstar", "vunion", "break", "mega", "m", "tag", "team"]);

/**
 * The name's card words: no grader, no language, no grade or card numbers, and no
 * card-type word ("ex", "VSTAR") unless that is all there is.
 */
function cardWords(name: string): string[] {
  const all = words(name).filter(
    (w) => !NOISE.has(w) && !/^\d+$/.test(w) && !/^(psa|bgs)\d/.test(w),
  );
  const distinctive = all.filter((w) => !CARD_TYPE.has(w));
  return distinctive.length > 0 ? distinctive : all;
}

/** How much of the slab's card name shows up in the title: 1 = every word. */
export function nameCoverage(name: string, title: string): number {
  const need = cardWords(name);
  if (need.length === 0) return 1;
  const have = new Set(words(title));
  return need.filter((w) => have.has(w)).length / need.length;
}

export function auditLink(input: LinkAuditInput): LinkAudit {
  const title = input.title?.trim() ?? "";
  if (title === "") return { status: "no_title", findings: [] };

  const findings: LinkAuditFinding[] = [];

  const mine = numbersInName(input.name);
  if (input.cardNumber) mine.push(normalizeNumber(input.cardNumber));
  const theirs = numbersInTitle(title);
  if (mine.length > 0 && theirs.length > 0) {
    if (!mine.some((a) => theirs.some((b) => sameNumber(a, b)))) {
      findings.push({
        kind: "number",
        level: "mismatch",
        message: `The slab's card number is ${[...new Set(mine)].join(", ")}, but the SNKRDUNK card is ${[...new Set(theirs)].join(", ")}.`,
      });
    }
  }

  if (nameCoverage(input.name, title) < 0.5) {
    findings.push({
      kind: "subject",
      level: "unclear",
      message: "The card's name on SNKRDUNK does not look like the slab's name.",
    });
  }

  const status: LinkAuditStatus = findings.some((f) => f.level === "mismatch")
    ? "mismatch"
    : findings.length > 0
      ? "check"
      : "ok";
  return { status, findings };
}

export type AuditSummary = {
  mismatch: number;
  check: number;
  ok: number;
  noTitle: number;
};

export function summarizeAudits(audits: ReadonlyArray<LinkAudit>): AuditSummary {
  const count = (s: LinkAuditStatus) => audits.filter((a) => a.status === s).length;
  return {
    mismatch: count("mismatch"),
    check: count("check"),
    ok: count("ok"),
    noTitle: count("no_title"),
  };
}
