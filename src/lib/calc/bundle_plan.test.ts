import { describe, expect, it } from "vitest";
import {
  planBundlePurchase,
  type BundleRequest,
  type ProductHistory,
} from "./bundle_plan";

const A = "11111111-1111-4111-8111-111111111111";
const B = "22222222-2222-4222-8222-222222222222";
const C = "33333333-3333-4333-8333-333333333333";

const names = new Map([
  [A, "Elite Trainer Box"],
  [B, "Booster Bundle"],
  [C, "Slab"],
]);

const when = new Date("2026-11-20T10:00:00Z");

function req(over: Partial<BundleRequest> = {}): BundleRequest {
  return {
    lines: [
      { itemId: A, quantity: 2, unitValue: "2m" },
      { itemId: B, quantity: 1, unitValue: "1m" },
    ],
    goods: "4m",
    basis: "value",
    currency: "VND",
    occurredAt: when,
    ...over,
  };
}

const none = new Map<string, ProductHistory>();

function buy(
  currency: string,
  quantity = 1,
  value = 1000,
): ProductHistory[number] {
  return {
    type: "buy",
    quantity,
    finalValueCents: value,
    shippingCents: null,
    occurredAt: new Date("2026-01-01T00:00:00Z"),
    currency,
    lotId: null,
    status: "received",
  };
}

