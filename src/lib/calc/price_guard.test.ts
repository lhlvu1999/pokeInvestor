import { describe, expect, it } from "vitest";
import {
  BASELINE_MAX_AGE_MS,
  CONFIRM_MIN_GAP_MS,
  describeHold,
  formatMove,
  isGuardedSource,
  judgeReading,
  planWrites,
  sourceLabel,
  spread,
  writeKey,
  type Baseline,
  type PendingHold,
  type Reading,
} from "./price_guard";

const NOW = new Date("2026-11-30T12:00:00Z");
const HOUR = 3_600_000;
const DAY = 86_400_000;

const reading = (cents: number, over: Partial<Reading> = {}): Reading => ({
  itemId: "i1",
  source: "ebay",
  cents,
  currency: "VND",
  at: NOW,
  ...over,
});
const baseline = (cents: number, over: Partial<Baseline> = {}): Baseline => ({
  cents,
  currency: "VND",
  at: new Date(NOW.getTime() - 6 * HOUR),
  ...over,
});
const pending = (
  cents: number,
  over: Partial<PendingHold> = {},
): PendingHold => ({
  id: "h1",
  cents,
  currency: "VND",
  firstSeenAt: new Date(NOW.getTime() - 2 * HOUR),
  ...over,
});

describe("spread", () => {
  it("is the factor between two prices, whichever is bigger", () => {
    expect(spread(150, 100)).toBe(1.5);
    expect(spread(100, 150)).toBe(1.5);
    expect(spread(100, 100)).toBe(1);
  });
  it("is infinite when a price is not positive", () => {
    expect(spread(0, 100)).toBe(Infinity);
    expect(spread(100, -1)).toBe(Infinity);
    expect(spread(Number.NaN, 100)).toBe(Infinity);
  });
});

describe("isGuardedSource", () => {
  it("guards the four automated sources and not typed-in ones", () => {
    for (const s of ["tcgplayer", "ebay", "pricecharting", "snkrdunk"]) {
      expect(isGuardedSource(s)).toBe(true);
    }
    expect(isGuardedSource("manual")).toBe(false);
    expect(isGuardedSource("snkrdunk_sold")).toBe(false);
  });
});

describe("judgeReading: when to hold", () => {
  it("accepts an ordinary move", () => {
    expect(judgeReading(reading(1_200), baseline(1_000), null)).toEqual({
      action: "accept",
      resolve: null,
    });
    expect(judgeReading(reading(800), baseline(1_000), null).action).toBe(
      "accept",
    );
  });

  it("holds a jump of 1.5x or more, and a fall to two thirds or less", () => {
    const up = judgeReading(reading(1_500), baseline(1_000), null);
    expect(up).toMatchObject({
      action: "hold",
      ratio: 1.5,
      baselineCents: 1_000,
    });
    const down = judgeReading(reading(600), baseline(1_000), null);
    expect(down).toMatchObject({
      action: "hold",
      ratio: 0.6,
      baselineCents: 1_000,
    });
  });

  it("just inside the line is accepted", () => {
    expect(judgeReading(reading(1_499), baseline(1_000), null).action).toBe(
      "accept",
    );
    // 1000 -> 667 is a factor of 1.4993
    expect(judgeReading(reading(667), baseline(1_000), null).action).toBe(
      "accept",
    );
  });

  it("holds a price of zero (a failed parse) against a real baseline", () => {
    expect(judgeReading(reading(0), baseline(1_000), null)).toMatchObject({
      action: "hold",
      ratio: 0,
    });
  });

  it("never holds a typed-in price", () => {
    expect(
      judgeReading(reading(9_999, { source: "manual" }), baseline(1_000), null)
        .action,
    ).toBe("accept");
    expect(
      judgeReading(
        reading(9_999, { source: "snkrdunk_sold" }),
        baseline(1_000),
        null,
      ).action,
    ).toBe("accept");
  });
});

describe("judgeReading: nothing to compare with", () => {
  it("accepts the first reading from a source", () => {
    expect(judgeReading(reading(99_999), null, null).action).toBe("accept");
  });
  it("accepts when the last price is in another currency", () => {
    expect(
      judgeReading(reading(99_999), baseline(1_000, { currency: "USD" }), null)
        .action,
    ).toBe("accept");
  });
  it("accepts when the last price is too old to judge by", () => {
    const old = baseline(1_000, {
      at: new Date(NOW.getTime() - BASELINE_MAX_AGE_MS - 1),
    });
    expect(judgeReading(reading(5_000), old, null).action).toBe("accept");
    const recent = baseline(1_000, { at: new Date(NOW.getTime() - 13 * DAY) });
    expect(judgeReading(reading(5_000), recent, null).action).toBe("hold");
  });
  it("accepts when the last price is not usable (zero)", () => {
    expect(judgeReading(reading(5_000), baseline(0), null).action).toBe(
      "accept",
    );
  });
});

