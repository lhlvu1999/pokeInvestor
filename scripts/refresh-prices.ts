/**
 * Refreshes market prices for the items you hold, from the command line.
 *
 *   npm run refresh-prices
 *
 * It does what "Update all prices" does and what the scheduled route does (TCGplayer for
 * items in the catalogue, SNKRDUNK for linked slabs, eBay for the rest; an item priced in the
 * last hour is left alone; an estimate that jumps is held for your review; the reason an item
 * could not be priced is kept on it), but needs no running web app and no CRON_TOKEN: it
 * reads .env, talks to the database and the price sources directly. Put it on a timer (see
 * "Refreshing prices on a schedule" in the README) and your prices, alerts and "old price"
 * reminders stay current without opening anything.
 *
 * Exit code: 0 when the run finished (some items may still have needed a look, they are
 * listed), 1 when it could not run or gave up because the keys or a service are down.
 */
import { describeRun, runSucceeded } from "../src/lib/calc/refresh_run";

async function main() {
  if (!process.env.DATABASE_URL) {
    console.error("DATABASE_URL is not set (it is read from .env).");
    process.exit(1);
  }
  // Imported here, not at the top: the database client reads its settings when loaded.
  const { runScheduledRefresh } = await import("../src/lib/server/scheduled_refresh");
  const { pgClient } = await import("../src/db/client");
  try {
    const result = await runScheduledRefresh();
    if (!result.ok) {
      console.error(result.error);
      process.exitCode = 1;
      return;
    }
    for (const line of describeRun(result.summary)) console.log(line);
    if ("failed" in result.watch) console.log(`Watched cards: ${result.watch.failed}`);
    if (!runSucceeded(result.summary)) process.exitCode = 1;
  } finally {
    await pgClient.end({ timeout: 5 });
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
