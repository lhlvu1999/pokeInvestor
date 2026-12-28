import Link from "next/link";
import { Card } from "@/components/ui";
import { RangeBar } from "@/components/RangeBar";
import {
  AFTER_DAYS,
  MIN_BUYS,
  MIN_RANGE_READINGS,
  RANGE_DAYS,
  changeText,
  outcomes,
  positionText,
  timingByPhase,
  timingSummary,
  tradeRows,
  type TimingSample,
} from "@/lib/calc/buy_gaps";
import { percentText } from "@/lib/calc/realizable";
import { Figure } from "./Figure";

type Direction = "buy" | "sell";

const WORDS: Record<
  Direction,
  { verb: string; noun: string; Noun: string; ing: string }
> = {
  buy: { verb: "bought", noun: "purchases", Noun: "Purchases", ing: "buying" },
  sell: { verb: "sold", noun: "sales", Noun: "Sales", ing: "selling" },
};

const dayLabel = (d: Date) =>
  d.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });

/** Under the line is good for a buyer, over it for a seller: the colour follows that. */
const changeTone = (change: number, dir: Direction) => {
  if (Math.abs(change) < 0.02) return "";
  const good = dir === "buy" ? change > 0 : change < 0;
  return good
    ? "text-emerald-700 dark:text-emerald-400"
    : "text-rose-700 dark:text-rose-400";
};

/**
 * Where in its recent range the price stood when you traded, by how old the product was,
 * and what the price did over the following `AFTER_DAYS` days. All from the catalogue's
 * dollar prices, so no exchange rate is involved. Describes what happened; not advice.
 */
