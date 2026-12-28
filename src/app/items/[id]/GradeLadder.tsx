"use client";

import { useState, useTransition } from "react";
import { formatAmount } from "@/lib/currency";
import {
  readGradeLadder,
  type GradeLadder as Ladder,
} from "@/lib/server/grade_ladder_actions";

/**
 * The lowest ask at every grade on the slab's SNKRDUNK page, with the slab's own grade
 * marked. Reading it is one request to SNKRDUNK, made only when the button is pressed;
 * nothing is saved and the slab's price is not touched.
 */
export function GradeLadder({ itemId }: { itemId: string }) {
  const [pending, start] = useTransition();
  const [ladder, setLadder] = useState<Ladder | null>(null);
  const [error, setError] = useState<string | null>(null);

  function read() {
    setError(null);
    start(async () => {
      const res = await readGradeLadder(itemId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setLadder(res.data);
    });
  }

  return (
    <div className="text-[11px] leading-relaxed">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="text-zinc-500">Grade prices:</span>
        <button
          type="button"
          onClick={read}
          disabled={pending}
          className="text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50"
        >
          {pending ? "Reading…" : ladder ? "Read again" : "Show"}
        </button>
      </div>
      {ladder == null && !error && (
        <div className="text-zinc-500">
          What each grade of this card asks on SNKRDUNK, next to this
          slab&apos;s.
        </div>
      )}

      {error && <div className="text-rose-600 dark:text-rose-400">{error}</div>}

      {ladder && ladder.rows.length > 0 && (
        <table className="mt-1 text-[11px] tabular-nums">
          <tbody>
            {ladder.rows
              .filter((r) => r.state !== "none" || r.yours)
              .map((r) => (
              <tr
                key={r.key}
                className={
                  r.yours ? "font-medium" : "text-zinc-600 dark:text-zinc-400"
                }
              >
                <td className="pr-4 py-0.5">
                  {r.label}
                  {r.yours && (
                    <span className="ml-1.5 font-normal text-zinc-500">
                      this slab
                    </span>
                  )}
                </td>
                <td className="text-right py-0.5">
                  {r.state === "ask" && r.cents != null ? (
                    formatAmount(r.cents, "USD")
                  ) : r.state === "none" ? (
                    <span className="text-zinc-400">out of stock</span>
                  ) : (
                    <span className="text-zinc-400">unreadable</span>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}

      {ladder && ladder.rows.some((r) => r.state === "none" && !r.yours) && (
        <div className="mt-0.5 text-zinc-400">
          Out of stock:{" "}
          {ladder.rows
            .filter((r) => r.state === "none" && !r.yours)
            .map((r) => r.label)
            .join(", ")}
        </div>
      )}

      {ladder?.notes.map((n, i) => (
        <div
          key={i}
          className={
            n.kind === "inverted"
              ? "text-amber-700 dark:text-amber-400"
              : "text-zinc-600 dark:text-zinc-400"
          }
        >
          {n.text}
        </div>
      ))}

      {ladder && (
        <div className="text-zinc-500">
          The cheapest ask listed for each grade, before shipping, duty and
          fees, not what any of them sold for.
        </div>
      )}
    </div>
  );
}