describe("judgeReading: a held price", () => {
  it("is confirmed by a later reading that agrees with it", () => {
    const d = judgeReading(reading(2_050), baseline(1_000), pending(2_000));
    expect(d).toEqual({
      action: "accept",
      resolve: { id: "h1", status: "confirmed" },
    });
  });

  it("is not confirmed by a reading within half an hour (the same look twice)", () => {
    const soon = pending(2_000, {
      firstSeenAt: new Date(NOW.getTime() - CONFIRM_MIN_GAP_MS + 1),
    });
    const d = judgeReading(reading(2_000), baseline(1_000), soon);
    expect(d).toMatchObject({ action: "hold", firstSeenAt: soon.firstSeenAt });
    const enough = pending(2_000, {
      firstSeenAt: new Date(NOW.getTime() - CONFIRM_MIN_GAP_MS),
    });
    expect(judgeReading(reading(2_000), baseline(1_000), enough).action).toBe(
      "accept",
    );
  });

  it("is not confirmed by a different big number: the hold is replaced and starts over", () => {
    const d = judgeReading(reading(3_000), baseline(1_000), pending(2_000));
    expect(d).toMatchObject({ action: "hold", ratio: 3, firstSeenAt: NOW });
  });

  it("is dismissed when the price comes back near the old one", () => {
    const d = judgeReading(reading(1_050), baseline(1_000), pending(2_000));
    expect(d).toEqual({
      action: "accept",
      resolve: { id: "h1", status: "dismissed" },
    });
  });

  it("is dismissed when there is nothing left to compare with", () => {
    const d = judgeReading(reading(2_000), null, pending(2_000));
    expect(d).toEqual({
      action: "accept",
      resolve: { id: "h1", status: "dismissed" },
    });
  });

  it("is not confirmed by a price in another currency", () => {
    const d = judgeReading(
      reading(2_000),
      baseline(1_000),
      pending(2_000, { currency: "USD" }),
    );
    expect(d.action).toBe("hold");
  });
});

describe("planWrites", () => {
  const key = writeKey("i1", "ebay");

  it("keeps the order of the readings and sorts them into stored and held", () => {
    const readings = [
      reading(1_100, { itemId: "i1" }),
      reading(5_000, { itemId: "i2" }),
      reading(900, { itemId: "i3", source: "manual" }),
    ];
    const baselines = new Map([
      [writeKey("i1", "ebay"), baseline(1_000)],
      [writeKey("i2", "ebay"), baseline(1_000)],
    ]);
    const plan = planWrites(readings, baselines, new Map());
    expect(plan.accept.map((r) => r.itemId)).toEqual(["i1", "i3"]);
    expect(plan.holds).toEqual([
      expect.objectContaining({
        itemId: "i2",
        source: "ebay",
        cents: 5_000,
        baselineCents: 1_000,
      }),
    ]);
    expect(plan.outcomes).toEqual([
      { status: "saved" },
      { status: "held", heldCents: 5_000, baselineCents: 1_000, ratio: 5 },
      { status: "saved" },
    ]);
  });

  it("settles the holds that a stored reading ends", () => {
    const plan = planWrites(
      [reading(2_000)],
      new Map([[key, baseline(1_000)]]),
      new Map([[key, pending(2_000)]]),
    );
    expect(plan.resolves).toEqual([{ id: "h1", status: "confirmed" }]);
    expect(plan.holds).toEqual([]);
    expect(plan.accept).toHaveLength(1);
  });

  it("makes one hold per item and source even if a batch repeats one", () => {
    const plan = planWrites(
      [reading(5_000), reading(6_000)],
      new Map([[key, baseline(1_000)]]),
      new Map(),
    );
    expect(plan.holds).toHaveLength(1);
    expect(plan.holds[0].cents).toBe(6_000);
    expect(plan.outcomes).toHaveLength(2);
  });

  it("does nothing for an empty batch", () => {
    expect(planWrites([], new Map(), new Map())).toEqual({
      accept: [],
      holds: [],
      resolves: [],
      outcomes: [],
    });
  });
});

describe("formatMove", () => {
  it("writes the move as a signed percent", () => {
    expect(formatMove(1.85)).toBe("+85%");
    expect(formatMove(0.6)).toBe("−40%");
    expect(formatMove(0)).toBe("−100%");
    expect(formatMove(1)).toBe("0%");
    expect(formatMove(3)).toBe("+200%");
  });
});

describe("describeHold", () => {
  it("names the source, the held price, the move and the old price", () => {
    expect(
      describeHold("ebay", "USD", {
        heldCents: 18_500,
        baselineCents: 10_000,
        ratio: 1.85,
      }),
    ).toBe(
      "Held for review: eBay price $185.00 is +85% from its last price $100.00.",
    );
  });
  it("uses the source's own name", () => {
    expect(sourceLabel("snkrdunk")).toBe("SNKRDUNK");
    expect(sourceLabel("tcgplayer")).toBe("TCGplayer");
    expect(sourceLabel("something")).toBe("something");
  });
});
