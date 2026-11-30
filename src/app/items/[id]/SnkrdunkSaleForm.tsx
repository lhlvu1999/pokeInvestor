"use client";

/**
 * The last sale price of a slab on SNKRDUNK, and which number values it.
 *
 * SNKRDUNK shows its Trading History (what slabs actually sold for) to logged-in
 * users only, so this app does not read it: you look it up yourself and type the
 * sale here. Next to it sits the lowest ask the app reads from the public page, and
 * you choose which of the two the slab is valued at.
 */

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { setSnkrdunkSale } from "@/lib/server/prices";
import { soldAgeDays, type SnkrdunkBasis } from "@/lib/calc/snkrdunk";
import { formatAmount, minorToDecimalString } from "@/lib/currency";
import { CurrencyPicker } from "@/components/CurrencyPicker";
import { useToast } from "@/components/Toast";
import { TextInput } from "@/components/ui";

export type SnkrdunkSale = {
  cents: number;
  currency: string;
  /** YYYY-MM-DD */
  soldOn: string;
  basis: SnkrdunkBasis;
};

export type SnkrdunkAsk = { cents: number; currency: string; at: string };

const todayLocal = () => new Date().toLocaleDateString("en-CA");

export function SnkrdunkSaleForm({
  itemId,
  sale,
  lastAsk,
}: {
  itemId: string;
  sale: SnkrdunkSale | null;
  lastAsk: SnkrdunkAsk | null;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [price, setPrice] = useState(
    sale ? minorToDecimalString(sale.cents, sale.currency) : "",
  );
  const [currency, setCurrency] = useState(sale?.currency ?? "USD");
  const [soldOn, setSoldOn] = useState(sale?.soldOn ?? "");
  const [basis, setBasis] = useState<SnkrdunkBasis>(sale?.basis ?? "ask");
  const [err, setErr] = useState<string | null>(null);

  function save(clear = false) {
    setErr(null);
    startTransition(async () => {
      const res = await setSnkrdunkSale(itemId, {
        price: clear ? "" : price,
        currency,
        soldOn,
        basis,
      });
      if (!res.ok) {
        setErr(res.error);
        return;
      }
      if (clear) {
        setPrice("");
        setSoldOn("");
        setBasis("ask");
      }
      toast.show({
        kind: res.data.note ? "info" : "success",
        message:
          res.data.note ??
          (clear
            ? "Last sale cleared"
            : basis === "sold"
              ? "Valued at your last sale"
              : "Last sale saved"),
      });
      router.refresh();
    });
  }

  const button =
    "inline-flex items-center justify-center gap-2 rounded-md px-3 h-9 text-sm font-medium border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50";

  return (
    <div className="flex flex-col gap-2 pt-2 border-t border-zinc-200 dark:border-zinc-800">
      <div className="text-xs font-medium">Last sold on SNKRDUNK</div>

      <div className="text-[11px] text-zinc-600 dark:text-zinc-400 flex flex-col gap-0.5">
        <span>
          Lowest ask:{" "}
          {lastAsk
            ? `${formatAmount(lastAsk.cents, lastAsk.currency)} (saved ${new Date(lastAsk.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })})`
            : "not saved yet"}
        </span>
        <span>
          Last sold:{" "}
          {sale
            ? `${formatAmount(sale.cents, sale.currency)} on ${sale.soldOn} (${soldAgeDays(sale.soldOn, new Date())} days ago)`
            : "not entered"}
        </span>
      </div>

      <div className="flex items-center gap-2 flex-wrap">
        <TextInput
          value={price}
          onChange={(e) => setPrice(e.target.value)}
          inputMode="decimal"
          placeholder="Sold price"
          aria-label="Last sold price"
          className="w-32"
        />
        <CurrencyPicker
          value={currency}
          onChange={(e) => setCurrency(e.target.value)}
          aria-label="Currency of the sold price"
          className="w-auto"
        />
        <TextInput
          type="date"
          value={soldOn}
          onChange={(e) => setSoldOn(e.target.value)}
          aria-label="Sale date"
          className="w-auto"
        />
        <button
          type="button"
          onClick={() => setSoldOn(todayLocal())}
          className="text-xs text-zinc-500 hover:underline"
        >
          today
        </button>
      </div>

      <fieldset className="flex flex-col gap-1 text-xs">
        <legend className="text-[11px] text-zinc-500 mb-0.5">
          Value this slab at
        </legend>
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="radio"
            name={`basis-${itemId}`}
            checked={basis === "ask"}
            onChange={() => setBasis("ask")}
            className="accent-zinc-900 dark:accent-zinc-100"
          />
          Lowest ask (refreshed from the page)
        </label>
        <label className="inline-flex items-center gap-1.5 cursor-pointer">
          <input
            type="radio"
            name={`basis-${itemId}`}
            checked={basis === "sold"}
            onChange={() => setBasis("sold")}
            className="accent-zinc-900 dark:accent-zinc-100"
          />
          Last sold (stays until you change it)
        </label>
      </fieldset>

      <div className="flex items-center gap-2 flex-wrap">
        <button
          type="button"
          onClick={() => save(false)}
          disabled={pending || price.trim() === ""}
          className={button}
        >
          {pending ? "Working…" : "Save last sale"}
        </button>
        {sale && (
          <button
            type="button"
            onClick={() => save(true)}
            disabled={pending}
            className="text-xs text-zinc-500 hover:underline disabled:opacity-50"
          >
            Clear
          </button>
        )}
      </div>

      <div className="text-[10px] text-zinc-500">
        SNKRDUNK shows its Trading History only to logged-in users, so this app
        doesn&apos;t read it: look up the latest sale yourself and type it here.
        A sale value is not refreshed, so it can go stale; the age is shown
        above.
      </div>

      {err && (
        <div className="text-xs text-rose-600 dark:text-rose-400">{err}</div>
      )}
    </div>
  );
}
