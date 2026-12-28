/**
 * Checks the settings the assistant read out of a sentence and turns them into a page address. The assistant only
 * suggests: every value is matched against what the page accepts, and sums are worked out here, not by it.
 */

import { z } from "zod";
import { MAX_COMPARE, MIN_COMPARE } from "./crypto_compare";
import { FREQUENCIES, HORIZONS, SPREADS } from "./crypto_sim";
import { schedule, STRATEGY_INFO, STRATEGY_KEYS, type Frequency, type StrategyKey } from "./crypto_strategies";

const DAY = 86_400_000;
const MAX_BUDGET = 1_000_000_000;

const orNull = (schema: object) => ({ anyOf: [schema, { type: "null" }] });
const list = (values: readonly (string | number)[]) => ({ enum: [...values] });
const LEFT_OUT = { type: "array", items: { type: "string" }, maxItems: 5 };

/** The shape asked for, for the simulator. `coins` are the ids it can run. */
export function simSetupSchema(coins: readonly string[]): object {
  const fields = {
    coin: orNull(list(coins)),
    amountUsd: orNull({ type: "number" }),
    amountIs: orNull(list(["total", "each"])),
    every: orNull(list(FREQUENCIES.map((f) => f.key))),
    horizon: orNull(list(HORIZONS.map((h) => h.key))),
    ways: { type: "array", items: list(STRATEGY_KEYS) },
    spread: orNull(list(SPREADS.map((s) => s.key))),
    upfrontPct: orNull(list([0, 25, 50])),
    dipPct: orNull(list([10, 20, 30, 40])),
    dipParts: orNull(list([3, 5, 10])),
    feePct: orNull({ type: "number" }),
    withBitcoin: orNull({ type: "boolean" }),
    leftOut: LEFT_OUT,
  };
  return { type: "object", properties: fields, required: Object.keys(fields), additionalProperties: false };
}

export const COMPARE_SETUP_SCHEMA: object = {
  type: "object",
  properties: {
    coins: {
      type: "array",
      maxItems: MAX_COMPARE,
      items: {
        type: "object",
        properties: { name: { type: "string" }, symbol: { type: "string" }, id: orNull({ type: "string" }) },
        required: ["name", "symbol", "id"],
        additionalProperties: false,
      },
    },
    leftOut: LEFT_OUT,
  },
  required: ["coins", "leftOut"],
  additionalProperties: false,
};

const leftOut = z
  .array(z.string())
  .catch([])
  .transform((xs) => xs.map((x) => x.replace(/\s+/g, " ").trim().slice(0, 160)).filter(Boolean).slice(0, 5));

const simAnswer = z.object({
  coin: z.string().nullable().catch(null),
  amountUsd: z.number().finite().positive().nullable().catch(null),
  amountIs: z.enum(["total", "each"]).nullable().catch(null),
  every: z.enum(["week", "2weeks", "month", "quarter"]).nullable().catch(null),
  horizon: z.string().nullable().catch(null),
  ways: z.array(z.string()).catch([]),
  spread: z.string().nullable().catch(null),
  upfrontPct: z.number().nullable().catch(null),
  dipPct: z.number().nullable().catch(null),
  dipParts: z.number().nullable().catch(null),
  feePct: z.number().finite().nullable().catch(null),
  withBitcoin: z.boolean().nullable().catch(null),
  leftOut,
});

export type Setup = { ok: true; href: string; /** What was understood, one point each. */ read: string[]; leftOut: string[] } | { ok: false; error: string };

const money = (n: number) => `$${n.toLocaleString("en-US", { maximumFractionDigits: 2 })}`;
const EVERY: Record<Frequency, string> = { week: "week", "2weeks": "two weeks", month: "month", quarter: "three months" };

/**
 * The simulator's address for what was understood. `names` maps coin ids to names. Anything not mentioned keeps the
 * page's usual value and is said to be assumed, so nothing is filled in silently.
 */
