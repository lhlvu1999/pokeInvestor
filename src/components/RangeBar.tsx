/**
 * A track from the low to the high of a price's recent range, with a dot where the price stands
 * (0 at the low, 1 at the high). The dot is green in the lowest third, red in the highest and grey
 * between, which reads "cheap for lately" and "dear for lately", not "buy" or "sell".
 */
export function RangeBar({ position }: { position: number }) {
  return (
    <span
      className="relative inline-block h-1.5 w-16 rounded-full bg-zinc-200 dark:bg-zinc-700"
      role="img"
      aria-label={`${Math.round(position * 100)}% of the way up its range`}
    >
      <span
        className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full ${
          position >= 2 / 3
            ? "bg-rose-500"
            : position < 1 / 3
              ? "bg-emerald-500"
              : "bg-zinc-500"
        }`}
        style={{ left: `${position * 100}%` }}
      />
    </span>
  );
}
