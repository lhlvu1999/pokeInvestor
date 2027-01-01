/**
 * Reading a crypto buy or sell as a person types it: how many coins, and either the price of one coin or the money in
 * all. Pure, so the form can show what it understood while you type and the server checks the same way.
 *
 * The total is what the app counts with. A typed price is kept next to it only so that it can be shown and edited as
 * you typed it: worked back from a total in whole cents, $95,123.45 on 0.001 coins would come out as $95,120.
 */

/** "price": the money typed is for one coin. "total": it is for all of them. */
export type TradeBasis = "price" | "total";

export type TradeText = { quantity: string; basis: TradeBasis; money: string };

export type Trade = { quantity: number; totalCents: number; /** As typed; null when the total was typed. */ priceUsd: number | null };

/** A number kept as whole digits and a count of decimals, so that multiplying two of them is exact. */
type Decimal = { digits: bigint; places: number };

const ZERO = BigInt(0);
const TWO = BigInt(2);
const TEN = BigInt(10);

const SUFFIX: Record<string, number> = { k: 3, m: 6, b: 9 };

/**
 * "1,250.50", "$64,210", ".5" or "2.5k". Commas only count between groups of three: someone used to decimal commas who
 * types 0,5 must not end up with 5.
 */
function decimal(text: string): Decimal | null {
  const m = /^\$?\s*(\d+|[1-9]\d{0,2}(?:,\d{3})+)?(?:\.(\d*))?\s*([kmb])?$/i.exec(text.trim());
  if (!m) return null;
  const [, whole = "", fraction = "", suffix] = m;
  if (whole + fraction === "" || text.length > 40) return null;
  const digits = BigInt(whole.replace(/,/g, "") + fraction);
  const places = fraction.length - (suffix ? SUFFIX[suffix.toLowerCase()] : 0);
  return places >= 0 ? { digits, places } : { digits: digits * TEN ** BigInt(-places), places: 0 };
}

const toNumber = (d: Decimal): number => Number(`${d.digits}e-${d.places}`);

/** Whole cents, with half a cent rounded up. */
function toCents(digits: bigint, places: number): number {
  const unit = TEN ** BigInt(places);
  return Number((digits * BigInt(200) + unit) / (unit * TWO));
}

const wrong = (what: string, text: string, like: string): string =>
  text.trim() === ""
    ? `Enter ${what}.`
    : /^\$?\s*\d+,\d+$/.test(text.trim())
      ? `Use a point for decimals in ${what}, like ${like}.`
      : `Check ${what}: it must be a number above zero, like ${like}.`;

export function readTrade(t: TradeText): { ok: true; trade: Trade } | { ok: false; error: string } {
  const no = (error: string) => ({ ok: false as const, error });
  const coins = decimal(t.quantity);
  if (!coins || coins.digits === ZERO) return no(wrong("the number of coins", t.quantity, "0.025"));
  const money = decimal(t.money);
  if (!money || money.digits === ZERO) return no(t.basis === "price" ? wrong("the price per coin", t.money, "64210.55") : wrong("the total", t.money, "1250.00"));

  const totalCents = t.basis === "price" ? toCents(coins.digits * money.digits, coins.places + money.places) : toCents(money.digits, money.places);
  if (totalCents < 1) return no("That comes to less than one cent.");
  if (!Number.isSafeInteger(totalCents)) return no("That is more money than the app can count.");
  return { ok: true, trade: { quantity: toNumber(coins), totalCents, priceUsd: t.basis === "price" ? toNumber(money) : null } };
}

/** A number in full, without the 1e-8 form and without separators. */
export function plainNumber(n: number): string {
  const [base, exp] = String(n).split("e");
  if (!exp) return base;
  const [whole, fraction = ""] = base.split(".");
  const move = Number(exp);
  const digits = whole + fraction;
  if (move < 0) return `0.${"0".repeat(-move - whole.length)}${digits}`;
  return digits.padEnd(whole.length + move, "0");
}

const centsOf = (quantity: number, price: string): number | null => {
  const r = readTrade({ quantity: plainNumber(quantity), basis: "price", money: price });
  return r.ok ? r.trade.totalCents : null;
};

/** The typed price, if the total still follows from it (an old backup can bring back a total without its price). */
const typedPrice = (t: Trade): number | null => (t.priceUsd != null && centsOf(t.quantity, plainNumber(t.priceUsd)) === t.totalCents ? t.priceUsd : null);

/** US dollars for one coin: as you typed it, or worked out from the total. */
export const pricePerCoin = (t: Trade): number => typedPrice(t) ?? t.totalCents / 100 / t.quantity;

/** The shortest price that gives this total, for a trade whose total was typed. */
function priceText(t: Trade): string {
  const exact = t.totalCents / 100 / t.quantity;
  for (let places = 0; places <= 12; places++) {
    const text = plainNumber(Number(exact.toFixed(places)));
    if (centsOf(t.quantity, text) === t.totalCents) return text;
  }
  return plainNumber(exact);
}

/** What to put in the money box for a trade. */
export const moneyText = (t: Trade, basis: TradeBasis): string => {
  if (basis === "total") return (t.totalCents / 100).toFixed(2);
  const typed = typedPrice(t);
  return typed != null ? plainNumber(typed) : priceText(t);
};

/** A saved trade as the form shows it: the way it was typed, so saving it unchanged changes nothing. */
export function tradeText(t: Trade): TradeText {
  const basis: TradeBasis = typedPrice(t) != null ? "price" : "total";
  return { quantity: plainNumber(t.quantity), basis, money: moneyText(t, basis) };
}
