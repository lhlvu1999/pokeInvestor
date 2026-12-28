import { describe, expect, it } from "vitest";
import {
  lastSourceSwitch,
  sameSourceHistory,
  sourceLabel,
  switchLabel,
} from "./price_source";

const pt = (day: number, priceCents: number, source?: string) => ({
  fetchedAt: new Date(Date.UTC(2026, 10, day)),
  priceCents,
  source,
});

describe("sourceLabel", () => {
  it("names the known sources", () => {
    expect(sourceLabel("ebay")).toBe("eBay");
    expect(sourceLabel("tcgplayer")).toBe("TCGplayer");
    expect(sourceLabel("snkrdunk")).toBe("SNKRDUNK");
    expect(sourceLabel("manual")).toBe("a typed price");
  });
  it("shows an unknown source as stored", () => {
    expect(sourceLabel("cardmarket")).toBe("cardmarket");
  });
  it("builds a switch label", () => {
    expect(switchLabel("ebay", "tcgplayer")).toBe("eBay → TCGplayer");
  });
});

describe("sameSourceHistory", () => {
  it("keeps only the points from the latest point's source", () => {
    const h = [pt(1, 100, "ebay"), pt(5, 110, "ebay"), pt(20, 60, "snkrdunk"), pt(22, 62, "snkrdunk")];
    expect(sameSourceHistory(h).map((p) => p.priceCents)).toEqual([60, 62]);
  });
  it("does not depend on the order the points come in", () => {
    const h = [pt(22, 62, "snkrdunk"), pt(1, 100, "ebay"), pt(20, 60, "snkrdunk")];
    expect(sameSourceHistory(h).map((p) => p.priceCents)).toEqual([62, 60]);
  });
  it("keeps everything when the series stayed on one source", () => {
    const h = [pt(1, 100, "ebay"), pt(5, 110, "ebay")];
    expect(sameSourceHistory(h)).toHaveLength(2);
  });
  it("keeps everything when the latest point has no source recorded", () => {
    const h = [pt(1, 100, "ebay"), pt(5, 110)];
    expect(sameSourceHistory(h)).toHaveLength(2);
  });
  it("drops points with no source when the latest one has a source", () => {
    const h = [pt(1, 100), pt(5, 110, "ebay")];
    expect(sameSourceHistory(h).map((p) => p.priceCents)).toEqual([110]);
  });
  it("is empty for an empty series", () => {
    expect(sameSourceHistory([])).toEqual([]);
  });
});

describe("lastSourceSwitch", () => {
  it("finds the last change of source", () => {
    const h = [pt(1, 100, "ebay"), pt(5, 110, "ebay"), pt(20, 60, "snkrdunk"), pt(22, 62, "snkrdunk")];
    expect(lastSourceSwitch(h)).toEqual({
      at: new Date(Date.UTC(2026, 10, 20)),
      from: "ebay",
      to: "snkrdunk",
      fromCents: 110,
      toCents: 60,
    });
  });
  it("takes the most recent switch when there were several", () => {
    const h = [pt(1, 100, "ebay"), pt(5, 70, "manual"), pt(9, 90, "ebay")];
    expect(lastSourceSwitch(h)).toMatchObject({ from: "manual", to: "ebay", fromCents: 70, toCents: 90 });
  });
  it("is null when the source never changed", () => {
    expect(lastSourceSwitch([pt(1, 100, "ebay"), pt(5, 90, "ebay")])).toBeNull();
  });
  it("is null when no source is recorded", () => {
    expect(lastSourceSwitch([pt(1, 100), pt(5, 90)])).toBeNull();
  });
  it("does not need the points in order", () => {
    const h = [pt(20, 60, "snkrdunk"), pt(1, 100, "ebay")];
    expect(lastSourceSwitch(h)?.to).toBe("snkrdunk");
  });
  it("is null for fewer than two prices", () => {
    expect(lastSourceSwitch([pt(1, 100, "ebay")])).toBeNull();
    expect(lastSourceSwitch([])).toBeNull();
  });
});
