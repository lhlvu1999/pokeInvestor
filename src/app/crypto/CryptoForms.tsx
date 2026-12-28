"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Field, Select, TextInput } from "@/components/ui";
import { useToast } from "@/components/Toast";
import { addCryptoTransaction, addCryptoWatch } from "@/lib/server/crypto_actions";
import type { CoinHit } from "@/lib/calc/coingecko";
import { CoinPicker } from "./CoinPicker";

const today = () => new Date().toISOString().slice(0, 10);

export function AddCryptoTransactionForm({ initialCoin = null }: { initialCoin?: CoinHit | null }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [coin, setCoin] = useState<CoinHit | null>(initialCoin);
  const [type, setType] = useState<"buy" | "sell">("buy");
  const [quantity, setQuantity] = useState("");
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    if (!coin) return setError("Search for a coin and pick it first.");
    start(async () => {
      const res = await addCryptoTransaction({
        coinId: coin.id,
        symbol: coin.symbol,
        name: coin.name,
        type,
        quantity,
        amount,
        date,
      });
      if (!res.ok) return setError(res.error);
      toast.show({ kind: "success", message: `Logged ${type} of ${coin.symbol}` });
      setQuantity("");
      setAmount("");
      router.refresh();
    });
  }

  return (
    <Card className="p-5">
      <h2 className="text-sm font-semibold mb-3">Log a buy or sell</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <CoinPicker chosen={coin} onChoose={setCoin} />
        </div>
        <Field label="Type" htmlFor="crypto-type">
          <Select id="crypto-type" value={type} onChange={(e) => setType(e.target.value as "buy" | "sell")}>
            <option value="buy">Buy</option>
            <option value="sell">Sell</option>
          </Select>
        </Field>
        <Field label="Date" htmlFor="crypto-date">
          <TextInput id="crypto-date" type="date" value={date} max={today()} onChange={(e) => setDate(e.target.value)} />
        </Field>
        <Field label="Coins" htmlFor="crypto-qty" hint="How many coins, e.g. 0.025">
          <TextInput id="crypto-qty" inputMode="decimal" value={quantity} onChange={(e) => setQuantity(e.target.value)} />
        </Field>
        <Field
          label={type === "buy" ? "Total paid (USD)" : "Total received (USD)"}
          htmlFor="crypto-amount"
          hint={type === "buy" ? "Fees included" : "After fees"}
        >
          <TextInput id="crypto-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
        </Field>
      </div>
      {error && <p className="text-sm text-rose-600 dark:text-rose-400 mt-3">{error}</p>}
      <div className="mt-4">
        <Button type="button" disabled={pending} onClick={submit}>
          {pending ? "Saving…" : "Save"}
        </Button>
      </div>
    </Card>
  );
}

export function AddCryptoWatchForm({ initialCoin = null }: { initialCoin?: CoinHit | null }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [coin, setCoin] = useState<CoinHit | null>(initialCoin);
  const [direction, setDirection] = useState<"below" | "above">("below");
  const [target, setTarget] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    if (!coin) return setError("Search for a coin and pick it first.");
    start(async () => {
      const res = await addCryptoWatch({
        coinId: coin.id,
        symbol: coin.symbol,
        name: coin.name,
        direction,
        target,
      });
      if (!res.ok) return setError(res.error);
      toast.show({ kind: "success", message: `Watching ${coin.symbol}` });
      setTarget("");
      router.refresh();
    });
  }

  return (
    <Card className="p-5">
      <h2 className="text-sm font-semibold mb-3">Watch a price</h2>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="sm:col-span-2">
          <CoinPicker chosen={coin} onChoose={setCoin} />
        </div>
        <Field label="Alert me when the price is" htmlFor="watch-dir">
          <Select id="watch-dir" value={direction} onChange={(e) => setDirection(e.target.value as "below" | "above")}>
            <option value="below">at or below</option>
            <option value="above">at or above</option>
          </Select>
        </Field>
        <Field label="Target price (USD)" htmlFor="watch-target" hint="Per coin, e.g. 55000 or 0.0000125">
          <TextInput id="watch-target" inputMode="decimal" value={target} onChange={(e) => setTarget(e.target.value)} />
        </Field>
      </div>
      {error && <p className="text-sm text-rose-600 dark:text-rose-400 mt-3">{error}</p>}
      <div className="mt-4">
        <Button type="button" disabled={pending} onClick={submit}>
          {pending ? "Saving…" : "Add watch"}
        </Button>
      </div>
    </Card>
  );
}
