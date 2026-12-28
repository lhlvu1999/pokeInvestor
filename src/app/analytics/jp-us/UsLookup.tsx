"use client";

/**
 * The controls that look up US asking prices (eBay) for the slabs on the Japan vs US
 * page. The browser drives the loop, a few slabs per request, so progress is live and a
 * run can be stopped; each slab is one eBay search. Nothing here changes a valuation.
 */

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { useToast } from "@/components/Toast";
import { lookUpUsPrices } from "@/lib/server/price_compare_actions";

/** Slabs per server round trip. */
const CHUNK = 5;

const button =
  "inline-flex items-center justify-center rounded-md px-3 h-9 text-sm font-medium border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50";

export type LookupTarget = {
  id: string;
  kind: "item" | "watch";
  /** A slab you hold, or a card you are watching: what "only mine" keeps. */
  mine: boolean;
  needed: boolean;
};

export function UsLookup({ targets }: { targets: LookupTarget[] }) {
  const router = useRouter();
  const toast = useToast();
  const [mineOnly, setMineOnly] = useState(true);
  const [progress, setProgress] = useState<{
    done: number;
    total: number;
  } | null>(null);
  const stop = useRef(false);

  const scope = targets.filter((t) => !mineOnly || t.mine);
  const missing = scope.filter((t) => t.needed);

  async function run(list: LookupTarget[]) {
    stop.current = false;
    setProgress({ done: 0, total: list.length });
    const tally = { saved: 0, noData: 0, recent: 0, errors: 0 };
    let firstError: string | null = null;
    let stopped = false;
    for (let i = 0; i < list.length && !stop.current; i += CHUNK) {
      const res = await lookUpUsPrices(
        list.slice(i, i + CHUNK).map((t) => ({ id: t.id, kind: t.kind })),
      );
      if (!res.ok) {
        firstError = res.error;
        break;
      }
      for (const o of res.data.outcomes) {
        if (o.status === "saved") tally.saved += 1;
        else if (o.status === "no_data") tally.noData += 1;
        else if (o.status === "cooldown") tally.recent += 1;
        else {
          tally.errors += 1;
          firstError ??= o.message ?? "eBay lookup failed";
        }
      }
      setProgress({ done: Math.min(i + CHUNK, list.length), total: list.length });
      if (res.data.stop) {
        stopped = true;
        break;
      }
    }
    setProgress(null);
    const parts = [
      tally.saved ? `${tally.saved} looked up` : null,
      tally.noData ? `${tally.noData} with too few listings` : null,
      tally.recent ? `${tally.recent} skipped (looked up recently)` : null,
      tally.errors ? `${tally.errors} failed` : null,
    ].filter(Boolean);
    toast.show({
      kind: firstError || stopped ? "error" : "success",
      message:
        (parts.length ? parts.join(", ") + "." : "Nothing to look up.") +
        (firstError ? ` ${firstError}` : ""),
    });
    router.refresh();
  }

  const busy = progress !== null;

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center gap-3 flex-wrap">
        {progress ? (
          <button
            type="button"
            className={button}
            onClick={() => {
              stop.current = true;
            }}
          >
            Stop ({progress.done}/{progress.total})
          </button>
        ) : (
          <>
            <button
              type="button"
              className={button}
              disabled={busy || missing.length === 0}
              onClick={() => void run(missing)}
            >
              Look up the {missing.length} missing
            </button>
            <button
              type="button"
              className={button}
              disabled={busy || scope.length === 0}
              onClick={() => void run(scope)}
            >
              Refresh all {scope.length}
            </button>
          </>
        )}
        <label className="inline-flex items-center gap-2 text-sm cursor-pointer select-none">
          <input
            type="checkbox"
            checked={mineOnly}
            onChange={(e) => setMineOnly(e.target.checked)}
            disabled={progress !== null}
            className="h-3.5 w-3.5"
          />
          Only slabs I hold or watch
        </label>
      </div>
      <p className="text-[11px] text-zinc-500 max-w-prose leading-relaxed">
        Each card is one eBay search, a few at a time. A card looked up in the
        last few hours is skipped. These prices are kept only for this page and
        never change what a slab is valued at.
      </p>
    </div>
  );
}

/** Look one slab up again now (ignores the recent-lookup skip). */
export function RowLookup({
  id,
  kind,
  name,
}: {
  id: string;
  kind: "item" | "watch";
  name: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      aria-label={`Look up the US price of ${name} again`}
      onClick={() =>
        startTransition(async () => {
          const res = await lookUpUsPrices([{ id, kind }], true);
          if (!res.ok) {
            toast.show({ kind: "error", message: res.error });
            return;
          }
          const o = res.data.outcomes[0];
          toast.show({
            kind: o?.status === "saved" ? "success" : "info",
            message:
              o?.status === "saved"
                ? "Looked up the US price."
                : (o?.message ?? "Nothing found."),
          });
          router.refresh();
        })
      }
      className="text-[11px] text-zinc-500 hover:underline disabled:opacity-50"
    >
      {pending ? "Looking…" : "Look up"}
    </button>
  );
}
