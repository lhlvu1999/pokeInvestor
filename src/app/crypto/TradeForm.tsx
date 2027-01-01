"use client";

/**
 * Log a crypto buy or sell, or change one. You type how many coins and either the price of one or the total; the other
 * is worked out and shown as you type, so a slip is easy to see before it is saved.
 */

import { useCallback, useId, useRef, useState, useTransition } from "react";
import { createPortal } from "react-dom";
import { useRouter } from "next/navigation";
import { Button, Card, Field, Select, TextInput } from "@/components/ui";
import { SlideOver } from "@/components/SlideOver";
import { useToast } from "@/components/Toast";
import { addCryptoTransaction, updateCryptoTransaction } from "@/lib/server/crypto_actions";
import type { CoinHit } from "@/lib/calc/coingecko";
import { formatQuantity, formatUsdPrice } from "@/lib/calc/crypto";
import { moneyText, pricePerCoin, readTrade, tradeText, type Trade, type TradeBasis, type TradeText } from "@/lib/calc/crypto_trade";
import { CoinPicker } from "./CoinPicker";
import { usd } from "./format";

/** Today where you are, not in Greenwich. */
const today = () => new Date().toLocaleDateString("en-CA");

export type SavedTrade = Trade & { id: string; type: "buy" | "sell"; occurredOn: string; coin: CoinHit };

const NEW: TradeText = { quantity: "", basis: "price", money: "" };

function TradeForm({ initialCoin = null, saved, onDone }: { initialCoin?: CoinHit | null; saved?: SavedTrade; onDone?: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const id = useId();
  const [pending, start] = useTransition();
  const [coin, setCoin] = useState<CoinHit | null>(saved?.coin ?? initialCoin);
  const [type, setType] = useState<"buy" | "sell">(saved?.type ?? "buy");
  const [text, setText] = useState<TradeText>(() => (saved ? tradeText(saved) : NEW));
  const [date, setDate] = useState(() => saved?.occurredOn ?? today());
  const [error, setError] = useState<string | null>(null);

  const read = readTrade(text);
  const buying = type === "buy";
  const basisLabel: Record<TradeBasis, string> = { price: "Price per coin", total: buying ? "Total paid" : "Total received" };

  function change(next: Partial<TradeText>) {
    setError(null);
    setText({ ...text, ...next });
  }

  /** Switching keeps the trade: what was typed as a price comes back as its total, and the other way round. */
  function setBasis(basis: TradeBasis) {
    if (basis === text.basis) return;
    change({ basis, money: read.ok ? moneyText(read.trade, basis) : "" });
  }

  function submit() {
    setError(null);
    if (!coin) return setError("Search for a coin and pick it first.");
    if (!read.ok) return setError(read.error);
    start(async () => {
      const input = { coinId: coin.id, symbol: coin.symbol, name: coin.name, type, ...text, date };
      const res = saved ? await updateCryptoTransaction(saved.id, input) : await addCryptoTransaction(input);
      if (!res.ok) return setError(res.error);
      toast.show({ kind: "success", message: saved ? `Saved the ${coin.symbol} ${type}` : `Logged ${type} of ${coin.symbol}` });
      if (!saved) setText({ ...text, quantity: "", money: "" });
      router.refresh();
      onDone?.();
    });
  }

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        submit();
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <CoinPicker chosen={coin} onChoose={setCoin} />
        </div>
        <Field label="Type" htmlFor={`${id}-type`}>
          <Select id={`${id}-type`} value={type} onChange={(e) => setType(e.target.value as "buy" | "sell")}>
            <option value="buy">Buy</option>
            <option value="sell">Sell</option>
          </Select>
        </Field>
        <Field label="Date" htmlFor={`${id}-date`}>
          <TextInput id={`${id}-date`} type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <div className="sm:col-span-2 flex flex-wrap items-center gap-2 text-sm">
          <span className="text-zinc-500" id={`${id}-basis`}>
            Enter the
          </span>
          <div className="flex gap-1" role="group" aria-labelledby={`${id}-basis`}>
            {(["price", "total"] as const).map((b) => (
              <button
                key={b}
                type="button"
                aria-pressed={text.basis === b}
                onClick={() => setBasis(b)}
                className={`px-2.5 py-1 rounded-md text-xs font-medium transition-colors ${
                  text.basis === b ? "bg-zinc-900 text-white dark:bg-accent dark:text-zinc-950" : "text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                }`}
              >
                {basisLabel[b]}
              </button>
            ))}
          </div>
        </div>
        <Field label="Coins" htmlFor={`${id}-qty`} hint="How many coins, e.g. 0.025">
          <TextInput id={`${id}-qty`} inputMode="decimal" autoComplete="off" value={text.quantity} onChange={(e) => change({ quantity: e.target.value })} />
        </Field>
        <Field
          label={`${basisLabel[text.basis]} (USD)`}
          htmlFor={`${id}-money`}
          hint={text.basis === "price" ? "Fees are not added. To count them, enter the total" : buying ? "Fees included" : "After fees"}
        >
          <TextInput id={`${id}-money`} inputMode="decimal" autoComplete="off" value={text.money} onChange={(e) => change({ money: e.target.value })} />
        </Field>
      </div>
      <p className="mt-3 min-h-5 text-sm text-zinc-500 tabular-nums" aria-live="polite">
        {read.ok && (
          <>
            {formatQuantity(read.trade.quantity)} {coin?.symbol ?? "coins"} at {formatUsdPrice(pricePerCoin(read.trade))} each ={" "}
            <span className="font-medium text-zinc-900 dark:text-zinc-100">{usd(read.trade.totalCents)}</span> {buying ? "paid" : "received"}
          </>
        )}
      </p>
      {error && (
        <p role="alert" className="text-sm text-rose-600 dark:text-rose-400 mt-1">
          {error}
        </p>
      )}
      <div className="mt-3 flex gap-2">
        <Button type="submit" disabled={pending}>
          {pending ? "Saving…" : saved ? "Save changes" : "Save"}
        </Button>
        {saved && (
          <Button type="button" variant="secondary" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </form>
  );
}

export function AddCryptoTransactionForm({ initialCoin = null }: { initialCoin?: CoinHit | null }) {
  return (
    <Card className="p-5">
      <h2 className="text-sm font-semibold mb-3">Log a buy or sell</h2>
      <TradeForm initialCoin={initialCoin} />
    </Card>
  );
}

export function EditCryptoTradeButton({ trade }: { trade: SavedTrade }) {
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    button.current?.focus();
  }, []);
  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={`Edit this ${trade.coin.symbol} ${trade.type}`}
        className="text-xs text-zinc-600 dark:text-zinc-300 hover:text-zinc-900 dark:hover:text-zinc-100"
        onClick={() => setOpen(true)}
      >
        Edit
      </button>
      {/* On the page itself, not in the table cell it was opened from, whose alignment it would take on. */}
      {open &&
        createPortal(
          <SlideOver label={`Edit ${trade.type}`} ariaLabel={`Edit this ${trade.coin.symbol} ${trade.type}`} onClose={close}>
            <div className="p-4">
              <TradeForm saved={trade} onDone={close} />
            </div>
          </SlideOver>,
          document.body,
        )}
    </>
  );
}
