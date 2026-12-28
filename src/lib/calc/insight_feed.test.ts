import { describe, expect, it } from "vitest";
import { FEED_QUIET_DAYS, feedDate, feedStatus, quietFeedText } from "./insight_feed";

const NOW = new Date("2026-11-30T12:00:00Z");
const daysAgo = (d: number, h = 0) => new Date(NOW.getTime() - d * 86_400_000 - h * 3_600_000);

describe("feedStatus", () => {
  it("is unused when no video was ever found", () => {
    expect(feedStatus({ newestFoundAt: null, sourceCount: 0, now: NOW })).toEqual({ state: "unused" });
    expect(feedStatus({ newestFoundAt: null, sourceCount: 3, now: NOW })).toEqual({ state: "unused" });
  });
  it("is fresh while videos keep being found", () => {
    expect(feedStatus({ newestFoundAt: daysAgo(0), sourceCount: 2, now: NOW })).toEqual({ state: "fresh", ageDays: 0 });
    expect(feedStatus({ newestFoundAt: daysAgo(FEED_QUIET_DAYS - 1, 23), sourceCount: 2, now: NOW }).state).toBe("fresh");
  });
  it("goes quiet after two weeks with none", () => {
    expect(feedStatus({ newestFoundAt: daysAgo(FEED_QUIET_DAYS), sourceCount: 2, now: NOW })).toEqual({
      state: "quiet",
      ageDays: FEED_QUIET_DAYS,
      noSources: false,
    });
  });
  it("says so when no source is set up", () => {
    expect(feedStatus({ newestFoundAt: daysAgo(42), sourceCount: 0, now: NOW })).toEqual({
      state: "quiet",
      ageDays: 42,
      noSources: true,
    });
  });
  it("treats a timestamp in the future as just found", () => {
    expect(feedStatus({ newestFoundAt: new Date(NOW.getTime() + 3_600_000), sourceCount: 1, now: NOW })).toEqual({
      state: "fresh",
      ageDays: 0,
    });
  });
});

describe("quietFeedText", () => {
  const found = new Date("2026-10-19T08:00:00Z");
  it("names the age and the date, and what to do", () => {
    const t = quietFeedText({ state: "quiet", ageDays: 42, noSources: false }, found);
    expect(t.title).toBe("No new creator videos read for 42 days");
    expect(t.detail).toContain("Oct 19");
    expect(t.detail).toContain("check that the pipeline is running");
  });
  it("blames the missing sources when there are none", () => {
    const t = quietFeedText({ state: "quiet", ageDays: 42, noSources: true }, found);
    expect(t.detail).toContain("no sources are set up");
    expect(t.detail).not.toContain("pipeline is running");
  });
});

describe("feedDate", () => {
  it("reads as month and day in UTC", () => {
    expect(feedDate(new Date("2026-10-18T23:30:00Z"))).toBe("Oct 18");
    expect(feedDate(new Date("2026-01-05T00:00:00Z"))).toBe("Jan 5");
  });
});
