import { describe, expect, it } from "vitest";
import {
  ASK_MAX_AGE_DAYS,
  NO_ASK,
  entryStanding,
  followsOwnPrice,
  planAsk,
  standingText,
  summarizeWatchRun,
  watchPriceOf,
  watchStanding,
  type AskState,
} from "./watch_ask";

const NOW = new Date("2026-11-30T12:00:00Z");
const HOUR = 3_600_000;
const DAY = 86_400_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms);

const state = (over: Partial<AskState> = {}): AskState => ({
  ...NO_ASK,
  askCents: 10_000,
  askCurrency: "USD",
  askAt: ago(DAY),
  lowCents: 9_000,
  lowAt: ago(10 * DAY),
  ...over,
});
const reading = (cents: number, at = NOW) => ({ cents, currency: "USD", at });

describe("planAsk: a first and an ordinary reading", () => {
  it("stores the first reading and makes it the lowest seen", () => {
    const plan = planAsk(NO_ASK, reading(11_500));
    expect(plan.kind).toBe("stored");
    expect(plan.next).toMatchObject({
      askCents: 11_500,
      askCurrency: "USD",
      askAt: NOW,
      lowCents: 11_500,
      lowAt: NOW,
      holdCents: null,
      holdFirstSeenAt: null,
    });
  });

  it("stores an ordinary move and keeps the earlier lowest", () => {
    const plan = planAsk(state(), reading(11_000));
    expect(plan).toMatchObject({ kind: "stored", confirmedHold: false });
    expect(plan.next).toMatchObject({
      askCents: 11_000,
      lowCents: 9_000,
      lowAt: ago(10 * DAY),
    });
  });

  it("moves the lowest down when the ask goes below it", () => {
    const plan = planAsk(state(), reading(8_500));
    expect(plan.kind).toBe("stored");
    expect(plan.next).toMatchObject({
      askCents: 8_500,
      lowCents: 8_500,
      lowAt: NOW,
    });
  });
});

describe("planAsk: a jump is held, not believed", () => {
  it("holds a fall of a third or more and keeps the last good ask", () => {
    const plan = planAsk(state(), reading(5_000));
    expect(plan).toMatchObject({
      kind: "held",
      ratio: 0.5,
      baselineCents: 10_000,
    });
    expect(plan.next).toMatchObject({
      askCents: 10_000,
      askAt: ago(DAY),
      lowCents: 9_000,
      holdCents: 5_000,
      holdFirstSeenAt: NOW,
    });
  });

  it("holds a rise of half or more", () => {
    expect(planAsk(state(), reading(15_000)).kind).toBe("held");
  });

  it("confirms the move when a later reading agrees with the held one", () => {
    const held = state({ holdCents: 5_000, holdFirstSeenAt: ago(2 * HOUR) });
    const plan = planAsk(held, reading(5_100));
    expect(plan).toMatchObject({ kind: "stored", confirmedHold: true });
    expect(plan.next).toMatchObject({
      askCents: 5_100,
      lowCents: 5_100,
      holdCents: null,
      holdFirstSeenAt: null,
    });
  });

  it("does not confirm on a second look within half an hour", () => {
    const held = state({ holdCents: 5_000, holdFirstSeenAt: ago(5 * 60_000) });
    const plan = planAsk(held, reading(5_000));
    expect(plan.kind).toBe("held");
    expect(plan.next.holdFirstSeenAt).toEqual(held.holdFirstSeenAt);
  });

  it("drops the hold when the ask comes back near the last good one", () => {
    const held = state({ holdCents: 5_000, holdFirstSeenAt: ago(2 * HOUR) });
    const plan = planAsk(held, reading(10_400));
    expect(plan).toMatchObject({ kind: "stored", confirmedHold: false });
    expect(plan.next).toMatchObject({
      askCents: 10_400,
      holdCents: null,
      holdFirstSeenAt: null,
    });
  });

  it("trusts a reading again once the last good one is too old to judge by", () => {
    const old = state({ askAt: ago(15 * DAY) });
    expect(planAsk(old, reading(2_000)).kind).toBe("stored");
  });
});

describe("watchStanding", () => {
  const base = {
    targetCents: 10_000,
    targetCurrency: "USD",
    askCents: 11_000,
    askCurrency: "USD",
    askAt: ago(HOUR),
    now: NOW,
  };

  it("is above the target when the ask is higher", () => {
    const s = watchStanding(base);
    expect(s.state).toBe("above");
    if (s.state === "above") expect(s.aboveBy).toBeCloseTo(0.1);
  });

  it("is reached at the target and below it", () => {
    expect(watchStanding({ ...base, askCents: 10_000 })).toEqual({
      state: "reached",
      belowBy: 0,
    });
    const s = watchStanding({ ...base, askCents: 8_000 });
    expect(s.state).toBe("reached");
    if (s.state === "reached") expect(s.belowBy).toBeCloseTo(0.2);
  });

  it("says nothing without a target, or without a usable ask", () => {
    expect(watchStanding({ ...base, targetCents: null }).state).toBe(
      "no_target",
    );
    expect(watchStanding({ ...base, askCents: null }).state).toBe("no_ask");
    expect(watchStanding({ ...base, askAt: null }).state).toBe("no_ask");
    expect(watchStanding({ ...base, targetCurrency: "VND" }).state).toBe(
      "no_ask",
    );
  });

  it("does not call an old ask reached", () => {
    const old = ago((ASK_MAX_AGE_DAYS + 1) * DAY);
    expect(watchStanding({ ...base, askCents: 8_000, askAt: old })).toEqual({
      state: "stale",
      ageDays: ASK_MAX_AGE_DAYS + 1,
    });
    const edge = ago(ASK_MAX_AGE_DAYS * DAY);
    expect(watchStanding({ ...base, askCents: 8_000, askAt: edge }).state).toBe(
      "reached",
    );
  });
});

