import { Card } from "@/components/ui";
import { PortfolioValueChart } from "@/components/PortfolioValueChart";
import { loadValueSeries } from "@/lib/server/crypto_analysis";

/** Skeleton shown while the price history loads (the table above does not wait for it). */
export function PortfolioChartFallback({ bare = false }: { bare?: boolean } = {}) {
  const body = (
    <>
      {!bare && <div className="h-5 w-48 rounded bg-zinc-200 dark:bg-zinc-800 animate-pulse" />}
      <div className={`${bare ? "" : "mt-4 "}h-60 rounded-lg bg-zinc-100 dark:bg-zinc-800/60 animate-pulse`} />
      <p className="mt-3 text-xs text-zinc-500">Loading price history…</p>
    </>
  );
  return bare ? <div aria-busy="true">{body}</div> : <Card className="p-5" aria-busy="true">{body}</Card>;
}

/**
 * Your crypto portfolio's value against what it cost, the same chart the main dashboard shows for
 * cards. Rebuilt from your trades and a year of daily prices, so it starts at your first trade.
 */
export async function PortfolioChartSection({ framed = true }: { framed?: boolean }) {
  let points: Awaited<ReturnType<typeof loadValueSeries>>["points"] = [];
  let notes: string[] = [];
  try {
    ({ points, notes } = await loadValueSeries());
  } catch (err) {
    // The chart is a nice-to-have wherever it sits; never take the page down with it.
    console.error("[crypto] portfolio chart failed:", err);
    notes = ["The chart could not be loaded right now."];
  }
  const body = (
    <>
      {points.length > 1 ? (
        <PortfolioValueChart data={points} currency="USD" />
      ) : (
        <p className="text-sm text-zinc-500">
          {notes.length > 0
            ? notes.join(" ")
            : points.length === 1
              ? "Your first trade was today, so there is only one day to show. The chart fills in from tomorrow."
              : "Not enough price history to draw the chart yet."}
        </p>
      )}
      {points.length > 1 && notes.length > 0 && <p className="mt-3 text-xs text-amber-700 dark:text-amber-400">{notes.join(" ")}</p>}
    </>
  );
  if (!framed) return body;
  return (
    <Card className="p-5">
      <h2 className="text-sm font-semibold mb-1">Portfolio value vs cost</h2>
      <p className="text-xs text-zinc-500 mb-3 max-w-3xl">
        What your coins were worth each day (solid line) against what the coins you held at the time had cost (dashed). The
        gap is your open profit or loss.
      </p>
      {body}
    </Card>
  );
}