export function simSetup(raw: unknown, names: Readonly<Record<string, string>>, now: number): Setup {
  const parsed = simAnswer.safeParse(raw);
  if (!parsed.success) return { ok: false, error: "That could not be turned into settings. Try naming a coin, an amount and a length of time." };
  const a = parsed.data;
  const coin = a.coin != null && Object.hasOwn(names, a.coin) ? a.coin : null;
  const ways = STRATEGY_KEYS.filter((k) => a.ways.includes(k));
  if (coin == null && a.amountUsd == null && a.horizon == null && ways.length === 0) {
    return { ok: false, error: a.leftOut.length > 0 ? `The simulator cannot do that: ${a.leftOut.join("; ")}.` : "That did not mention a coin, an amount, a length of time or a way of buying." };
  }

  const read: string[] = [];
  const assumed: string[] = [];
  const horizon = HORIZONS.find((h) => h.key === a.horizon) ?? HORIZONS.find((h) => h.key === "1y")!;
  const every: Frequency = a.every ?? "month";
  const spread = SPREADS.find((s) => s.key === a.spread) ?? SPREADS[0];
  const perBuy = a.amountIs === "each" && a.amountUsd != null;
  // An amount per week or month only makes sense bought on a schedule.
  const keys: StrategyKey[] = perBuy && !ways.includes("dca") && !ways.includes("value") ? STRATEGY_KEYS.filter((k) => k === "dca" || ways.includes(k)) : ways;

  read.push(names[coin ?? "bitcoin"]);
  if (coin == null) assumed.push("the coin (Bitcoin)");

  let budget = 1000;
  if (perBuy) {
    if (horizon.days == null) return { ok: false, error: "An amount per buy needs a length of time, such as 4 years, so the total can be worked out." };
    const buys = schedule(now - horizon.days * DAY, now, every, spread.months).length;
    budget = a.amountUsd! * buys;
    read.push(`${money(a.amountUsd!)} every ${EVERY[every]}: ${buys} buys, ${money(budget)} in all`);
  } else if (a.amountUsd != null) {
    budget = a.amountUsd;
    read.push(`${money(budget)} in all`);
  } else {
    read.push(`${money(budget)} in all`);
    assumed.push(`the amount (${money(budget)})`);
  }
  if (budget < 1 || budget > MAX_BUDGET) return { ok: false, error: `The total has to be between $1 and ${money(MAX_BUDGET)}.` };

  read.push(`looking back ${horizon.label.toLowerCase()}`);
  if (a.horizon == null || horizon.key !== a.horizon) assumed.push(`the length of time (${horizon.label.toLowerCase()})`);

  const chosen: StrategyKey[] = keys.length > 0 ? keys : ["lump", "dca"];
  read.push(chosen.map((k) => STRATEGY_INFO[k].name.toLowerCase()).join(", "));
  if (keys.length === 0) assumed.push("the ways of buying");

  const q = new URLSearchParams({ f: "1", coin: coin ?? "bitcoin", amount: String(Math.round(budget * 100) / 100), horizon: horizon.key, s: chosen.join(","), freq: every, spread: spread.key });
  if (a.upfrontPct != null) q.set("upfront", String(a.upfrontPct));
  if (a.dipPct != null) q.set("dip", String(a.dipPct));
  if (a.dipParts != null) q.set("tranches", String(a.dipParts));
  if (a.feePct != null && a.feePct >= 0 && a.feePct <= 5) q.set("fee", String(a.feePct));
  if (a.withBitcoin ?? true) q.set("btc", "1");
  if (assumed.length > 0) read.push(`assumed, because you did not say: ${assumed.join(", ")}`);
  return { ok: true, href: `/crypto/simulate?${q}`, read, leftOut: a.leftOut };
}

export type NamedCoin = { id: string; symbol: string; name: string };

const compareAnswer = z.object({
  coins: z.array(z.object({ name: z.string().catch(""), symbol: z.string().catch(""), id: z.string().nullable().catch(null) })).catch([]),
  leftOut,
});

/** The coins it chose, tidied; matching them to real ones is the caller's job. */
export function readCompareAnswer(raw: unknown): { coins: { name: string; symbol: string; id: string | null }[]; leftOut: string[] } {
  const parsed = compareAnswer.safeParse(raw);
  if (!parsed.success) return { coins: [], leftOut: [] };
  return {
    coins: parsed.data.coins
      .map((c) => ({ name: c.name.trim().slice(0, 60), symbol: c.symbol.trim().slice(0, 20), id: c.id?.trim().slice(0, 100) || null }))
      .filter((c) => c.name || c.symbol || c.id)
      .slice(0, MAX_COMPARE),
    leftOut: parsed.data.leftOut,
  };
}

const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * The real coin for a suggested one, from a list in order of size. Tickers are shared by many coins, so a ticker alone
 * is trusted only when the name does not point at another coin.
 */
export function matchCoin(want: { name: string; symbol: string; id: string | null }, known: ReadonlyArray<NamedCoin>): NamedCoin | null {
  return (
    known.find((k) => want.name && same(k.name, want.name)) ??
    known.find((k) => want.id && k.id === want.id && (!want.symbol || same(k.symbol, want.symbol))) ??
    known.find((k) => want.symbol && same(k.symbol, want.symbol)) ??
    null
  );
}

export function compareSetup(found: ReadonlyArray<NamedCoin>, missing: ReadonlyArray<string>, alsoLeftOut: ReadonlyArray<string>): Setup {
  const unique = found.filter((c, i) => found.findIndex((x) => x.id === c.id) === i).slice(0, MAX_COMPARE);
  const notFound = missing.length > 0 ? [`no coin found for ${missing.join(", ")}`] : [];
  if (unique.length < MIN_COMPARE) {
    return { ok: false, error: notFound.length > 0 ? `That needs at least ${MIN_COMPARE} coins, and there is ${notFound[0]}.` : `Name at least ${MIN_COMPARE} coins to compare.` };
  }
  return {
    ok: true,
    href: `/crypto/compare?coins=${unique.map((c) => encodeURIComponent(c.id)).join(",")}`,
    read: [unique.map((c) => `${c.name} (${c.symbol})`).join(", ")],
    leftOut: [...notFound, ...alsoLeftOut],
  };
}

