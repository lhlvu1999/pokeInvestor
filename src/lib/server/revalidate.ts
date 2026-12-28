/**
 * `revalidatePath` that does nothing when there is no page cache to refresh.
 *
 * Next.js throws if it is called outside a web request. The code that refreshes prices
 * runs inside one (a button, the cron route) and also from the command line
 * (`npm run refresh-prices`), where there are no cached pages to invalidate and the
 * call must not fail a run that has already written its prices. Any other error is still
 * raised. A plain module, not "use server".
 */

import { revalidatePath as nextRevalidatePath } from "next/cache";

/** The message Next raises when there is no request to attach the invalidation to. */
const NO_REQUEST = /static generation store missing/i;

export function revalidatePath(path: string, type?: "page" | "layout"): void {
  try {
    nextRevalidatePath(path, type);
  } catch (err) {
    if (err instanceof Error && NO_REQUEST.test(err.message)) return;
    throw err;
  }
}