describe("planBundlePurchase", () => {
  it("plans one purchase per product that adds up to what was paid", () => {
    const plan = planBundlePurchase(req(), { names, histories: none });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    // 2 × 2m + 1 × 1m = 5m of worth; 4m paid = 80%: 3.2m and 0.8m.
    expect(
      plan.buys.map((b) => [b.itemId, b.quantity, b.finalValueCents]),
    ).toEqual([
      [A, 2, 3_200_000],
      [B, 1, 800_000],
    ]);
    expect(plan.buys.reduce((s, b) => s + b.finalValueCents, 0)).toBe(
      4_000_000,
    );
    expect(plan.totalMinor).toBe(4_000_000);
    expect(plan.currency).toBe("VND");
    for (const b of plan.buys) {
      expect(b.type).toBe("buy");
      expect(b.status).toBe("received");
      expect(b.shippingCents).toBeNull();
      expect(b.occurredAt).toBe(when);
    }
  });

  it("keeps each product's share of the shipping, and counts it in what was paid", () => {
    const plan = planBundlePurchase(req({ shipping: "500k" }), {
      names,
      histories: none,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.buys.map((b) => b.shippingCents)).toEqual([400_000, 100_000]);
    expect(plan.buys.map((b) => b.finalValueCents)).toEqual([
      3_600_000, 900_000,
    ]);
    expect(plan.totalMinor).toBe(4_500_000);
  });

  it("divides by units when asked, with no values needed", () => {
    const plan = planBundlePurchase(
      req({
        basis: "units",
        goods: "3m",
        lines: [
          { itemId: A, quantity: 2 },
          { itemId: B, quantity: 1 },
        ],
      }),
      { names, histories: none },
    );
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.buys.map((b) => b.finalValueCents)).toEqual([
      2_000_000, 1_000_000,
    ]);
  });

  it("marks the purchases pending when they have not arrived", () => {
    const plan = planBundlePurchase(req({ received: false }), {
      names,
      histories: none,
    });
    expect(plan.ok && plan.buys.every((b) => b.status === "pending")).toBe(
      true,
    );
  });

  it("writes where each came from, then the person's own note", () => {
    const plan = planBundlePurchase(req({ note: "From Hanoi" }), {
      names,
      histories: none,
    });
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.buys[0].note).toBe(
      "Bundle purchase · 1 of 2 items · ₫4,000,000 in all\nFrom Hanoi",
    );
    expect(plan.buys[1].note).toBe(
      "Bundle purchase · 2 of 2 items · ₫4,000,000 in all\nFrom Hanoi",
    );
  });

  it("accepts a product with purchases in the same currency", () => {
    const plan = planBundlePurchase(req(), {
      names,
      histories: new Map([[A, [buy("VND")]]]),
    });
    expect(plan.ok).toBe(true);
  });

  it("refuses a product that is tracked in another currency, and says which", () => {
    const plan = planBundlePurchase(req(), {
      names,
      histories: new Map([[B, [buy("USD")]]]),
    });
    expect(plan).toEqual({
      ok: false,
      error:
        "Booster Bundle is tracked in USD, so it can't be part of a VND purchase.",
    });
  });

  it("refuses fewer than two products", () => {
    const plan = planBundlePurchase(
      req({ lines: [{ itemId: A, quantity: 1, unitValue: "1m" }] }),
      {
        names,
        histories: none,
      },
    );
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.error).toMatch(/at least two/);
  });

  it("refuses the same product twice", () => {
    const plan = planBundlePurchase(
      req({
        lines: [
          { itemId: A, quantity: 1, unitValue: "1m" },
          { itemId: A, quantity: 1, unitValue: "1m" },
        ],
      }),
      { names, histories: none },
    );
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.error).toMatch(/only once/);
  });

  it("refuses a product that no longer exists", () => {
    const plan = planBundlePurchase(req(), {
      names: new Map([[A, "Elite Trainer Box"]]),
      histories: none,
    });
    expect(plan).toEqual({
      ok: false,
      error: "A product in the bundle no longer exists.",
    });
  });

  it("refuses a value split when a product has no value, and says so", () => {
    const plan = planBundlePurchase(
      req({
        lines: [
          { itemId: A, quantity: 2, unitValue: "2m" },
          { itemId: B, quantity: 1, unitValue: "" },
        ],
      }),
      { names, histories: none },
    );
    expect(plan.ok).toBe(false);
    if (!plan.ok) expect(plan.error).toMatch(/no value to split by/);
  });

  it("reads amounts the way the other forms do (5m, 2.5k) and rejects nonsense", () => {
    expect(
      planBundlePurchase(req({ goods: "4m" }), { names, histories: none }).ok,
    ).toBe(true);
    for (const goods of ["abc", "-5m", ""]) {
      const plan = planBundlePurchase(req({ goods }), {
        names,
        histories: none,
      });
      expect(plan.ok).toBe(false);
    }
    const badShipping = planBundlePurchase(req({ shipping: "-1k" }), {
      names,
      histories: none,
    });
    expect(badShipping.ok).toBe(false);
  });

  it("refuses an unsupported currency and a bad date", () => {
    const cur = planBundlePurchase(req({ currency: "XYZ" }), {
      names,
      histories: none,
    });
    expect(cur).toEqual({ ok: false, error: "Unsupported currency: XYZ" });
    const date = planBundlePurchase(req({ occurredAt: new Date("nope") }), {
      names,
      histories: none,
    });
    expect(date).toEqual({ ok: false, error: "Invalid date" });
  });

  it("works in a currency with decimals", () => {
    const plan = planBundlePurchase(
      req({
        currency: "usd",
        goods: "100.01",
        shipping: "9.99",
        lines: [
          { itemId: A, quantity: 1, unitValue: "50" },
          { itemId: B, quantity: 1, unitValue: "50" },
          { itemId: C, quantity: 1, unitValue: "50" },
        ],
      }),
      { names, histories: none },
    );
    expect(plan.ok).toBe(true);
    if (!plan.ok) return;
    expect(plan.currency).toBe("USD");
    // $110.00 in all: exactly, however the cents fall between three equal products.
    expect(plan.buys.reduce((s, b) => s + b.finalValueCents, 0)).toBe(11_000);
    expect(plan.buys.reduce((s, b) => s + (b.shippingCents ?? 0), 0)).toBe(999);
    expect(plan.buys.map((b) => b.finalValueCents)).toEqual([
      3_667, 3_667, 3_666,
    ]);
  });
});