describe("standingText", () => {
  it("words the gap to the target", () => {
    expect(standingText({ state: "reached", belowBy: 0 })).toBe(
      "right at your target",
    );
    expect(standingText({ state: "reached", belowBy: 0.2 })).toBe(
      "20% below your target",
    );
    expect(standingText({ state: "above", aboveBy: 0.3 })).toBe(
      "30% above your target",
    );
    expect(standingText({ state: "above", aboveBy: 0.001 })).toBe(
      "1% above your target",
    );
  });
  it("has no words for the states that compare nothing", () => {
    expect(standingText({ state: "no_target" })).toBeNull();
    expect(standingText({ state: "no_ask" })).toBeNull();
    expect(standingText({ state: "stale", ageDays: 5 })).toBeNull();
  });
});

describe("summarizeWatchRun", () => {
  it("counts each kind of outcome, and a held ask as read", () => {
    expect(
      summarizeWatchRun({
        outcomes: [
          { status: "saved" },
          { status: "saved" },
          { status: "held" },
          { status: "out_of_stock" },
          { status: "error" },
          { status: "cooldown" },
        ],
        skippedForTime: 3,
      }),
    ).toEqual({
      read: 3,
      held: 1,
      outOfStock: 1,
      errors: 1,
      cooldown: 1,
      skippedForTime: 3,
    });
  });
  it("is all zeros for an empty run", () => {
    expect(summarizeWatchRun({ outcomes: [], skippedForTime: 0 })).toEqual({
      read: 0,
      held: 0,
      outOfStock: 0,
      errors: 0,
      cooldown: 0,
      skippedForTime: 0,
    });
  });
});

describe("watchPriceOf and entryStanding", () => {
  const none = {
    snkrdunkId: null,
    askCents: null,
    askCurrency: null,
    askAt: null,
    catalogProductId: null,
    catalogMarketCents: null,
    catalogDay: null,
  };
  const entry = (over = {}) => ({
    ...none,
    targetBuyPriceCents: 10_000,
    currency: "USD",
    ...over,
  });

  it("follows SNKRDUNK's ask for a card tracked there", () => {
    const e = entry({ snkrdunkId: "1", askCents: 12_000, askCurrency: "USD", askAt: ago(HOUR) });
    expect(watchPriceOf(e)).toEqual({ source: "snkrdunk", cents: 12_000, currency: "USD", at: ago(HOUR) });
  });

  it("follows TCGplayer's market price for a product followed in the catalogue", () => {
    const e = entry({ catalogProductId: 9, catalogMarketCents: 6_805, catalogDay: ago(DAY) });
    expect(watchPriceOf(e)).toEqual({ source: "catalogue", cents: 6_805, currency: "USD", at: ago(DAY) });
  });

  it("has no price until one is read, and none for an entry that follows neither", () => {
    expect(watchPriceOf(entry({ snkrdunkId: "1" }))).toBeNull();
    expect(watchPriceOf(entry({ catalogProductId: 9 }))).toBeNull();
    expect(watchPriceOf(entry({ catalogProductId: 9, catalogMarketCents: 0, catalogDay: ago(DAY) }))).toBeNull();
    expect(watchPriceOf(entry())).toBeNull();
    expect(followsOwnPrice(entry())).toBe(false);
    expect(followsOwnPrice(entry({ catalogProductId: 9 }))).toBe(true);
  });

  it("judges a catalogue price against the target like any other", () => {
    const at = (cents: number, day = ago(DAY)) =>
      entryStanding(entry({ catalogProductId: 9, catalogMarketCents: cents, catalogDay: day }), NOW);
    expect(at(8_000)?.state).toBe("reached");
    expect(at(12_000)?.state).toBe("above");
    // The catalogue not updating for days says nothing about today.
    expect(at(8_000, ago((ASK_MAX_AGE_DAYS + 1) * DAY))?.state).toBe("stale");
  });

  it("is null for an entry judged through an item, and 'no ask' before a price arrives", () => {
    expect(entryStanding(entry(), NOW)).toBeNull();
    expect(entryStanding(entry({ catalogProductId: 9 }), NOW)?.state).toBe("no_ask");
    expect(entryStanding(entry({ catalogProductId: 9, targetBuyPriceCents: null, catalogMarketCents: 5_000, catalogDay: ago(DAY) }), NOW)?.state).toBe("no_target");
  });

  it("prefers SNKRDUNK when an entry somehow has both", () => {
    const e = entry({
      snkrdunkId: "1", askCents: 5_000, askCurrency: "USD", askAt: ago(HOUR),
      catalogProductId: 9, catalogMarketCents: 20_000, catalogDay: ago(DAY),
    });
    expect(watchPriceOf(e)?.source).toBe("snkrdunk");
  });
});
