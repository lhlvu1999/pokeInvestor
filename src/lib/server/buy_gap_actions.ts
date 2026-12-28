"use server";

import { revalidatePath } from "next/cache";
import { loadDayRates } from "./fx_history";
import { getBuyGaps } from "./buy_gaps";
import type { ActionResult } from "./items";

/**
 * Fetch and keep the exchange rates for the days of your purchases that can be compared
 * with TCGplayer's catalogue price. Only ever run when you ask: it requests one public
 * rate file per day (the URL names the day; nothing else about you is sent).
 */
export async function loadRatesForBuyGaps(): Promise<
  ActionResult<{ asked: number; stillMissing: number }>
> {
  const { needsRates } = await getBuyGaps();
  if (needsRates.days.length === 0)
    return { ok: true, data: { asked: 0, stillMissing: 0 } };
  await loadDayRates(needsRates.days);
  const after = await getBuyGaps();
  revalidatePath("/analytics/buying");
  // The same stored rates also complete the sales comparison.
  revalidatePath("/analytics/realizable");
  revalidatePath("/");
  return {
    ok: true,
    data: {
      asked: needsRates.days.length,
      stillMissing: after.needsRates.buys,
    },
  };
}
