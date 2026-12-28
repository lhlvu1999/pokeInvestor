import { describe, expect, it } from "vitest";
import { buildChecklist, progress, type ChecklistInput } from "./checklist";

const clean: ChecklistInput = {
  backupDays: 2,
  freeSales: 0,
  unlinkedHeld: 0,
  unlinkedSoldOut: 0,
  unmatchedSlabs: 0,
  noPicture: 0,
  heldItems: 100,
  priceAgeHours: 5,
  ratesWaiting: { purchases: 0, sales: 0 },
  farPurchases: 0,
  config: { login: "on", ebay: true, cron: "on" },
};
const by = (items: ReturnType<typeof buildChecklist>, key: string) =>
  items.find((i) => i.key === key)!;

describe("buildChecklist", () => {
  it("shows everything done when nothing needs you", () => {
    const items = buildChecklist(clean);
    expect(items.filter((i) => i.state === "todo")).toEqual([]);
    expect(progress(items)).toEqual({ done: 10, total: 10 });
  });

  it("puts what needs doing first", () => {
    const items = buildChecklist({ ...clean, freeSales: 10, backupDays: null });
    expect(
      items
        .slice(0, 2)
        .map((i) => i.key)
        .sort(),
    ).toEqual(["backup", "free-sales"]);
    expect(
      items.every(
        (i, n) =>
          n === 0 ||
          ["todo", "ok", "info"].indexOf(items[n - 1].state) <=
            ["todo", "ok", "info"].indexOf(i.state),
      ),
    ).toBe(true);
  });

  it("asks to link sold-out products only when there are some", () => {
    expect(buildChecklist(clean).some((i) => i.key === "link-sold-out")).toBe(
      false,
    );
    const item = by(
      buildChecklist({ ...clean, unlinkedSoldOut: 34 }),
      "link-sold-out",
    );
    expect(item).toMatchObject({
      state: "todo",
      title: "Link 34 sold-out products to the catalogue",
      href: "/catalog/links",
    });
    expect(
      by(buildChecklist({ ...clean, unlinkedSoldOut: 1 }), "link-sold-out")
        .title,
    ).toBe("Link 1 sold-out product to the catalogue");
  });

  it("counts a sold-out link in the progress only while it is open", () => {
    expect(progress(buildChecklist({ ...clean, unlinkedSoldOut: 3 }))).toEqual({
      done: 10,
      total: 11,
    });
  });

  it("asks for a first backup, then a refresh once it is stale", () => {
    expect(
      by(buildChecklist({ ...clean, backupDays: null }), "backup"),
    ).toMatchObject({ state: "todo", title: "Download your first backup" });
    expect(
      by(buildChecklist({ ...clean, backupDays: 29 }), "backup").state,
    ).toBe("ok");
    expect(
      by(buildChecklist({ ...clean, backupDays: 30 }), "backup"),
    ).toMatchObject({ state: "todo", title: "Refresh your backup" });
    expect(
      by(buildChecklist({ ...clean, backupDays: 0 }), "backup").detail,
    ).toBe("Last backup today.");
  });

  it("counts with the right wording and links to where to fix it", () => {
    const items = buildChecklist({
      ...clean,
      freeSales: 1,
      unlinkedHeld: 9,
      unmatchedSlabs: 12,
      noPicture: 28,
    });
    expect(by(items, "free-sales").title).toBe(
      "Say why 1 sale for nothing left",
    );
    expect(by(items, "link")).toMatchObject({
      title: "Link 9 held products to the catalogue",
      href: "/catalog/links",
    });
    expect(by(items, "slabs")).toMatchObject({
      title: "Pick the card for 12 slabs",
      href: "/analytics/slabs",
    });
    expect(by(items, "pictures").title).toBe("Add a picture to 28 items");
  });

  it("judges prices by their age, and says when there are none", () => {
    expect(
      by(buildChecklist({ ...clean, priceAgeHours: 47 }), "prices").state,
    ).toBe("ok");
    expect(
      by(buildChecklist({ ...clean, priceAgeHours: 48 }), "prices").state,
    ).toBe("todo");
    expect(
      by(buildChecklist({ ...clean, priceAgeHours: 96 }), "prices").detail,
    ).toContain("4 days old");
    expect(
      by(buildChecklist({ ...clean, priceAgeHours: null }), "prices").title,
    ).toBe("Fetch market prices");
  });

  it("treats settings by what they are: required, optional, or broken", () => {
    const off = buildChecklist({
      ...clean,
      config: { login: "off", ebay: false, cron: "off" },
    });
    expect(by(off, "ebay").state).toBe("todo");
    expect(by(off, "cron").state).toBe("info");
    expect(by(off, "login").state).toBe("info");
    const broken = buildChecklist({
      ...clean,
      config: { login: "broken", ebay: true, cron: "broken" },
    });
    expect(by(broken, "login").state).toBe("todo");
    expect(by(broken, "cron").state).toBe("todo");
  });

  it("always notes that alerts live in the pipeline, without counting it as a task", () => {
    const items = buildChecklist(clean);
    expect(by(items, "alerts").state).toBe("info");
    expect(items[items.length - 1].state).toBe("info");
  });
});

