/**
 * Reading Binance's public daily candles (pure). `GET /api/v3/klines?interval=1d` returns arrays
 * `[openTime, open, high, low, close, volume, closeTime, …]` with numbers as strings. Only the day
 * (the open time, UTC midnight) and the close are used.
 */

import type { DailyPoint } from "./crypto_analysis";

/** Daily candles per request Binance allows. */
export const KLINES_PAGE = 1000;

export function parseKlines(json: unknown): DailyPoint[] {
  if (!Array.isArray(json)) return [];
  const out: DailyPoint[] = [];
  for (const k of json) {
    if (!Array.isArray(k) || k.length < 5) continue;
    const t = Number(k[0]);
    const close = Number(k[4]);
    if (Number.isFinite(t) && Number.isFinite(close) && close > 0) out.push({ t, price: close });
  }
  return out.sort((a, b) => a.t - b.t);
}

/**
 * CoinGecko id to Binance's USDT pair, for coins checked to be the real asset (many unrelated coins
 * share a ticker, so a coin is only matched when listed here, never by guessing from its symbol).
 * Prices are in USDT, which tracks the US dollar closely but is not exactly it.
 */
export const BINANCE_PAIRS: Readonly<Record<string, string>> = {
  bitcoin: "BTCUSDT",
  ethereum: "ETHUSDT",
  binancecoin: "BNBUSDT",
  solana: "SOLUSDT",
  ripple: "XRPUSDT",
  cardano: "ADAUSDT",
  dogecoin: "DOGEUSDT",
  tron: "TRXUSDT",
  chainlink: "LINKUSDT",
  "avalanche-2": "AVAXUSDT",
  polkadot: "DOTUSDT",
  litecoin: "LTCUSDT",
  near: "NEARUSDT",
  uniswap: "UNIUSDT",
  stellar: "XLMUSDT",
  cosmos: "ATOMUSDT",
  "bitcoin-cash": "BCHUSDT",
  aave: "AAVEUSDT",
  sui: "SUIUSDT",
};

export const pairFor = (coinId: string): string | null => Object.prototype.hasOwnProperty.call(BINANCE_PAIRS, coinId) ? BINANCE_PAIRS[coinId] : null;

export const SIM_COINS = Object.keys(BINANCE_PAIRS);

/** Names for the simulator's coin picker. */
export const SIM_COIN_NAMES: Readonly<Record<string, string>> = {
  bitcoin: "Bitcoin (BTC)",
  ethereum: "Ethereum (ETH)",
  binancecoin: "BNB (BNB)",
  solana: "Solana (SOL)",
  ripple: "XRP (XRP)",
  cardano: "Cardano (ADA)",
  dogecoin: "Dogecoin (DOGE)",
  tron: "TRON (TRX)",
  chainlink: "Chainlink (LINK)",
  "avalanche-2": "Avalanche (AVAX)",
  polkadot: "Polkadot (DOT)",
  litecoin: "Litecoin (LTC)",
  near: "NEAR Protocol (NEAR)",
  uniswap: "Uniswap (UNI)",
  stellar: "Stellar (XLM)",
  cosmos: "Cosmos Hub (ATOM)",
  "bitcoin-cash": "Bitcoin Cash (BCH)",
  aave: "Aave (AAVE)",
  sui: "Sui (SUI)",
};

/** Merge two runs of daily points (older and newer), one per day, the later reading winning. */
export function mergeDaily(older: ReadonlyArray<DailyPoint>, newer: ReadonlyArray<DailyPoint>): DailyPoint[] {
  const byT = new Map<number, number>();
  for (const p of older) byT.set(p.t, p.price);
  for (const p of newer) byT.set(p.t, p.price);
  return [...byT].map(([t, price]) => ({ t, price })).sort((a, b) => a.t - b.t);
}
