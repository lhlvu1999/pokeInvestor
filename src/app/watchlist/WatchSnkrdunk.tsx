"use client";

/**
 * The SNKRDUNK controls of a watch entry: link a card and set the US-dollar target
 * (`WatchSnkrdunkEditor`, in the product cell), and read the ask now
 * (`WatchAskRefreshButton`, in the ask cell).
 */

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { TextInput } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { formatAmount } from "@/lib/currency";
import {
  DEFAULT_SNKRDUNK_GRADE,
  gradeLabel,
  guessSnkrdunkGrade,
  parseProductRef,
} from "@/lib/calc/snkrdunk";
import { ASK_CURRENCY } from "@/lib/calc/watch_ask";
import {
  refreshWatchAskNow,
  stopTrackingOnSnkrdunk,
  trackOnSnkrdunk,
} from "@/lib/server/watch_snkrdunk_actions";
import type { WatchAskOutcome } from "@/lib/server/watch_asks";
import { SnkrdunkCardPicker } from "@/components/SnkrdunkCardPicker";

const smallButton =
  "inline-flex items-center justify-center rounded-md px-3 h-9 text-sm font-medium border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50";

/** One line for what a read of the ask came to. */
function readMessage(read: WatchAskOutcome | null): {
  kind: "success" | "info" | "error";
  message: string;
} {
  if (!read) return { kind: "info", message: "Saved." };
  switch (read.status) {
    case "saved":
      return {
        kind: "success",
        message:
          read.askCents != null
            ? `Lowest ask on SNKRDUNK: ${formatAmount(read.askCents, ASK_CURRENCY)}.`
            : "Read the ask.",
      };
    case "held":
      return {
        kind: "info",
        message:
          read.message ?? "The ask jumped; waiting for a second reading.",
      };
    case "out_of_stock":
      return {
        kind: "info",
        message: `Saved, no ask yet: ${read.message ?? "out of stock."}`,
      };
    case "cooldown":
      return { kind: "info", message: "Read recently; nothing new." };
    default:
      return {
        kind: "error",
        message: `Saved, but the ask could not be read: ${read.message ?? "unknown error"}`,
      };
  }
}

export function WatchSnkrdunkEditor({
  entryId,
  entryName,
  tracked,
  targetUsd,
}: {
  entryId: string;
  entryName: string;
  /** The card now linked, if any. */
  tracked: {
    cardId: string;
    grade: string | null;
    title: string | null;
  } | null;
  /** The current target in dollars ("120"), or "" when none is set in dollars. */
  targetUsd: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState(
    tracked ? `https://snkrdunk.com/en/trading-cards/${tracked.cardId}` : "",
  );
  const [grade, setGrade] = useState<string>(
    tracked?.grade ?? guessSnkrdunkGrade(entryName) ?? DEFAULT_SNKRDUNK_GRADE,
  );
  const [target, setTarget] = useState(targetUsd);
  const [error, setError] = useState<string | null>(null);

  function save() {
    setError(null);
    if (parseProductRef(link) == null) {
      setError("Pick a card, or paste its SNKRDUNK page address.");
      return;
    }
    startTransition(async () => {
      const res = await trackOnSnkrdunk({
        entryId,
        ref: link,
        grade,
        targetBuyPrice: target,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.show(readMessage(res.data.read));
      setOpen(false);
      router.refresh();
    });
  }

  function stop() {
    startTransition(async () => {
      const res = await stopTrackingOnSnkrdunk(entryId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.show({ kind: "info", message: "Stopped tracking on SNKRDUNK." });
      setOpen(false);
      router.refresh();
    });
  }

  return (
    <div className="mt-1 text-[11px] text-zinc-500">
      {tracked && (
        <div className="leading-relaxed">
          SNKRDUNK {tracked.grade ? gradeLabel(tracked.grade) : ""}
          {tracked.title && <>: {tracked.title}</>}{" "}
          <a
            href={`https://snkrdunk.com/en/trading-cards/${tracked.cardId}`}
            target="_blank"
            rel="noreferrer"
            className="hover:underline"
          >
            open ↗
          </a>
        </div>
      )}
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="hover:underline"
      >
        {open
          ? "Close"
          : tracked
            ? "Edit SNKRDUNK tracking"
            : "+ Track on SNKRDUNK"}
      </button>

      {open && (
        <div className="mt-2 flex flex-col gap-2 rounded border border-zinc-200 dark:border-zinc-800 p-2.5 max-w-lg">
          <SnkrdunkCardPicker
            link={link}
            onLink={setLink}
            grade={grade}
            onGrade={setGrade}
            searchText={entryName}
            label={entryName}
          />
          <div className="flex items-end gap-2 flex-wrap">
            <div>
              <label className="text-[11px] uppercase tracking-wider text-zinc-500">
                Target buy price, US$
              </label>
              <TextInput
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                inputMode="decimal"
                placeholder="none"
                aria-label={`Target buy price in US dollars for ${entryName}`}
                className="w-32"
              />
            </div>
            <button
              type="button"
              onClick={save}
              disabled={pending || link.trim() === ""}
              className={smallButton}
            >
              {pending ? "Working…" : "Save & read ask"}
            </button>
            {tracked && (
              <button
                type="button"
                onClick={stop}
                disabled={pending}
                className={smallButton}
              >
                Stop tracking
              </button>
            )}
          </div>
          <div className="text-[11px] text-zinc-500">
            Targets here are in US dollars, the currency SNKRDUNK shows. Saving
            reads the lowest ask for that grade once, right away.
          </div>
          {error && (
            <div className="text-[11px] text-rose-600 dark:text-rose-400">
              {error}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function WatchAskRefreshButton({
  entryId,
  entryName,
}: {
  entryId: string;
  entryName: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();

  return (
    <button
      type="button"
      disabled={pending}
      onClick={() =>
        startTransition(async () => {
          const res = await refreshWatchAskNow(entryId);
          if (!res.ok) {
            toast.show({ kind: "error", message: res.error });
            return;
          }
          toast.show(readMessage(res.data));
          router.refresh();
        })
      }
      aria-label={`Read the SNKRDUNK ask for ${entryName} now`}
      className="text-[11px] text-zinc-500 hover:underline disabled:opacity-50"
    >
      {pending ? "Reading…" : "Refresh"}
    </button>
  );
}