export function TimingCard({
  samples,
  direction,
}: {
  samples: TimingSample[];
  direction: Direction;
}) {
  const w = WORDS[direction];
  const timing = timingSummary(samples);
  const phases = timingByPhase(samples);
  const next = outcomes(samples);
  const withLater = samples.filter((s) => s.later != null).length;
  const rows = tradeRows(samples);

  return (
    <Card className="p-5">
      <h2 className="font-medium">Where in its range the price stood</h2>
      {timing ? (
        <>
          <p className="text-xs text-zinc-500 mt-0.5 max-w-prose leading-relaxed">
            For {timing.n} {w.noun} of catalogue products (one per product and
            day): the price that day against its lowest and highest price in the{" "}
            {RANGE_DAYS} days before. 0% is the low of that range, 100% the
            high.
          </p>
          <div className="mt-4 grid grid-cols-1 sm:grid-cols-3 gap-4">
            <Figure label="Usual position" note={positionText(timing.median)}>
              {percentText(timing.median)}
            </Figure>
            <Figure
              label={`${w.verb[0].toUpperCase()}${w.verb.slice(1)} near the low`}
              note="in the lowest tenth of the range"
            >
              {percentText(timing.nearLow)}
            </Figure>
            <Figure
              label={`${w.verb[0].toUpperCase()}${w.verb.slice(1)} near the high`}
              note="in the highest tenth of the range"
            >
              {percentText(timing.nearHigh)}
            </Figure>
          </div>
          <ThirdsBar
            low={timing.lowThird}
            mid={timing.midThird}
            high={timing.highThird}
          />
        </>
      ) : (
        <p className="text-sm text-zinc-500 mt-2 max-w-prose">
          Fewer than {MIN_BUYS} {w.noun} of catalogue products have{" "}
          {MIN_RANGE_READINGS} or more daily prices in the {RANGE_DAYS} days
          before them, so there is not enough to say.
        </p>
      )}

      {phases.length > 0 && (
        <div className="mt-5 overflow-x-auto">
          <h3 className="text-sm font-medium">By how old the product was</h3>
          <p className="text-xs text-zinc-500 mt-0.5 max-w-prose leading-relaxed">
            Products usually cost most around their launch and many older sealed
            ones keep rising, so the position depends a lot on when in a
            product&apos;s life you {direction === "buy" ? "buy" : "sell"}.
          </p>
          <table className="mt-2 w-full text-xs sm:text-sm">
            <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
              <tr>
                <th className="py-2 pr-3 text-left font-medium">
                  When you {w.verb}
                </th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium">
                  {w.Noun}
                </th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium">
                  Usual position
                </th>
                <th className="px-2 sm:px-3 py-2 text-right font-medium">
                  In the top third
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
              {phases.map((p) => (
                <tr key={p.phase}>
                  <td className="py-2 pr-3 font-medium">{p.label}</td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums">
                    {p.n}
                  </td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums">
                    {percentText(p.median)}
                  </td>
                  <td className="px-2 sm:px-3 py-2 text-right tabular-nums text-zinc-500">
                    {percentText(p.highThird)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      <div className="mt-5 overflow-x-auto">
        <h3 className="text-sm font-medium">
          What the price did in the {AFTER_DAYS} days after
        </h3>
        {next.length > 0 ? (
          <>
            <p className="text-xs text-zinc-500 mt-0.5 max-w-prose leading-relaxed">
              The product&apos;s market price {AFTER_DAYS} days after each{" "}
              {direction === "buy" ? "purchase" : "sale"}, against its price the
              day you {direction === "buy" ? "bought" : "sold"}, for the{" "}
              {w.noun} old enough to have one ({withLater}). In dollars, so
              exchange rates and what you {direction === "buy" ? "paid" : "got"}{" "}
              do not come into it. Split by where in its range the price stood
              at the time.
            </p>
            <table className="mt-2 w-full text-xs sm:text-sm">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="py-2 pr-3 text-left font-medium">
                    {direction === "buy" ? "Bought" : "Sold"} in
                  </th>
                  <th className="px-2 sm:px-3 py-2 text-right font-medium">
                    {w.Noun}
                  </th>
                  <th className="px-2 sm:px-3 py-2 text-right font-medium">
                    Usual change
                  </th>
                  <th className="px-2 sm:px-3 py-2 text-right font-medium">
                    Higher after
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {next.map((o) => (
                  <tr key={o.third}>
                    <td className="py-2 pr-3 font-medium">{o.label}</td>
                    <td className="px-2 sm:px-3 py-2 text-right tabular-nums">
                      {o.n}
                    </td>
                    <td
                      className={`px-2 sm:px-3 py-2 text-right tabular-nums font-medium ${changeTone(o.median, direction)}`}
                    >
                      {changeText(o.median)}
                    </td>
                    <td className="px-2 sm:px-3 py-2 text-right tabular-nums text-zinc-500">
                      {percentText(o.higher)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-[11px] text-zinc-500 leading-relaxed max-w-prose">
              {direction === "buy"
                ? "A rise after buying is shown in green. "
                : "A fall after selling is shown in green: you sold before it. "}
              The same {AFTER_DAYS} days also reflect the whole market, so
              compare the rows with each other rather than with zero.
            </p>
          </>
        ) : (
          <p className="text-xs text-zinc-500 mt-1 max-w-prose leading-relaxed">
            Not enough {w.noun} are old enough yet: this needs a price{" "}
            {AFTER_DAYS} days after the{" "}
            {direction === "buy" ? "purchase" : "sale"}, and at least 3 of them.
          </p>
        )}
      </div>

      {rows.length > 0 && (
        <details className="mt-5 group">
          <summary className="cursor-pointer text-sm font-medium text-zinc-700 dark:text-zinc-300 hover:underline">
            The {w.noun} behind it
            <span className="text-xs text-zinc-500 font-normal">
              {" "}
              · newest {rows.length}
            </span>
          </summary>
          <div className="mt-2 overflow-x-auto">
            <table className="w-full text-xs sm:text-sm">
              <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
                <tr>
                  <th className="py-2 pr-3 text-left font-medium">
                    {direction === "buy" ? "Bought" : "Sold"}
                  </th>
                  <th className="px-2 sm:px-3 py-2 text-right font-medium">
                    In its range
                  </th>
                  <th className="px-2 sm:px-3 py-2 text-right font-medium">
                    {AFTER_DAYS} days later
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
                {rows.map((r) => (
                  <tr key={r.key}>
                    <td className="py-2 pr-3 min-w-0">
                      <Link
                        href={`/items/${r.itemId}`}
                        className="font-medium hover:underline"
                      >
                        {r.itemName}
                      </Link>
                      <div className="text-[11px] text-zinc-500">
                        {dayLabel(r.tradedOn)} · {r.quantity}{" "}
                        {r.quantity === 1 ? "unit" : "units"}
                      </div>
                    </td>
                    <td className="px-2 sm:px-3 py-2 text-right tabular-nums whitespace-nowrap">
                      {r.position == null ? (
                        <span className="text-zinc-400">—</span>
                      ) : (
                        <span className="inline-flex items-center gap-2 justify-end">
                          <RangeBar position={r.position} />
                          <span className="w-9 text-right font-medium">
                            {percentText(r.position)}
                          </span>
                        </span>
                      )}
                    </td>
                    <td
                      className={`px-2 sm:px-3 py-2 text-right tabular-nums font-medium ${
                        r.change == null ? "" : changeTone(r.change, direction)
                      }`}
                    >
                      {r.change == null ? (
                        <span className="text-zinc-400 font-normal">
                          not yet
                        </span>
                      ) : (
                        changeText(r.change)
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            <p className="mt-2 text-[11px] text-zinc-500 leading-relaxed max-w-prose">
              One line per product and day. &ldquo;Not yet&rdquo; means the{" "}
              {direction === "buy" ? "purchase" : "sale"} is too recent to have
              a price {AFTER_DAYS} days on.
            </p>
          </div>
        </details>
      )}
    </Card>
  );
}

/** Three shares side by side: in the lowest, middle and highest third of the range. */
function ThirdsBar({
  low,
  mid,
  high,
}: {
  low: number;
  mid: number;
  high: number;
}) {
  const pct = (f: number) => `${Math.round(f * 100)}%`;
  return (
    <div className="mt-4">
      <div
        className="flex h-3 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-800"
        role="img"
        aria-label={`In the lowest third of the range ${pct(low)}, the middle third ${pct(mid)}, the highest third ${pct(high)}`}
      >
        <div className="bg-emerald-500/80" style={{ width: `${low * 100}%` }} />
        <div className="bg-zinc-400/70" style={{ width: `${mid * 100}%` }} />
        <div className="bg-rose-500/80" style={{ width: `${high * 100}%` }} />
      </div>
      <div className="mt-1.5 flex flex-wrap justify-between gap-x-4 gap-y-0.5 text-[11px] text-zinc-500 tabular-nums">
        <span>{pct(low)} in the lowest third</span>
        <span>{pct(mid)} in the middle third</span>
        <span>{pct(high)} in the highest third</span>
      </div>
    </div>
  );
}
