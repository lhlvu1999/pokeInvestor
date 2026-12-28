/**
 * What sort of sealed product an item is, from its name, for comparing like with like across
 * your own holdings and purchases ("what do I pay for booster boxes against ETBs"). Broader than
 * `calc/sealed_type`, which keeps only the four kinds worth tracking against the catalogue's age
 * curves: this also names cases, tins, blisters, calendars and the many collection boxes, because
 * you buy those too.
 *
 * A name that fits nothing is "other". The order of the checks matters: a case of anything is a
 * case, and a mini tin display is a tin, not a display of boosters.
 */

import { isSlabName } from "./slab";

export type ProductKind =
  | "box"
  | "etb"
  | "bundle"
  | "case"
  | "tin"
  | "blister"
  | "calendar"
  | "collection"
  | "other";

export const PRODUCT_KIND_LABELS: Record<ProductKind, string> = {
  box: "Booster boxes",
  etb: "Elite Trainer Boxes",
  bundle: "Booster bundles",
  case: "Cases",
  tin: "Tins",
  blister: "Blister packs",
  calendar: "Calendars",
  collection: "Collections and boxes",
  other: "Other",
};

export function productKind(name: string): ProductKind {
  // A graded card is not a sealed product, whatever its name says ("... Special Illustration Rare
  // PSA 10" would otherwise read as a collection).
  if (isSlabName(name)) return "other";
  const n = name.toLowerCase();
  if (/\bcase\b/.test(n)) return "case";
  if (/\btin\b/.test(n)) return "tin";
  if (/elite trainer box/.test(n)) return "etb";
  if (/booster box|booster display/.test(n)) return "box";
  if (/booster bundle/.test(n)) return "bundle";
  // "2Blister" has no word break after the number.
  if (/blister/.test(n)) return "blister";
  if (/calendar/.test(n)) return "calendar";
  if (
    /collection|premium|poster|special|illustration|build box|\bex box\b/.test(
      n,
    )
  )
    return "collection";
  return "other";
}
