/**
 * A slab's price at each grade (pure: no network, no database).
 *
 * The SNKRDUNK page a slab is linked to already lists the lowest ask for every grade
 * of that card ("PSA 10 / US $115~", "PSA 9 / US $48~", ...). A slab is priced from
 * one of those rows. Laid side by side they show two things the single number hides:
 * how much of the price is the grade (the step to the next grade down), and whether the
 * slab's own row is believable next to its neighbours. A PSA 10 asking less than a PSA 9
 * is not a bargain, it is a listing that is cheap, mislabeled, or for another card.
 *
 * These are asking prices (the cheapest one listed), not sales, and only the grades the
 * page prints are shown.
 */

import {
  SNKRDUNK_GRADES,
  type ParsedPrice,
  type SnkrdunkGradeKey,
} from "./snkrdunk";

export type LadderRow = {
  key: SnkrdunkGradeKey;
  label: string;
  /** "ask": a lowest ask; "none": out of stock; "unknown": a price the app cannot read. */
  state: "ask" | "none" | "unknown";
  /** The lowest ask in US cents when `state` is "ask". */
  cents: number | null;
  /** This is the grade the slab is linked at. */
  yours: boolean;
};

/** Each grading company's grades, best first: a slab is compared within its own company. */
const FAMILIES: ReadonlyArray<ReadonlyArray<SnkrdunkGradeKey>> = [
  ["psa_10", "psa_9", "psa_8_below"],
  ["bgs_10_black", "bgs_10_gold", "bgs_9_5", "bgs_9_below"],
  ["ars_10_plus", "ars_10", "ars_9", "ars_8_below"],
  ["other_grading_company"],
];

/**
 * The grades the page lists, in the app's usual order, each with its ask. A label the
 * app does not know is left out, and so is a grade the page does not list at all.
 */
export function buildLadder(
  prices: ReadonlyMap<string, ParsedPrice>,
  yourGrade: string | null,
): LadderRow[] {
  const rows: LadderRow[] = [];
  for (const g of SNKRDUNK_GRADES) {
    const p = prices.get(g.label);
    if (!p) continue;
    rows.push({
      key: g.key,
      label: g.label,
      state: p.kind === "price" ? "ask" : p.kind,
      cents: p.kind === "price" ? p.minor : null,
      yours: g.key === yourGrade,
    });
  }
  return rows;
}

export type LadderNote = {
  /** "inverted" is the one that asks for a look; the rest just say what the page shows. */
  kind: "step" | "inverted" | "missing";
  text: string;
};

/** 2.4 -> "2.4×", 12.6 -> "13×". */
export function ratioText(r: number): string {
  return `${r >= 10 ? Math.round(r) : r.toFixed(1)}×`;
}

/**
 * What the ladder says about the slab's own row: how far above the next grade down it
 * asks, how far below the next grade up, and when it asks less than a lower grade.
 * Neighbours are the nearest grades of the same company that have an ask.
 */
export function ladderNotes(rows: readonly LadderRow[]): LadderNote[] {
  const mine = rows.find((r) => r.yours);
  if (!mine) return [];
  if (mine.state === "none") {
    return [
      {
        kind: "missing",
        text: `Nobody is selling ${mine.label} right now, so there is no ask to price this slab from.`,
      },
    ];
  }
  if (mine.state === "unknown" || mine.cents == null) {
    return [
      {
        kind: "missing",
        text: `The ${mine.label} price on the page could not be read.`,
      },
    ];
  }

  const family = FAMILIES.find((f) => f.includes(mine.key));
  if (!family) return [];
  const at = family.indexOf(mine.key);
  const ask = (key: SnkrdunkGradeKey) => {
    const r = rows.find((x) => x.key === key);
    return r && r.state === "ask" && r.cents != null && r.cents > 0 ? r : null;
  };
  const lower =
    family
      .slice(at + 1)
      .map(ask)
      .find((r) => r !== null) ?? null;
  const higher =
    family
      .slice(0, at)
      .reverse()
      .map(ask)
      .find((r) => r !== null) ?? null;

  const notes: LadderNote[] = [];
  if (lower) {
    const r = mine.cents / lower.cents!;
    if (r < 1) {
      notes.push({
        kind: "inverted",
        text: `The ${mine.label} ask is below the ${lower.label} ask. A cheap or mislabeled listing may be setting it, so look at the card page before trusting the price.`,
      });
    } else {
      notes.push({
        kind: "step",
        text: `${mine.label} asks ${ratioText(r)} the ${lower.label} ask.`,
      });
    }
  }
  if (higher) {
    const r = higher.cents! / mine.cents;
    if (r < 1) {
      // The same fact as above, seen from the other side: the better grade asks less.
      notes.push({
        kind: "inverted",
        text: `The ${higher.label} ask is below the ${mine.label} ask. A cheap or mislabeled listing may be setting it, so look at the card page before trusting the price.`,
      });
    } else {
      notes.push({
        kind: "step",
        text: `${higher.label} asks ${ratioText(r)} this grade's ask.`,
      });
    }
  }
  return notes;
}
