"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, Field, Select, Textarea, TextInput } from "@/components/ui";
import { useToast } from "@/components/Toast";
import type { CoinHit } from "@/lib/calc/coingecko";
import { HORIZONS, NOTE_MAX, horizonLabel } from "@/lib/calc/crypto_plan";
import {
  deleteCryptoPlan,
  removeCryptoTarget,
  saveCryptoPlan,
  setCryptoTarget,
} from "@/lib/server/crypto_plan_actions";
import { CoinPicker } from "./CoinPicker";

type CoinRef = { id: string; symbol: string; name: string };

/** One row's target box: type a percentage and save, or remove the target. */
export function TargetInput({ coin, initial }: { coin: CoinRef; initial: number | null }) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [value, setValue] = useState(initial == null ? "" : String(initial));
  const [error, setError] = useState<string | null>(null);
  const changed = value.trim() !== (initial == null ? "" : String(initial));

  function save() {
    setError(null);
    start(async () => {
      const res = await setCryptoTarget({ coinId: coin.id, symbol: coin.symbol, name: coin.name, pct: value });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      router.refresh();
    });
  }

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center gap-1.5">
        <TextInput
          value={value}
          inputMode="decimal"
          aria-label={`Target percent for ${coin.symbol}`}
          placeholder="—"
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && changed && value.trim()) save();
          }}
          className="w-20 h-8 text-right tabular-nums"
        />
        <span className="text-sm text-zinc-500">%</span>
        {changed && value.trim() && (
          <Button type="button" className="h-8 px-3" disabled={pending} onClick={save}>
            {pending ? "…" : "Save"}
          </Button>
        )}
        {initial != null && !changed && (
          <button
            type="button"
            disabled={pending}
            className="text-xs text-zinc-400 hover:text-rose-600 disabled:opacity-50"
            onClick={() =>
              start(async () => {
                const res = await removeCryptoTarget(coin.id);
                if (!res.ok) toast.show({ kind: "error", message: res.error });
                else router.refresh();
              })
            }
          >
            Remove
          </button>
        )}
      </div>
      {error && <p className="text-xs text-rose-600 dark:text-rose-400 max-w-56 text-right">{error}</p>}
    </div>
  );
}

/** Add a target for any coin, including one you do not hold yet. */
export function AddTargetForm() {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [coin, setCoin] = useState<CoinHit | null>(null);
  const [pct, setPct] = useState("");
  const [error, setError] = useState<string | null>(null);

  function submit() {
    setError(null);
    if (!coin) return setError("Search for a coin and pick it first.");
    start(async () => {
      const res = await setCryptoTarget({ coinId: coin.id, symbol: coin.symbol, name: coin.name, pct });
      if (!res.ok) return setError(res.error);
      toast.show({ kind: "success", message: `Target set for ${coin.symbol}` });
      setCoin(null);
      setPct("");
      router.refresh();
    });
  }

  return (
    <Card className="p-5">
      <h3 className="text-sm font-semibold mb-3">Add a coin to your target mix</h3>
      <div className="grid gap-3 sm:grid-cols-[1fr_9rem] items-start">
        <CoinPicker chosen={coin} onChoose={setCoin} />
        <Field label="Target share (%)" htmlFor="target-pct">
          <TextInput id="target-pct" inputMode="decimal" value={pct} onChange={(e) => setPct(e.target.value)} placeholder="e.g. 25" />
        </Field>
      </div>
      {error && <p className="text-sm text-rose-600 dark:text-rose-400 mt-3">{error}</p>}
      <div className="mt-4">
        <Button type="button" disabled={pending} onClick={submit}>
          {pending ? "Saving…" : "Set target"}
        </Button>
      </div>
    </Card>
  );
}

export type PlanData = {
  assetId: string;
  symbol: string;
  name: string;
  horizon: string;
  thesis: string;
  exitIf: string;
  reviewOn: string | null;
};

