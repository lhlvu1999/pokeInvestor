/**
 * Everything that decides whether a bundle purchase can be recorded, and as what, without
 * touching the database: the amounts parsed, the price divided (calc/bundle_split), each
 * product's own history checked, and the purchases to insert worked out. The server action
 * only loads the histories, asks this, and writes what it returns, so these rules can be
 * tested directly and the page's numbers cannot differ from what is saved.
 */

import {
  InsufficientHoldingsError,
  MixedCurrencyError,
  computeHoldings,
} from "./holdings";
import { bundleNote, splitBundle, type SplitBasis } from "./bundle_split";
import {
  formatAmount,
  isSupportedCurrency,
  parseAmountLoose,
} from "@/lib/currency";

/** One product's existing purchases and sales, as computeHoldings reads them. */
export type ProductHistory = Parameters<typeof computeHoldings>[0];

export type BundleRequest = {
  lines: ReadonlyArray<{
    itemId: string;
    quantity: number;
    /** What one unit is worth, as typed ("2.5k" works); blank = not known. */
    unitValue?: string;
  }>;
  /** What was paid for the goods, as typed. */
  goods: string;
  /** Shipping on the whole purchase, as typed; blank = none. */
  shipping?: string;
  basis: SplitBasis;
  currency: string;
  occurredAt: Date;
  /** False = paid for but still on the way. Defaults to received. */
  received?: boolean;
  note?: string;
};

export type PlannedBuy = {
  type: "buy";
  itemId: string;
  quantity: number;
  finalValueCents: number;
  shippingCents: number | null;
  currency: string;
  occurredAt: Date;
  note: string;
  status: "pending" | "received";
};

export type BundlePlan =
  | { ok: true; buys: PlannedBuy[]; totalMinor: number; currency: string }
  | { ok: false; error: string };

export function planBundlePurchase(
  req: BundleRequest,
  known: {
    /** The names of the products that exist, by id. A product missing here is gone. */
    names: ReadonlyMap<string, string>;
    /** Each product's existing transactions, by id (none = no entry). */
    histories: ReadonlyMap<string, ProductHistory>;
  },
): BundlePlan {
  const fail = (error: string): BundlePlan => ({ ok: false, error });
  const { lines, basis } = req;

  if (lines.length < 2) {
    return fail(
      "A bundle has at least two products. For one, use New transaction.",
    );
  }
  if (Number.isNaN(req.occurredAt.getTime())) return fail("Invalid date");
  const currency = req.currency.toUpperCase();
  if (!isSupportedCurrency(currency))
    return fail(`Unsupported currency: ${currency}`);

  const ids = lines.map((l) => l.itemId);
  if (new Set(ids).size !== ids.length) {
    return fail(
      "Each product can appear only once in a bundle. Add the units together.",
    );
  }

  let goods: number;
  let shipping = 0;
  const unitValues: (number | null)[] = [];
  try {
    goods = parseAmountLoose(req.goods, currency);
    if (req.shipping && req.shipping.trim() !== "") {
      shipping = parseAmountLoose(req.shipping, currency);
    }
    for (const l of lines) {
      const v = l.unitValue?.trim();
      unitValues.push(v ? parseAmountLoose(v, currency) : null);
    }
  } catch (err) {
    return fail(err instanceof Error ? err.message : "Invalid amount");
  }
  if (goods < 0) return fail("The price cannot be negative");
  if (shipping < 0) return fail("Shipping cannot be negative");

  const split = splitBundle({
    goods,
    shipping,
    lines: lines.map((l, i) => ({
      quantity: l.quantity,
      unitValue: unitValues[i],
    })),
    basis,
  });
  if (!split.ok) return fail(split.message);

  for (const id of ids) {
    if (!known.names.has(id))
      return fail("A product in the bundle no longer exists.");
  }

  const status: "pending" | "received" =
    req.received === false ? "pending" : "received";
  const totalText = formatAmount(split.total, currency);
  const buys: PlannedBuy[] = [];
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const s = split.lines[i];
    const name = known.names.get(l.itemId) ?? "A product";
    const history = known.histories.get(l.itemId) ?? [];
    // A product keeps one currency for life: a bundle in another one cannot include it.
    if (history.length > 0 && history[0].currency !== currency) {
      return fail(
        `${name} is tracked in ${history[0].currency}, so it can't be part of a ${currency} purchase.`,
      );
    }
    const buy: PlannedBuy = {
      type: "buy",
      itemId: l.itemId,
      quantity: l.quantity,
      finalValueCents: s.total,
      shippingCents: s.shipping > 0 ? s.shipping : null,
      currency,
      occurredAt: req.occurredAt,
      note: bundleNote({
        position: i + 1,
        count: lines.length,
        totalText,
        note: req.note,
      }),
      status,
    };
    try {
      computeHoldings([
        ...history,
        {
          type: "buy",
          quantity: buy.quantity,
          finalValueCents: buy.finalValueCents,
          shippingCents: buy.shippingCents,
          occurredAt: buy.occurredAt,
          currency,
          lotId: null,
          status,
        },
      ]);
    } catch (err) {
      if (
        err instanceof InsufficientHoldingsError ||
        err instanceof MixedCurrencyError
      ) {
        return fail(`${name}: ${err.message}`);
      }
      throw err;
    }
    buys.push(buy);
  }

  return { ok: true, buys, totalMinor: split.total, currency };
}