describe("progress", () => {
  it("counts done and total, ignoring the notes", () => {
    const items = buildChecklist({
      ...clean,
      freeSales: 3,
      unlinkedHeld: 2,
      config: { login: "off", ebay: true, cron: "off" },
    });
    expect(progress(items)).toEqual({ done: 6, total: 8 });
  });
});

describe("buildChecklist: exchange rates", () => {
  it("is done when nothing is waiting for a rate", () => {
    expect(by(buildChecklist(clean), "rates")).toMatchObject({
      state: "ok",
      href: null,
    });
  });

  it("asks for the rates, saying what is waiting, and sends you to where they load", () => {
    const both = by(
      buildChecklist({ ...clean, ratesWaiting: { purchases: 245, sales: 9 } }),
      "rates",
    );
    expect(both).toMatchObject({
      state: "todo",
      title: "Load past exchange rates",
      href: "/analytics/buying",
      cta: "Load",
    });
    expect(both.detail).toContain("245 purchases and 9 sales");
  });

  it("says one purchase or one sale in the singular, and sends sales-only to Realizable", () => {
    const one = by(
      buildChecklist({ ...clean, ratesWaiting: { purchases: 1, sales: 0 } }),
      "rates",
    );
    expect(one.detail).toContain("1 purchase can't");
    const sales = by(
      buildChecklist({ ...clean, ratesWaiting: { purchases: 0, sales: 1 } }),
      "rates",
    );
    expect(sales.detail).toContain("1 sale can't");
    expect(sales.href).toBe("/analytics/realizable");
  });

  it("counts as one more thing to do in the progress", () => {
    const items = buildChecklist({
      ...clean,
      ratesWaiting: { purchases: 3, sales: 0 },
    });
    expect(progress(items)).toEqual({ done: 9, total: 10 });
  });
});

describe("buildChecklist: purchases far from the market price", () => {
  it("raises nothing when none is far off", () => {
    expect(buildChecklist(clean).some((i) => i.key === "far-prices")).toBe(
      false,
    );
  });

  it("asks you to check them, in the right number, and links to the list", () => {
    const many = by(
      buildChecklist({ ...clean, farPurchases: 3 }),
      "far-prices",
    );
    expect(many).toMatchObject({
      state: "todo",
      title: "Check 3 purchases priced far from the market",
      href: "/analytics/buying#far",
      cta: "Check",
    });
    expect(
      by(buildChecklist({ ...clean, farPurchases: 1 }), "far-prices").title,
    ).toBe("Check 1 purchase priced far from the market");
  });

  it("counts as one more thing to do, and shows up first", () => {
    const items = buildChecklist({ ...clean, farPurchases: 2 });
    expect(progress(items)).toEqual({ done: 10, total: 11 });
    expect(items[0].key).toBe("far-prices");
  });
});
