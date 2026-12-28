import type { ReactNode } from "react";
import { ago } from "./format";

/** Title row shared by the crypto pages: what this page is, when prices were read, and its actions. */
export function CryptoHeader({
  title,
  oldestPriceAt,
  subtitle,
  children,
}: {
  title: string;
  oldestPriceAt: Date | null;
  /** Replaces the default line about CoinGecko prices, for pages that use another source. */
  subtitle?: string;
  children?: ReactNode;
}) {
  return (
    <div className="flex items-start justify-between gap-4 flex-wrap">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{title}</h1>
        <p className="text-sm text-zinc-500 mt-1">
          {subtitle ?? `In US dollars. Prices from CoinGecko${oldestPriceAt ? `, updated ${ago(oldestPriceAt)}` : ""}.`}
        </p>
      </div>
      {children}
    </div>
  );
}
