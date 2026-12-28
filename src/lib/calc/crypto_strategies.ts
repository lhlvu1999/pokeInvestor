/**
 * Ways of putting a sum of money into a coin, replayed on past daily closes (pure). Every plan starts with the whole
 * budget as cash on day one; buying turns cash into coins and selling turns coins back into cash. So all plans are
 * judged on the same footing: what the whole budget was worth each day, cash included (cash earns nothing).
 *
 * Rules that react to the price (buy the dip, the trend rule) decide on one day's close and trade at the next day's, since
 * nobody can act on a closing price at that same price. Scheduled buys use the close of their own day.
 *
 * A fee (percent) is taken from every buy and every sell. Taxes, spreads and slippage are not modelled. These are
 * rules replayed on history, not recommendations, and none of them is known to work going forward.
 */

import type { DailyPoint } from "./crypto_analysis";

const DAY = 86_400_000;

export type Frequency = "week" | "2weeks" | "month" | "quarter";

export const FREQUENCY_LABEL: Record<Frequency, string> = {
  week: "every week",
  "2weeks": "every 2 weeks",
  month: "every month",
  quarter: "every 3 months",
};

export type StrategySpec =
  | { kind: "lump" }
  | {
      kind: "dca";
      every: Frequency;
      /** Spread the buying over this many months from the start; null means every period until the end. */
      spreadMonths: number | null;
      /** Share of the budget (0 to 90) bought on the first day, the rest spread out. */
      upfrontPct: number;
    }
  | { kind: "value"; every: Frequency; spreadMonths: number | null }
  | { kind: "dip"; dipPct: number; tranches: number }
  | { kind: "trend"; maDays: number };

export type StrategyKey = StrategySpec["kind"];

export const STRATEGY_KEYS: StrategyKey[] = ["lump", "dca", "value", "dip", "trend"];

/** Days the dip rule looks back for the recent high, and the least gap between its buys. */
export const DIP_LOOKBACK_DAYS = 90;
export const DIP_COOLDOWN_DAYS = 7;

export const STRATEGY_INFO: Record<StrategyKey, { name: string; blurb: string }> = {
  lump: { name: "All at the start", blurb: "Buy with the whole amount on day one and hold." },
  dca: { name: "Dollar-cost averaging", blurb: "Spend the same amount on a schedule, so you buy more coins when the price is low and fewer when it is high." },
  value: { name: "Value averaging", blurb: "Each period, buy whatever it takes to lift your holding to a target that rises by a fixed step: more after falls, little or nothing after rises. Never sells." },
  dip: { name: "Buy the dip", blurb: "Keep cash, and buy one equal part whenever the price is a set amount below its recent high. Buys nothing if there is no dip." },
  trend: { name: "Trend rule", blurb: "Hold the coin only while its price is above its long average, otherwise sit in cash. Sells and buys again as the trend flips." },
};

export function describeStrategy(s: StrategySpec): string {
  switch (s.kind) {
    case "lump":
      return "All at the start";
    case "dca": {
      const span = s.spreadMonths == null ? "until the end" : `over ${s.spreadMonths} months`;
      const up = s.upfrontPct > 0 ? `, ${s.upfrontPct}% at the start` : "";
      return `DCA ${FREQUENCY_LABEL[s.every]} ${span}${up}`;
    }
    case "value":
      return `Value averaging ${FREQUENCY_LABEL[s.every]}${s.spreadMonths == null ? "" : ` over ${s.spreadMonths} months`}`;
    case "dip":
      return `Buy the dip: ${s.tranches} parts, each ${s.dipPct}% below the ${DIP_LOOKBACK_DAYS}-day high`;
    case "trend":
      return `Trend rule: hold above the ${s.maDays}-day average`;
  }
}

// ── Dates ──────────────────────────────────────────────────────────────────

/** `t` moved forward `k` calendar months (UTC), keeping the day of the month, or the month's last day if it is shorter. */
export function addMonthsUtc(t: number, k: number): number {
  const d = new Date(t);
  const y = d.getUTCFullYear();
  const m = d.getUTCMonth() + k;
  const lastDay = new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  return Date.UTC(y, m, Math.min(d.getUTCDate(), lastDay));
}

function stepTime(startT: number, every: Frequency, k: number): number {
  switch (every) {
    case "week":
      return startT + k * 7 * DAY;
    case "2weeks":
      return startT + k * 14 * DAY;
    case "month":
      return addMonthsUtc(startT, k);
    case "quarter":
      return addMonthsUtc(startT, 3 * k);
  }
}

/**
 * The days a schedule buys on, from `startT`. With `spreadMonths` they stop before that many months have passed;
 * without, they run to `endT` inclusive. Always at least the start.
 */
export function schedule(startT: number, endT: number, every: Frequency, spreadMonths: number | null): number[] {
  const stop = spreadMonths == null ? null : addMonthsUtc(startT, spreadMonths);
  const out: number[] = [];
  for (let k = 0; ; k++) {
    const t = stepTime(startT, every, k);
    if (t > endT || (stop != null && t >= stop)) break;
    out.push(t);
  }
  return out.length > 0 ? out : [startT];
}

