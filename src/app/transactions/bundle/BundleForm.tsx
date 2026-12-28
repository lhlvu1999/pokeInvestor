"use client";

import { useRouter } from "next/navigation";
import { useMemo, useState, useTransition } from "react";
import { createBundlePurchase } from "@/lib/server/bundle_purchase";
import { useToast } from "@/components/Toast";
import { CurrencyPicker } from "@/components/CurrencyPicker";
import { ItemThumb } from "@/components/ItemThumb";
import {
  Button,
  ButtonLink,
  Checkbox,
  Field,
  Textarea,
  TextInput,
} from "@/components/ui";
import {
  formatAmount,
  minorToDecimalString,
  parseAmountLoose,
} from "@/lib/currency";
import { splitBundle, type SplitBasis } from "@/lib/calc/bundle_split";
import { ItemPicker, type PickerOption } from "../new/ItemPicker";

export type BundleOption = {
  id: string;
  name: string;
  imageUrl: string | null;
  /** The currency its purchases are in; "" when it has none yet. */
  currency: string;
  held: number;
  market: { priceMinor: number; currency: string } | null;
  setName: string | null;
};

/** `value` is what was typed for "worth each"; null = not touched, so the market price is used. */
type Line = { itemId: string; qty: string; value: string | null };

function nowLocalIso() {
  const d = new Date();
  const offsetMs = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - offsetMs).toISOString().slice(0, 16);
}

/** The typed amount in minor units; null when blank, NaN when it is not an amount. */
function parseMinor(text: string, currency: string): number | null {
  if (text.trim() === "") return null;
  try {
    return parseAmountLoose(text, currency);
  } catch {
    return Number.NaN;
  }
}

const pct = (f: number) => `${Math.round(f * 100)}%`;

