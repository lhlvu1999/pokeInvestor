"use client";

/** Type your own assumptions and see what they do to an amount. Nothing here is a forecast. */

import { useState } from "react";
import { Card, Field, TextInput } from "@/components/ui";
import { applyChange, recoveryNeeded } from "@/lib/calc/crypto_sim";
import { signed, tone, usd } from "./format";

const toNumber = (s: string) => {
  const n = Number(s.replace(/,/g, "").replace(/%$/, "").trim());
  return s.trim() !== "" && Number.isFinite(n) ? n : null;
};

export function ScenarioSandbox({ defaultAmount, portfolioUsd }: { defaultAmount: number; portfolioUsd: number | null }) {
  const [amount, setAmount] = useState(String(Math.round(defaultAmount)));
  const [cases, setCases] = useState(["-60", "0", "100"]);
  const base = toNumber(amount);

  return (
    <Card className="p-5">
      <div className="grid gap-4 sm:grid-cols-[12rem_1fr] items-start">
        <div className="flex flex-col gap-2">
          <Field label="Starting amount (USD)" htmlFor="sb-amount">
            <TextInput id="sb-amount" inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          {portfolioUsd != null && (
            <button type="button" className="text-xs underline underline-offset-2 text-left text-zinc-600 dark:text-zinc-300" onClick={() => setAmount(String(Math.round(portfolioUsd)))}>
              Use my crypto value ({usd(Math.round(portfolioUsd * 100))})
            </button>
          )}
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs text-zinc-500 text-right">
                <th className="px-3 py-2 text-left font-medium">If the price changes by</th>
                <th className="px-3 py-2 font-medium">It becomes</th>
                <th className="px-3 py-2 font-medium">Difference</th>
                <th className="px-3 py-2 font-medium">To get back to even</th>
              </tr>
            </thead>
            <tbody>
              {cases.map((c, n) => {
                const pct = toNumber(c);
                const after = base != null && pct != null ? applyChange(base, pct) : null;
                const rec = pct != null && pct < 0 ? recoveryNeeded(-pct) : null;
                return (
                  <tr key={n} className="border-t border-zinc-100 dark:border-zinc-800">
                    <td className="px-3 py-2">
                      <div className="flex items-center gap-1.5">
                        <TextInput
                          aria-label={`Scenario ${n + 1} change in percent`}
                          inputMode="decimal"
                          value={c}
                          onChange={(e) => setCases((all) => all.map((x, k) => (k === n ? e.target.value : x)))}
                          className="w-24 h-8 text-right tabular-nums"
                        />
                        <span className="text-zinc-500">%</span>
                      </div>
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums">{after == null ? "—" : usd(Math.round(after * 100))}</td>
                    <td className={`px-3 py-2 text-right tabular-nums ${after == null || base == null ? "" : tone(after - base)}`}>
                      {after == null || base == null ? "—" : signed(Math.round((after - base) * 100))}
                    </td>
                    <td className="px-3 py-2 text-right tabular-nums text-zinc-500">
                      {pct == null || pct >= 0 ? "—" : pct <= -100 ? "cannot" : `+${rec == null ? "—" : rec.toFixed(rec >= 100 ? 0 : 1)}%`}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <p className="mt-3 text-xs text-zinc-500">These are numbers you chose, not predictions. A loss needs a bigger gain to undo: after losing half, the rest has to double.</p>
    </Card>
  );
}
