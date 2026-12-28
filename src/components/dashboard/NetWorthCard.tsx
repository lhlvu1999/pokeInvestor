import Link from "next/link";
import { Card } from "@/components/ui";
import { Money } from "@/components/Money";
import { formatCompactAmount } from "@/lib/currency";
import { shareLabel, type NetWorth, type PartStanding } from "@/lib/calc/net_worth";

const pctText = (f: number) => {
  const r = Math.round(f * 1000) / 10;
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(1)}%`;
};
const toneOf = (n: number) =>
  n > 0 ? "text-emerald-600 dark:text-emerald-400" : n < 0 ? "text-rose-600 dark:text-rose-400" : "text-zinc-500";
const signOf = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "");

/**
 * The first thing on Home: everything you own as one number, how it stands against what it cost, and
 * how it splits between cards and crypto. Only drawn when you hold both; with one of them, that
 * part's own card already is the total.
 */
export function NetWorthCard({
  worth,
  currency,
  usdRate,
  rateIsOld,
  notes,
}: {
  worth: NetWorth<"cards" | "crypto">;
  currency: string;
  /** Units of `currency` for one US dollar; null when the display currency is the dollar. */
  usdRate: number | null;
  rateIsOld: boolean;
  /** What the total leaves out, in words. */
  notes: string[];
}) {
  const { total, parts } = worth;
  return (
    <Card className="p-5 sm:p-6">
      <h2 className="text-[11px] font-medium uppercase tracking-wider text-zinc-500">Net worth</h2>
      <div className="mt-2 text-4xl font-semibold leading-none tracking-tight tabular-nums sm:text-5xl">
        <Money amount={total.value} currency={currency} />
      </div>
      <p className="mt-3 text-sm text-zinc-500">
        <span className={`font-medium tabular-nums ${toneOf(total.profit)}`}>
          {signOf(total.profit)}
          <Money amount={Math.abs(total.profit)} currency={currency} />
          {total.profitPct != null && ` (${pctText(total.profitPct)})`}
        </span>{" "}
        against the {formatCompactAmount(total.cost, currency)} it cost
      </p>

      <div className="mt-6 flex h-2 gap-0.5" aria-hidden>
        <div className="rounded-full bg-accent" style={{ width: `${parts.cards.share * 100}%` }} />
        <div className="flex-1 rounded-full bg-zinc-400 dark:bg-zinc-500" />
      </div>
      <div className="mt-2 grid grid-cols-2 gap-2">
        <Part href="/items" label="Cards" dot="bg-accent" part={parts.cards} currency={currency} />
        <Part href="/crypto" label="Crypto" dot="bg-zinc-400 dark:bg-zinc-500" part={parts.crypto} currency={currency} />
      </div>

      {(usdRate != null || notes.length > 0) && (
        <p className="mt-4 text-xs leading-relaxed text-zinc-500">
          {[
            usdRate != null
              ? `Crypto is priced in dollars, turned into ${currency} at ${usdRate.toLocaleString("en-US", { maximumFractionDigits: usdRate >= 100 ? 0 : 4 })} per dollar${rateIsOld ? " (the last rate saved)" : ""}.`
              : null,
            ...notes,
          ]
            .filter(Boolean)
            .join(" ")}
        </p>
      )}
    </Card>
  );
}

function Part({ href, label, dot, part, currency }: { href: string; label: string; dot: string; part: PartStanding; currency: string }) {
  return (
    <Link href={href} className="-mx-2 min-w-0 rounded-lg px-2 py-2 transition-colors hover:bg-zinc-50 dark:hover:bg-zinc-800/50">
      <div className="flex items-center gap-2 text-xs text-zinc-500">
        <span aria-hidden className={`size-2 shrink-0 rounded-full ${dot}`} />
        {label} <span className="tabular-nums">{shareLabel(part.share)}</span>
      </div>
      <div className="mt-1 text-lg font-semibold tracking-tight tabular-nums">
        <span className="sm:hidden">{formatCompactAmount(part.value, currency)}</span>
        <Money className="hidden sm:inline" amount={part.value} currency={currency} />
      </div>
      <div className={`text-xs tabular-nums ${toneOf(part.profit)}`}>
        {signOf(part.profit)}
        {formatCompactAmount(Math.abs(part.profit), currency)}
        {part.profitPct != null && ` (${pctText(part.profitPct)})`}
      </div>
    </Link>
  );
}
