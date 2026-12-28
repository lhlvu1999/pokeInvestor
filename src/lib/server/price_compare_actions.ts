"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import type { ActionResult } from "./items";
import { refreshUsComparisons, type ComparisonRun } from "./price_compare";

const targetsSchema = z
  .array(z.object({ id: z.string().uuid(), kind: z.enum(["item", "watch"]) }))
  .min(1)
  .max(10);

/**
 * Look up the US asking price (eBay) of a few slabs or watched cards, for the Japan vs US view. The page
 * sends a handful at a time so progress is live and a run can be stopped. Read-only for
 * valuation: it never writes a market price.
 */
export async function lookUpUsPrices(
  targets: { id: string; kind: "item" | "watch" }[],
  force = false,
): Promise<ActionResult<ComparisonRun>> {
  const parsed = targetsSchema.safeParse(targets);
  if (!parsed.success) return { ok: false, error: "Nothing to look up." };
  const run = await refreshUsComparisons(parsed.data, { force });
  revalidatePath("/analytics/jp-us");
  return { ok: true, data: run };
}
