import { formatAmount } from "@/lib/currency";

export const usd = (cents: number) => formatAmount(Math.round(cents), "USD");
export const signed = (cents: number) => (cents > 0 ? "+" : "") + usd(cents);
export const pct = (f: number) => {
  const r = Math.round(f * 1000) / 10;
  return r === 0 ? "0.0%" : `${r > 0 ? "+" : ""}${r.toFixed(1)}%`;
};
export const tone = (n: number | null) =>
  n == null || Math.abs(n) < 0.05
    ? ""
    : n > 0
      ? "text-emerald-600 dark:text-emerald-400"
      : "text-rose-600 dark:text-rose-400";

export function ago(d: Date | null): string {
  if (!d) return "never";
  const mins = Math.floor((Date.now() - d.getTime()) / 60_000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  return hours < 48 ? `${hours}h ago` : `${Math.floor(hours / 24)}d ago`;
}

const compact = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
  notation: "compact",
  maximumFractionDigits: 2,
});
/** A large dollar amount in short form: $1.75T, $49.5B, $820M. */
export const compactUsd = (v: number) => compact.format(v);

const countFmt = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 2 });
/** A large coin count in short form: 596.7M, 21M. */
export const compactCount = (v: number) => countFmt.format(v);
