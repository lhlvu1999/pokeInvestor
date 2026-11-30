"use client";

/**
 * SNKRDUNK price for a single item (graded slabs, mainly Japanese ones).
 *
 * Paste the card's SNKRDUNK page address and pick the grade; from then on the item
 * is priced from that page's lowest ask, in the bulk refresh, the scheduled run and
 * the button here. Only when SNKRDUNK has no price for it (the grade is out of stock,
 * the page can't be read) do the bulk and scheduled refreshes use TCGplayer or eBay;
 * the button here reports the problem instead. The panel shows the card
 * title SNKRDUNK reports for the link, so a wrong link is easy to spot.
 */

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  refreshPriceFromSnkrdunk,
  setSnkrdunkLink,
  type SnkrdunkRefreshResult,
} from "@/lib/server/prices";
import { DEFAULT_SNKRDUNK_GRADE, SNKRDUNK_GRADES } from "@/lib/calc/snkrdunk";
import { formatAmount } from "@/lib/currency";
import { describeHold } from "@/lib/calc/price_guard";
import { useToast } from "@/components/Toast";
import { Select, TextInput } from "@/components/ui";
import {
  SnkrdunkSaleForm,
  type SnkrdunkAsk,
  type SnkrdunkSale,
} from "./SnkrdunkSaleForm";

export function SnkrdunkPanel({
  itemId,
  initialId,
  initialGrade,
  sale,
  lastAsk,
}: {
  itemId: string;
  initialId: string | null;
  initialGrade: string | null;
  sale: SnkrdunkSale | null;
  lastAsk: SnkrdunkAsk | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [savedId, setSavedId] = useState(initialId);
  const [link, setLink] = useState(
    initialId ? `https://snkrdunk.com/en/trading-cards/${initialId}` : "",
  );
  const [grade, setGrade] = useState(initialGrade ?? DEFAULT_SNKRDUNK_GRADE);
  const [result, setResult] = useState<SnkrdunkRefreshResult | null>(null);
  const [err, setErr] = useState<string | null>(null);

  function save() {
    setErr(null);
    startTransition(async () => {
      const res = await setSnkrdunkLink(itemId, link, grade);
      if (!res.ok) {
        setErr(res.error);
        return;
      }
      const cleared = link.trim() === "";
      setSavedId(
        cleared
          ? null
          : (link.match(/(\d{1,12})\/?(?:\?|$)/)?.[1] ?? link.trim()),
      );
      setResult(null);
      toast.show({
        kind: "success",
        message: cleared ? "SNKRDUNK link cleared" : "SNKRDUNK link saved",
      });
      router.refresh();
    });
  }

  function refresh() {
    setErr(null);
    startTransition(async () => {
      const res = await refreshPriceFromSnkrdunk(itemId);
      if (!res.ok) {
        setErr(res.error);
        setResult(null);
        return;
      }
      setResult(res.data);
      toast.show({
        kind: res.data.saved ? "success" : "info",
        message: res.data.held
          ? describeHold("snkrdunk", res.data.currency, res.data.held)
          : res.data.saved
            ? `Saved ${formatAmount(res.data.priceCents, res.data.currency)} from SNKRDUNK`
            : `Ask is ${formatAmount(res.data.priceCents, res.data.currency)}; not saved, this slab is valued at your last sale`,
      });
      router.refresh();
    });
  }

  const button =
    "inline-flex items-center justify-center gap-2 rounded-md px-3 h-9 text-sm font-medium border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50";

  return (
    <div className="flex flex-col gap-2">
      <div className="text-xs font-medium">SNKRDUNK</div>
      <TextInput
        value={link}
        onChange={(e) => setLink(e.target.value)}
        placeholder="https://snkrdunk.com/en/trading-cards/12345"
        aria-label="SNKRDUNK card page"
      />
      <div className="flex items-center gap-2 flex-wrap">
        <Select
          value={grade}
          onChange={(e) => setGrade(e.target.value)}
          aria-label="Grade to price"
          className="w-auto"
        >
          {SNKRDUNK_GRADES.map((g) => (
            <option key={g.key} value={g.key}>
              {g.label}
            </option>
          ))}
        </Select>
        <button
          type="button"
          onClick={save}
          disabled={pending}
          className={button}
        >
          Save link
        </button>
        <button
          type="button"
          onClick={refresh}
          disabled={pending || !savedId}
          className={button}
        >
          {pending ? "Working…" : "Refresh from SNKRDUNK"}
        </button>
      </div>

      <div className="text-[10px] text-zinc-500">
        With a link, this item is priced from SNKRDUNK&apos;s{" "}
        <strong>lowest asking price</strong> for the grade (not a sold price).
        If SNKRDUNK has none, the bulk and scheduled refreshes use TCGplayer or
        eBay instead. Pages are read one at a time, a few seconds apart.
      </div>

      {err && (
        <div className="text-xs text-rose-600 dark:text-rose-400">{err}</div>
      )}

      {result && (
        <div className="rounded border border-zinc-200 dark:border-zinc-800 p-2.5 flex flex-col gap-1 bg-zinc-50 dark:bg-zinc-900/50">
          <div className="flex items-baseline gap-2 flex-wrap">
            <span className="text-lg font-semibold tabular-nums">
              {formatAmount(result.priceCents, result.currency)}
            </span>
            <span className="text-[11px] text-zinc-500">
              ask {formatAmount(result.rawMinor, "USD")} ·{" "}
              {SNKRDUNK_GRADES.find((g) => g.key === result.grade)?.label}
            </span>
          </div>
          {result.title && (
            <div className="text-[11px] text-zinc-600 dark:text-zinc-400">
              Page: {result.title}
            </div>
          )}
          {result.held ? (
            <div className="text-[11px] text-amber-700 dark:text-amber-400">
              {describeHold("snkrdunk", result.currency, result.held)} Approve or reject it
              above.
            </div>
          ) : (
            !result.saved && (
              <div className="text-[11px] text-amber-700 dark:text-amber-400">
                Not saved: this slab is valued at your last sale.
              </div>
            )
          )}
        </div>
      )}

      {savedId && (
        <SnkrdunkSaleForm itemId={itemId} sale={sale} lastAsk={lastAsk} />
      )}
    </div>
  );
}
