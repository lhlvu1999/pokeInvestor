"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { populationText, type Population } from "@/lib/calc/psa_pop";
import { refreshSlabPopulation } from "@/lib/server/psa_check_actions";

/**
 * PSA's population for this slab (how many copies PSA has graded at its grade and above
 * it), with the time it was read, and a button to read it again. Reading is one PSA
 * lookup and happens only when the button is pressed.
 */
export function PsaPopulation({
  itemId,
  population,
  age,
  canRead,
}: {
  itemId: string;
  population: Population | null;
  /** When it was read, in words ("read 12d ago"); empty when it never was. */
  age: string;
  /** Whether a PSA token is set, so a read can be made. */
  canRead: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [pop, setPop] = useState(population);
  const [ageText, setAgeText] = useState(age);
  const [change, setChange] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  function read() {
    setError(null);
    start(async () => {
      const res = await refreshSlabPopulation(itemId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setPop({
        total: res.data.population.total,
        higher: res.data.population.higher,
      });
      setAgeText("read just now");
      setChange(res.data.change);
      router.refresh();
    });
  }

  return (
    <div className="text-sm text-zinc-500">
      <span>PSA population </span>
      {pop ? (
        <span className="text-zinc-700 dark:text-zinc-300">
          {populationText(pop)}
        </span>
      ) : (
        <span>not read yet</span>
      )}
      {pop && (ageText || change) && (
        <span className="text-xs">
          {" "}
          ({[ageText, change].filter(Boolean).join(", ")})
        </span>
      )}
      {canRead && (
        <>
          {" "}
          <button
            type="button"
            onClick={read}
            disabled={pending}
            className="text-xs text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-50"
          >
            {pending ? "Reading…" : pop ? "Read again" : "Read it"}
          </button>
        </>
      )}
      {error && (
        <div className="text-xs text-rose-600 dark:text-rose-400">{error}</div>
      )}
    </div>
  );
}
