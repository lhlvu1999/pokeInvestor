/**
 * Splitting one price across several products bought together.
 *
 * A collection or a lot is paid for once, but each product has to be recorded as its own
 * purchase with its own cost (profit on a later sale, and the cost of what you still hold,
 * both come from it). So the price is divided between the lines. Two ways:
 *
 *   by value  each line takes a share in proportion to what its units are worth
 *             (quantity × value each), the usual way to cost a lot: a slab worth ten times a
 *             box carries about ten times the cost, and a lot bought at 70% of its worth is
 *             70% of each line's worth.
 *   by units  the same cost for every unit, when nothing is known about their worth.
 *
 * Everything is integer minor units of one currency. The shares always add up to the price
 * exactly (largest remainder), so recording them leaves your books with the amount you paid,
 * not a few units more or less. The shipping is divided the same way and kept as the part of
 * each line's cost that is shipping, as it is on a single purchase.
 */

export type SplitBasis = "value" | "units";

export type BundleLine = {
  /** Whole units of this product in the bundle. */
  quantity: number;
  /** What one unit is worth (minor units); null or 0 = not known. Used to split by value. */
  unitValue: number | null;
};

export type SplitLine = {
  /** This line's share of the goods price. */
  goods: number;
  /** Its share of the shipping. */
  shipping: number;
  /** goods + shipping: what the purchase is recorded at. */
  total: number;
  /** total ÷ quantity, rounded. For reading only: the total is what is stored. */
  perUnit: number;
  /** This line's share of everything paid, 0..1. */
  share: number;
  /** goods ÷ the line's worth at the stated value; null when its value is not known. */
  paidFraction: number | null;
};

export type SplitFailure =
  | { ok: false; reason: "no_lines"; message: string }
  | { ok: false; reason: "bad_amount"; message: string }
  | { ok: false; reason: "bad_quantity"; message: string; lines: number[] }
  | { ok: false; reason: "missing_value"; message: string; lines: number[] };

export type SplitResult =
  | {
      ok: true;
      basis: SplitBasis;
      lines: SplitLine[];
      goods: number;
      shipping: number;
      total: number;
      /** Σ quantity × value, when every line has a value; else null. */
      worth: number | null;
      /** goods ÷ worth: how much of its worth the lot cost; null when worth is unknown. */
      paidFraction: number | null;
    }
  | SplitFailure;

/**
 * Divide `total` between lines in proportion to `weights`, in whole minor units, so the
 * parts add up to `total` exactly. Each part is rounded down, then the units left over go
 * one each to the parts with the biggest fractional remainders (the earlier line wins a
 * tie, so the same input always splits the same way). All weights zero = an equal split.
 *
 * Done in BigInt: a price in a zero-decimal currency times a worth in the millions would
 * pass 2^53 in plain numbers.
 */
export function allocate(
  total: number,
  weights: ReadonlyArray<number>,
): number[] {
  const n = weights.length;
  if (n === 0) return [];
  if (!Number.isSafeInteger(total) || total < 0) {
    throw new RangeError("total must be a non-negative whole number");
  }
  // (BigInt() calls, not 0n literals: the build targets ES2017, which has no literal form.)
  const zero = BigInt(0);
  const one = BigInt(1);
  let w = weights.map((x) => BigInt(Math.max(0, Math.round(x))));
  let sum = w.reduce((a, b) => a + b, zero);
  if (sum === zero) {
    w = weights.map(() => one);
    sum = BigInt(n);
  }
  const t = BigInt(total);
  const parts = w.map((x) => (t * x) / sum);
  const remainders = w.map((x) => (t * x) % sum);
  const left = Number(t - parts.reduce((a, b) => a + b, zero));
  const order = remainders
    .map((r, i) => ({ r, i }))
    .sort((a, b) => (a.r === b.r ? a.i - b.i : a.r > b.r ? -1 : 1));
  for (let k = 0; k < left; k++) parts[order[k].i] += one;
  return parts.map(Number);
}

const isAmount = (x: number) => Number.isSafeInteger(x) && x >= 0;

export function splitBundle(input: {
  /** What was paid for the goods (minor units), without shipping. */
  goods: number;
  /** Shipping on the whole purchase, 0 if none. */
  shipping: number;
  lines: ReadonlyArray<BundleLine>;
  basis: SplitBasis;
}): SplitResult {
  const { goods, shipping, lines, basis } = input;
  if (lines.length === 0) {
    return {
      ok: false,
      reason: "no_lines",
      message: "Add the products that came in the bundle.",
    };
  }
  if (!isAmount(goods) || !isAmount(shipping)) {
    return {
      ok: false,
      reason: "bad_amount",
      message: "The price and the shipping must be amounts of zero or more.",
    };
  }
  const badQty = lines.flatMap((l, i) =>
    Number.isInteger(l.quantity) && l.quantity >= 1 ? [] : [i],
  );
  if (badQty.length > 0) {
    return {
      ok: false,
      reason: "bad_quantity",
      message: "Every quantity must be a whole number, at least 1.",
      lines: badQty,
    };
  }
  const known = (l: BundleLine) => l.unitValue != null && l.unitValue > 0;
  if (basis === "value") {
    const missing = lines.flatMap((l, i) => (known(l) ? [] : [i]));
    if (missing.length > 0) {
      return {
        ok: false,
        reason: "missing_value",
        message:
          missing.length === 1
            ? "One product has no value to split by. Enter what it is worth, or split by units."
            : `${missing.length} products have no value to split by. Enter what they are worth, or split by units.`,
        lines: missing,
      };
    }
  }

  const weights = lines.map((l) =>
    basis === "value" ? l.quantity * (l.unitValue as number) : l.quantity,
  );
  const goodsShares = allocate(goods, weights);
  const shippingShares = allocate(shipping, weights);
  const total = goods + shipping;

  const allKnown = lines.every(known);
  const worth = allKnown
    ? lines.reduce((s, l) => s + l.quantity * (l.unitValue as number), 0)
    : null;

  const out: SplitLine[] = lines.map((l, i) => {
    const lineTotal = goodsShares[i] + shippingShares[i];
    return {
      goods: goodsShares[i],
      shipping: shippingShares[i],
      total: lineTotal,
      perUnit: Math.round(lineTotal / l.quantity),
      share: total > 0 ? lineTotal / total : 1 / lines.length,
      paidFraction: known(l)
        ? goodsShares[i] / (l.quantity * (l.unitValue as number))
        : null,
    };
  });

  return {
    ok: true,
    basis,
    lines: out,
    goods,
    shipping,
    total,
    worth,
    paidFraction: worth != null && worth > 0 ? goods / worth : null,
  };
}

/**
 * The note kept on each purchase a bundle was split into, so History shows they belong
 * together: "Bundle purchase · 2 of 5 items · ₫5,000,000 in all", then your own words.
 */
export const BUNDLE_NOTE_PREFIX = "Bundle purchase";

export function bundleNote(args: {
  position: number;
  count: number;
  totalText: string;
  note?: string | null;
}): string {
  const head = `${BUNDLE_NOTE_PREFIX} · ${args.position} of ${args.count} items · ${args.totalText} in all`;
  const own = args.note?.trim();
  return own ? `${head}\n${own}` : head;
}