/** The note form: a coin (fixed when editing, searched when new), a horizon, two notes and a review date. */
function PlanEditor({
  fixed,
  initial,
  initialCoin,
  onDone,
}: {
  fixed?: CoinRef;
  initial?: PlanData;
  initialCoin?: CoinHit | null;
  onDone?: () => void;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  const [picked, setPicked] = useState<CoinHit | null>(initialCoin ?? null);
  const [horizon, setHorizon] = useState(initial?.horizon ?? "mid");
  const [thesis, setThesis] = useState(initial?.thesis ?? "");
  const [exitIf, setExitIf] = useState(initial?.exitIf ?? "");
  const [reviewOn, setReviewOn] = useState(initial?.reviewOn ?? "");
  const [error, setError] = useState<string | null>(null);
  const coin: CoinRef | null = fixed ?? (picked ? { id: picked.id, symbol: picked.symbol, name: picked.name } : null);

  function submit() {
    setError(null);
    if (!coin) return setError("Search for a coin and pick it first.");
    start(async () => {
      const res = await saveCryptoPlan({ coinId: coin.id, symbol: coin.symbol, name: coin.name, horizon, thesis, exitIf, reviewOn });
      if (!res.ok) return setError(res.error);
      toast.show({ kind: "success", message: `Saved your note on ${coin.symbol}` });
      if (!fixed) {
        setPicked(null);
        setThesis("");
        setExitIf("");
        setReviewOn("");
      }
      onDone?.();
      router.refresh();
    });
  }

  const id = coin?.id ?? "new";
  return (
    <div className="flex flex-col gap-3">
      {!fixed && <CoinPicker chosen={picked} onChoose={setPicked} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Time horizon" htmlFor={`h-${id}`}>
          <Select id={`h-${id}`} value={horizon} onChange={(e) => setHorizon(e.target.value)}>
            {HORIZONS.map((h) => (
              <option key={h.id} value={h.id}>
                {h.label} ({h.hint})
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Review on" htmlFor={`r-${id}`} hint="Optional. The page flags the note when this day comes.">
          <TextInput id={`r-${id}`} type="date" value={reviewOn} onChange={(e) => setReviewOn(e.target.value)} />
        </Field>
      </div>
      <Field label="Why you hold or watch it" htmlFor={`t-${id}`}>
        <Textarea id={`t-${id}`} rows={3} maxLength={NOTE_MAX} value={thesis} onChange={(e) => setThesis(e.target.value)} />
      </Field>
      <Field label="What would change your mind" htmlFor={`e-${id}`} hint="Conditions you decide on now, while you are calm.">
        <Textarea id={`e-${id}`} rows={3} maxLength={NOTE_MAX} value={exitIf} onChange={(e) => setExitIf(e.target.value)} />
      </Field>
      {error && <p className="text-sm text-rose-600 dark:text-rose-400">{error}</p>}
      <div className="flex gap-2">
        <Button type="button" disabled={pending} onClick={submit}>
          {pending ? "Saving…" : "Save note"}
        </Button>
        {onDone && (
          <Button type="button" variant="ghost" onClick={onDone}>
            Cancel
          </Button>
        )}
      </div>
    </div>
  );
}

export function AddPlanForm({ initialCoin }: { initialCoin: CoinHit | null }) {
  return (
    <Card className="p-5" id="new-note">
      <h3 className="text-sm font-semibold mb-3">Write a note on a coin</h3>
      <PlanEditor key={initialCoin?.id ?? "none"} initialCoin={initialCoin} />
    </Card>
  );
}

const REVIEW_TONE = {
  overdue: "text-rose-600 dark:text-rose-400",
  soon: "text-amber-600 dark:text-amber-400",
  later: "text-zinc-500",
  none: "text-zinc-400",
} as const;

export function PlanCard({
  plan,
  reviewKind,
  reviewLabel,
  held,
  startEditing = false,
}: {
  plan: PlanData;
  reviewKind: keyof typeof REVIEW_TONE;
  reviewLabel: string;
  held: boolean;
  startEditing?: boolean;
}) {
  const router = useRouter();
  const toast = useToast();
  const [editing, setEditing] = useState(startEditing);
  const [pending, start] = useTransition();
  const fixed = { id: plan.assetId, symbol: plan.symbol, name: plan.name };

  return (
    <Card className="p-5">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="font-medium">{plan.name}</span>
          <span className="text-zinc-500 text-sm">{plan.symbol}</span>
          <span className="text-xs rounded-md bg-zinc-100 dark:bg-zinc-800 px-2 py-0.5">{horizonLabel(plan.horizon)}</span>
          {held && <span className="text-xs text-emerald-600 dark:text-emerald-400">you hold it</span>}
        </div>
        <span className={`text-xs ${REVIEW_TONE[reviewKind]}`}>
          {reviewLabel}
          {plan.reviewOn && ` (${plan.reviewOn})`}
        </span>
      </div>

      {editing ? (
        <div className="mt-4">
          <PlanEditor fixed={fixed} initial={plan} onDone={() => setEditing(false)} />
        </div>
      ) : (
        <>
          {plan.thesis && (
            <div className="mt-3">
              <div className="text-xs text-zinc-500">Why</div>
              <p className="text-sm whitespace-pre-wrap mt-0.5">{plan.thesis}</p>
            </div>
          )}
          {plan.exitIf && (
            <div className="mt-3">
              <div className="text-xs text-zinc-500">What would change my mind</div>
              <p className="text-sm whitespace-pre-wrap mt-0.5">{plan.exitIf}</p>
            </div>
          )}
          <div className="mt-4 flex gap-3 text-xs">
            <button type="button" className="underline underline-offset-2 text-zinc-600 dark:text-zinc-300" onClick={() => setEditing(true)}>
              Edit
            </button>
            <button
              type="button"
              disabled={pending}
              className="text-zinc-400 hover:text-rose-600 disabled:opacity-50"
              onClick={() => {
                if (!window.confirm(`Delete your note on ${plan.symbol}?`)) return;
                start(async () => {
                  const res = await deleteCryptoPlan(plan.assetId);
                  if (!res.ok) toast.show({ kind: "error", message: res.error });
                  else router.refresh();
                });
              }}
            >
              Delete
            </button>
          </div>
        </>
      )}
    </Card>
  );
}
