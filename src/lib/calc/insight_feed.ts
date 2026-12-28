/**
 * Is the creator-video feed still being read? (pure: no network, no database)
 *
 * The Insights page, the "worth a look to sell" row and the watchlist's sentiment all
 * come from creator videos that a separate pipeline fetches and reads. They count only
 * the last stretch of mentions (60 days on the dashboard), so when the pipeline stops, the
 * signals do not turn wrong, they just go quiet: fewer and fewer videos fall inside the
 * window until nothing is left. Nothing said so. This reads the pipeline's own footprint
 * (when it last found a video, and whether any source is set up) and says when it has gone
 * quiet.
 */

/** No new video found for this long means the pipeline is not running (or has nothing to read). */
export const FEED_QUIET_DAYS = 14;
const DAY_MS = 86_400_000;

export type FeedInput = {
  /** When the pipeline last found a video; null when there are no videos at all. */
  newestFoundAt: Date | null;
  /** Creator sources set up (channels and playlists the pipeline reads). */
  sourceCount: number;
  now: Date;
};

export type FeedStatus =
  /** Never used: nothing to say. */
  | { state: "unused" }
  | { state: "fresh"; ageDays: number }
  | { state: "quiet"; ageDays: number; noSources: boolean };

export function feedStatus({ newestFoundAt, sourceCount, now }: FeedInput): FeedStatus {
  if (newestFoundAt == null) return { state: "unused" };
  const ageDays = Math.max(
    0,
    Math.floor((now.getTime() - newestFoundAt.getTime()) / DAY_MS),
  );
  if (ageDays < FEED_QUIET_DAYS) return { state: "fresh", ageDays };
  return { state: "quiet", ageDays, noSources: sourceCount === 0 };
}

/** "Oct 18": a date as it reads in a sentence (UTC, so it is the same wherever it is read). */
export function feedDate(d: Date): string {
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
}

/** The two lines a quiet feed is described with, for the dashboard and the Insights page. */
export function quietFeedText(
  status: Extract<FeedStatus, { state: "quiet" }>,
  newestFoundAt: Date,
): { title: string; detail: string } {
  return {
    title: `No new creator videos read for ${status.ageDays} days`,
    detail: status.noSources
      ? `Newest video found ${feedDate(newestFoundAt)} · no sources are set up, so nothing new is fetched. Signals from videos fade out of the 60-day window.`
      : `Newest video found ${feedDate(newestFoundAt)} · check that the pipeline is running. Signals from videos fade out of the 60-day window.`,
  };
}