// ── Replay ─────────────────────────────────────────────────────────────────

export type BacktestPoint = {
  t: number;
  /** The coin's closing price that day. */
  price: number;
  /** Coins held. */
  coins: number;
  /** Cash waiting (money not yet in the coin, or taken out by a sale). */
  cash: number;
  /** Coins at the day's price. */
  coinValue: number;
  /** Coins plus cash: what the whole budget was worth. */
  value: number;
  /** The coins' share of that value (0 to 1). */
  invested: number;
  /**
   * Your own money moved into the coin so far. Money that came back from a sale and is spent again is not counted
   * twice, so this never exceeds the budget.
   */
  putIn: number;
  /** Cash held that came from sales (already "put in" once, and out of the coin for now). */
  saleCash: number;
  /** What the money put in has become: coins plus cash from sales. Minus `putIn`, this is exactly the profit. */
  worth: number;
  /** What the coins held now cost, fees included (average-cost method). */
  costBasis: number;
};

export type Trade = {
  t: number;
  kind: "buy" | "sell";
  price: number;
  /** Money spent (a buy, before the fee) or received (a sale, after the fee). */
  dollars: number;
  coins: number;
  fee: number;
  /** Of a buy, how much was your own money not used before (the rest came from earlier sales). 0 for a sale. */
  own: number;
};

export type Backtest = {
  spec: StrategySpec;
  label: string;
  points: BacktestPoint[];
  trades: Trade[];
  startT: number;
  endT: number;
  days: number;
  buys: number;
  sells: number;
  budget: number;
  finalValue: number;
  /** Cash still not in the coin at the end. */
  cashLeft: number;
  profit: number;
  returnPct: number;
  /** Per year, from the whole budget (cash counted from day one); null under 30 days. */
  annualized: number | null;
  /** The least the whole budget was ever worth, as a change from the budget, and when. */
  lowest: { pct: number; t: number; dollars: number };
  /** The biggest fall from a high point of the value; `recoveredT` is the first day it got back to that high (null if not yet). */
  maxDrawdown: { pct: number; peakT: number; troughT: number; recoveredT: number | null };
  /** Share of days the whole budget was worth less than it started. */
  belowBudgetShare: number;
  /** The longest unbroken run of days the whole budget was worth less than it started. */
  longestBelowDays: number;
  /** Average share of the budget that was in the coin (not cash). */
  averageInvested: number;
  /** All fees paid on buys and sells. */
  feesPaid: number;
  /** Profit already locked in by sales (after fees). */
  realized: number;
  /** The coin price at which the whole budget would be back to even given what is held (null when holding no coins). */
  breakEvenPrice: number | null;
};

type State = { coins: number; cash: number };
type Action = { buy?: number; sellAll?: boolean };

/** A function that says what to do on day `i`, given the state. Built once per run so it can remember things. */
type Plan = (i: number, s: State) => Action;

function makePlan(series: ReadonlyArray<DailyPoint>, spec: StrategySpec, startIdx: number, endIdx: number, budget: number): Plan {
  const startT = series[startIdx].t;
  const endT = series[endIdx].t;

  if (spec.kind === "lump") return (i) => (i === startIdx ? { buy: budget } : {});

  if (spec.kind === "dca" || spec.kind === "value") {
    const times = schedule(startT, endT, spec.every, spec.spreadMonths);
    let next = 0;
    if (spec.kind === "dca") {
      const upfront = (budget * Math.min(Math.max(spec.upfrontPct, 0), 90)) / 100;
      const per = (budget - upfront) / times.length;
      return (i) => {
        let buy = 0;
        if (i === startIdx) buy += upfront;
        while (next < times.length && series[i].t >= times[next]) {
          buy += per;
          next += 1;
        }
        return buy > 0 ? { buy } : {};
      };
    }
    const step = budget / times.length;
    return (i, s) => {
      let need = 0;
      while (next < times.length && series[i].t >= times[next]) {
        next += 1;
        need = Math.max(need, next * step - s.coins * series[i].price);
      }
      return need > 0 ? { buy: need } : {};
    };
  }

  if (spec.kind === "dip") {
    const per = budget / Math.max(1, spec.tranches);
    let left = spec.tranches;
    let lastBuy = -Infinity;
    return (i) => {
      const seen = i - 1; // yesterday's close is the newest price we could have acted on
      if (seen < 0 || left <= 0 || i - lastBuy < DIP_COOLDOWN_DAYS) return {};
      let high = 0;
      for (let j = Math.max(0, seen - DIP_LOOKBACK_DAYS + 1); j <= seen; j++) high = Math.max(high, series[j].price);
      if (series[seen].price <= high * (1 - spec.dipPct / 100)) {
        left -= 1;
        lastBuy = i;
        return { buy: per };
      }
      return {};
    };
  }

  // trend
  return (i, s) => {
    const seen = i - 1; // yesterday's close is the newest price we could have acted on
    if (seen + 1 < spec.maDays) return {};
    let sum = 0;
    for (let j = seen - spec.maDays + 1; j <= seen; j++) sum += series[j].price;
    const ma = sum / spec.maDays;
    const price = series[seen].price;
    if (price > ma && s.coins === 0 && s.cash > 0) return { buy: s.cash };
    if (price < ma && s.coins > 0) return { sellAll: true };
    return {};
  };
}