export function BundleForm({
  items,
  defaultCurrency,
}: {
  items: BundleOption[];
  defaultCurrency: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, startTransition] = useTransition();
  const [lines, setLines] = useState<Line[]>([]);
  const [focusSignal, setFocusSignal] = useState(0);
  const [pickedCurrency, setPickedCurrency] = useState(defaultCurrency);
  const [goodsStr, setGoodsStr] = useState("");
  const [shippingStr, setShippingStr] = useState("");
  const [basis, setBasis] = useState<SplitBasis>("value");
  const [received, setReceived] = useState(true);
  const [occurredStr, setOccurredStr] = useState(nowLocalIso);
  const [noteStr, setNoteStr] = useState("");
  const [error, setError] = useState<string | null>(null);

  const byId = useMemo(() => new Map(items.map((o) => [o.id, o])), [items]);

  // A product keeps one currency for life, so the first one with purchases sets it for all.
  const lockedCurrency = useMemo(() => {
    for (const l of lines) {
      const c = byId.get(l.itemId)?.currency;
      if (c) return c;
    }
    return undefined;
  }, [lines, byId]);
  const currency = lockedCurrency ?? pickedCurrency;

  const picked = new Set(lines.map((l) => l.itemId));
  const pickerOptions: PickerOption[] = items
    .filter((o) => !picked.has(o.id))
    .map((o) => ({
      id: o.id,
      name: o.name,
      imageUrl: o.imageUrl,
      currency: o.currency || o.market?.currency || defaultCurrency,
      held: o.held,
      marketMinor: o.market?.priceMinor ?? null,
      setName: o.setName,
    }));

  function addItem(id: string) {
    if (!id) return;
    setLines((cur) =>
      cur.some((l) => l.itemId === id)
        ? cur
        : [...cur, { itemId: id, qty: "1", value: null }],
    );
    setFocusSignal((n) => n + 1);
  }
  function patchLine(id: string, patch: Partial<Line>) {
    setLines((cur) =>
      cur.map((l) => (l.itemId === id ? { ...l, ...patch } : l)),
    );
  }
  function removeLine(id: string) {
    setLines((cur) => cur.filter((l) => l.itemId !== id));
  }

  // What each line shows in "worth each": what was typed, else the market price when it is
  // in this purchase's currency.
  const resolved = lines.map((l) => {
    const opt = byId.get(l.itemId);
    const marketDefault =
      opt?.market && opt.market.currency === currency
        ? opt.market.priceMinor
        : null;
    const valueStr =
      l.value ??
      (marketDefault != null
        ? minorToDecimalString(marketDefault, currency)
        : "");
    const value = parseMinor(valueStr, currency);
    return {
      line: l,
      opt,
      valueStr,
      value: value == null || Number.isNaN(value) ? null : value,
      valueBad: value != null && Number.isNaN(value),
      qty: Number(l.qty),
      conflict: Boolean(opt?.currency && opt.currency !== currency),
    };
  });

  const goods = parseMinor(goodsStr, currency);
  const shipping = parseMinor(shippingStr, currency);
  const goodsOk = goods != null && !Number.isNaN(goods) && goods >= 0;
  const shippingOk =
    shipping == null || (!Number.isNaN(shipping) && shipping >= 0);

  const split =
    goodsOk && shippingOk && lines.length > 0
      ? splitBundle({
          goods: goods as number,
          shipping: shipping ?? 0,
          lines: resolved.map((r) => ({ quantity: r.qty, unitValue: r.value })),
          basis,
        })
      : null;
  const missingValue = new Set(
    split && !split.ok && split.reason === "missing_value" ? split.lines : [],
  );
  const badQuantity = new Set(
    split && !split.ok && split.reason === "bad_quantity" ? split.lines : [],
  );

  const anyConflict = resolved.some((r) => r.conflict);
  const anyBadValue = resolved.some((r) => r.valueBad);

  // The first thing standing in the way of saving, said plainly.
  const blocker =
    lines.length < 2
      ? "Add at least two products."
      : !goodsOk
        ? "Enter what you paid for the goods."
        : !shippingOk
          ? "Shipping must be an amount."
          : anyConflict
            ? "A product is in a different currency from the others."
            : anyBadValue
              ? "A value is not an amount."
              : split && !split.ok
                ? split.message
                : !occurredStr
                  ? "Set when you bought them."
                  : null;
  const canSave = blocker == null && split?.ok === true;

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (!canSave || goods == null || Number.isNaN(goods)) return;
    startTransition(async () => {
      const res = await createBundlePurchase({
        lines: resolved.map((r) => ({
          itemId: r.line.itemId,
          quantity: r.qty,
          unitValue: r.valueStr,
        })),
        goods: minorToDecimalString(goods, currency),
        shipping: shippingStr.trim(),
        basis,
        currency,
        occurredAt: new Date(occurredStr),
        received,
        note: noteStr,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      toast.show({
        kind: "success",
        message: `Saved ${res.data.count} purchases · ${formatAmount(res.data.totalMinor, res.data.currency)}`,
      });
      router.push("/history");
      router.refresh();
    });
  }

  const good = split?.ok ? split : null;

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-5">
      <section
        className="flex flex-col gap-3"
        aria-labelledby="bundle-products"
      >
        <h2 id="bundle-products" className="text-sm font-medium">
          What came in the bundle
        </h2>

        {resolved.length > 0 && (
          <ul className="flex flex-col gap-2">
            {resolved.map((r, i) => {
              const s = good?.lines[i];
              const name = r.opt?.name ?? "New product";
              return (
                <li
                  key={r.line.itemId}
                  className="rounded-lg border border-zinc-200 dark:border-zinc-800 p-3 flex flex-col gap-2"
                >
                  <div className="flex items-center gap-3">
                    <ItemThumb
                      imageUrl={r.opt?.imageUrl ?? null}
                      name={name}
                      size={36}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="text-sm truncate">{name}</div>
                      <div className="text-[11px] text-zinc-500">
                        {r.opt ? `${r.opt.held} held` : "just created"}
                        {r.opt?.setName ? ` · ${r.opt.setName}` : ""}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => removeLine(r.line.itemId)}
                      aria-label={`Remove ${name}`}
                      className="h-8 w-8 rounded-md text-zinc-500 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-zinc-100 dark:hover:bg-zinc-900"
                    >
                      ×
                    </button>
                  </div>

                  <div className="grid grid-cols-[5rem_minmax(0,1fr)] gap-3">
                    <label className="flex min-w-0 flex-col gap-1 text-[11px] text-zinc-500">
                      Quantity
                      <TextInput
                        className="w-full min-w-0"
                        type="number"
                        min={1}
                        step={1}
                        inputMode="numeric"
                        value={r.line.qty}
                        aria-label={`Quantity of ${name}`}
                        aria-invalid={badQuantity.has(i)}
                        onChange={(e) =>
                          patchLine(r.line.itemId, { qty: e.target.value })
                        }
                      />
                    </label>
                    <label className="flex min-w-0 flex-col gap-1 text-[11px] text-zinc-500">
                      Worth each ({currency})
                      <TextInput
                        className="w-full min-w-0"
                        inputMode="decimal"
                        value={r.valueStr}
                        placeholder={basis === "value" ? "needed" : "optional"}
                        aria-label={`What one ${name} is worth`}
                        aria-invalid={
                          r.valueBad ||
                          (basis === "value" && missingValue.has(i))
                        }
                        onChange={(e) =>
                          patchLine(r.line.itemId, { value: e.target.value })
                        }
                      />
                    </label>
                  </div>

                  {r.conflict && (
                    <div className="text-xs text-rose-600 dark:text-rose-400">
                      This product is tracked in {r.opt?.currency}, so it
                      can&apos;t be part of a {currency} purchase.
                    </div>
                  )}
                  {!r.conflict && missingValue.has(i) && (
                    <div className="text-xs text-amber-700 dark:text-amber-400">
                      No market price yet. Enter what it is worth, or split by
                      units.
                    </div>
                  )}
                  {s && (
                    <div
                      className="text-xs text-zinc-600 dark:text-zinc-400 tabular-nums"
                      aria-live="polite"
                    >
                      Costs{" "}
                      <span className="font-medium text-zinc-900 dark:text-zinc-100">
                        {formatAmount(s.total, currency)}
                      </span>
                      {r.qty > 1 && (
                        <> · {formatAmount(s.perUnit, currency)} each</>
                      )}
                      {" · "}
                      {pct(s.share)} of the price
                      {s.paidFraction != null && (
                        <> · {pct(s.paidFraction)} of its worth</>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}

        <div>
          <ItemPicker
            items={pickerOptions}
            value=""
            onChange={addItem}
            focusSignal={focusSignal}
            quietRefocus
          />
          <div className="text-[11px] text-zinc-500 mt-1.5">
            {resolved.length === 0
              ? "Search for a product, or type a new name to create it."
              : "Add the next product."}
          </div>
        </div>
      </section>

      <div className="grid grid-cols-2 gap-4">
        <Field
          label="What you paid for the goods"
          htmlFor="goods"
          hint="Tip: 5m = 5,000,000 · 2.5k = 2,500"
        >
          <TextInput
            id="goods"
            className="w-full min-w-0"
            inputMode="decimal"
            value={goodsStr}
            onChange={(e) => setGoodsStr(e.target.value)}
            placeholder="0"
          />
        </Field>
        <Field
          label="Currency"
          htmlFor="currency"
          hint={lockedCurrency ? "Locked to the products' currency" : undefined}
        >
          <CurrencyPicker
            id="currency"
            value={currency}
            disabled={Boolean(lockedCurrency)}
            onChange={(e) => setPickedCurrency(e.target.value)}
          />
        </Field>
      </div>

      <Field label="Shipping on the whole bundle (optional)" htmlFor="shipping">
        <TextInput
          id="shipping"
          inputMode="decimal"
          value={shippingStr}
          onChange={(e) => setShippingStr(e.target.value)}
          placeholder="0"
        />
      </Field>

      <Field
        label="How to divide the price"
        htmlFor="basis"
        hint={
          basis === "value"
            ? "Each product takes a share in proportion to what its units are worth, so a lot bought at 70% of its worth costs 70% of each product's worth."
            : "Every unit costs the same, whatever it is worth."
        }
      >
        <div className="flex gap-2" id="basis">
          {(
            [
              ["value", "By what each is worth"],
              ["units", "The same per unit"],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setBasis(key)}
              aria-pressed={basis === key}
              className={`flex-1 h-10 rounded-md border text-sm font-medium ${
                basis === key
                  ? "border-zinc-900 bg-zinc-100 dark:border-zinc-100 dark:bg-zinc-900"
                  : "border-zinc-300 dark:border-zinc-700"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </Field>

      {good && (
        <div
          className="rounded-lg bg-zinc-50 dark:bg-zinc-900/60 px-3 py-2.5 text-xs text-zinc-600 dark:text-zinc-300 flex flex-col gap-0.5"
          aria-live="polite"
        >
          <div>
            Total paid:{" "}
            <span className="font-medium text-zinc-900 dark:text-zinc-100 tabular-nums">
              {formatAmount(good.total, currency)}
            </span>
            {good.shipping > 0 && (
              <span className="tabular-nums">
                {" "}
                ({formatAmount(good.goods, currency)} goods +{" "}
                {formatAmount(good.shipping, currency)} shipping)
              </span>
            )}
          </div>
          {good.worth != null && good.paidFraction != null && (
            <div>
              Worth{" "}
              <span className="tabular-nums">
                {formatAmount(good.worth, currency)}
              </span>{" "}
              at these values, so you paid{" "}
              <span
                className={`font-medium tabular-nums ${
                  good.paidFraction > 1.05
                    ? "text-amber-700 dark:text-amber-400"
                    : good.paidFraction < 0.95
                      ? "text-emerald-700 dark:text-emerald-400"
                      : ""
                }`}
              >
                {pct(good.paidFraction)}
              </span>{" "}
              of it
              {good.paidFraction > 1.05
                ? ". That is more than they are worth, so check the price or the values."
                : "."}
            </div>
          )}
        </div>
      )}

      <Field label="Fulfillment" htmlFor="received">
        <label className="flex items-center gap-2 text-sm cursor-pointer select-none">
          <Checkbox
            id="received"
            checked={received}
            onChange={(e) => setReceived(e.target.checked)}
          />
          <span>
            Already received{" "}
            <span className="text-zinc-500">
              — uncheck if it is paid for but still on the way
            </span>
          </span>
        </label>
      </Field>

      <Field label="Time" htmlFor="occurredAt">
        <TextInput
          id="occurredAt"
          type="datetime-local"
          required
          value={occurredStr}
          onChange={(e) => setOccurredStr(e.target.value)}
        />
      </Field>

      <Field
        label="Note — where did the bundle come from?"
        htmlFor="note"
        hint="Kept on every purchase, after a line saying they came together."
      >
        <Textarea
          id="note"
          rows={2}
          value={noteStr}
          onChange={(e) => setNoteStr(e.target.value)}
          placeholder="e.g. A collector in Hanoi selling up"
        />
      </Field>

      {error && (
        <div
          ref={(el) => {
            if (el) el.scrollIntoView({ behavior: "smooth", block: "nearest" });
          }}
          className="rounded-md border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 px-3 py-2 text-sm text-rose-700 dark:text-rose-300"
        >
          {error}
        </div>
      )}

      <div className="flex flex-col gap-2">
        {blocker && lines.length > 0 && (
          <div className="text-xs text-zinc-500 sm:text-right">{blocker}</div>
        )}
        <div className="grid grid-cols-2 gap-2 sm:flex sm:items-center sm:justify-end">
          <ButtonLink
            href="/transactions/new"
            variant="secondary"
            className="order-2 sm:order-1"
          >
            Cancel
          </ButtonLink>
          <Button
            type="submit"
            className="order-1 col-span-2 sm:order-2 sm:col-span-1"
            disabled={pending || !canSave}
          >
            {pending
              ? "Saving..."
              : lines.length >= 2
                ? `Save ${lines.length} purchases`
                : "Save purchases"}
          </Button>
        </div>
      </div>
    </form>
  );
}