/**
 * Replay `spec` with `budget` dollars from the first price on or after `startT`, through to the last price. Null with
 * fewer than two days to replay or no budget.
 */
export function simulate(
  series: ReadonlyArray<DailyPoint>,
  spec: StrategySpec,
  opts: { budget: number; startT: number; feePct: number; /** Stop on this day instead of the last price. */ endT?: number },
): Backtest | null {
  const startIdx = series.findIndex((p) => p.t >= opts.startT && p.price > 0);
  let endIdx = series.length - 1;
  if (opts.endT != null) while (endIdx > 0 && series[endIdx].t > opts.endT) endIdx -= 1;
  if (startIdx < 0 || startIdx >= endIdx || !(opts.budget > 0)) return null;
  const keep = 1 - Math.min(Math.max(opts.feePct, 0), 100) / 100;
  const plan = makePlan(series, spec, startIdx, endIdx, opts.budget);

  const s: State = { coins: 0, cash: opts.budget };
  const trades: Trade[] = [];
  const points: BacktestPoint[] = [];
  let putIn = 0;
  let saleCash = 0;
  let basis = 0;
  let realized = 0;
  let fees = 0;

  let peak = opts.budget;
  let peakIdx = 0;
  let dd = { pct: 0, peakIdx: 0, troughIdx: 0 };
  let low = { pct: Infinity, t: series[startIdx].t, dollars: 0 };
  let below = 0;
  let streak = 0;
  let longest = 0;
  let investedSum = 0;

  for (let i = startIdx; i <= endIdx; i++) {
    const { t, price } = series[i];
    const a = plan(i, s);
    if (a.buy && a.buy > 0 && s.cash > 0) {
      const spend = Math.min(a.buy, s.cash);
      const bought = (spend * keep) / price;
      s.coins += bought;
      s.cash -= spend;
      // Money from earlier sales is spent first; only the rest is newly put in.
      const reused = Math.min(spend, saleCash);
      const own = spend - reused;
      saleCash -= reused;
      putIn += own;
      basis += spend;
      fees += spend - spend * keep;
      trades.push({ t, kind: "buy", price, dollars: spend, coins: bought, fee: spend - spend * keep, own });
    }
    if (a.sellAll && s.coins > 0) {
      const gross = s.coins * price;
      const proceeds = gross * keep;
      trades.push({ t, kind: "sell", price, dollars: proceeds, coins: s.coins, fee: gross - proceeds, own: 0 });
      realized += proceeds - basis;
      saleCash += proceeds;
      fees += gross - proceeds;
      s.cash += proceeds;
      s.coins = 0;
      basis = 0;
    }
    const coinValue = s.coins * price;
    const value = coinValue + s.cash;
    const k = points.length;
    points.push({ t, price, coins: s.coins, cash: s.cash, coinValue, value, invested: value > 0 ? coinValue / value : 0, putIn, saleCash, worth: coinValue + saleCash, costBasis: basis });
    investedSum += value > 0 ? coinValue / value : 0;
    if (value > peak) {
      peak = value;
      peakIdx = k;
    }
    const drop = value / peak - 1;
    if (drop < dd.pct) dd = { pct: drop, peakIdx, troughIdx: k };
    const change = value / opts.budget - 1;
    if (change < low.pct) low = { pct: change, t, dollars: value - opts.budget };
    if (value < opts.budget) {
      below += 1;
      streak += 1;
      longest = Math.max(longest, streak);
    } else streak = 0;
  }

  const first = points[0];
  const last = points[points.length - 1];
  const days = Math.round((last.t - first.t) / DAY);
  const finalValue = last.value;
  const peakValue = points[dd.peakIdx].value;
  let recoveredT: number | null = null;
  if (dd.pct < 0) {
    for (let j = dd.troughIdx + 1; j < points.length; j++) {
      if (points[j].value >= peakValue) {
        recoveredT = points[j].t;
        break;
      }
    }
  }
  return {
    spec,
    label: describeStrategy(spec),
    points,
    trades,
    startT: first.t,
    endT: last.t,
    days,
    buys: trades.filter((x) => x.kind === "buy").length,
    sells: trades.filter((x) => x.kind === "sell").length,
    budget: opts.budget,
    finalValue,
    cashLeft: s.cash,
    profit: finalValue - opts.budget,
    returnPct: finalValue / opts.budget - 1,
    annualized: days >= 30 && finalValue > 0 ? Math.pow(finalValue / opts.budget, 365 / days) - 1 : null,
    lowest: low,
    maxDrawdown: { pct: dd.pct, peakT: points[dd.peakIdx].t, troughT: points[dd.troughIdx].t, recoveredT },
    belowBudgetShare: below / points.length,
    longestBelowDays: longest,
    averageInvested: investedSum / points.length,
    feesPaid: fees,
    realized,
    breakEvenPrice: s.coins > 0 ? (opts.budget - s.cash) / s.coins : null,
  };
}
