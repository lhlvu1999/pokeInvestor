"use client";

import { useMemo, useState, useTransition } from "react";
import Link from "next/link";
import { Card, Checkbox, TextInput } from "@/components/ui";
import { gradeLabel } from "@/lib/calc/snkrdunk";
import { parseCertNumber, psaCertUrl } from "@/lib/calc/psa";
import { populationAge, populationOf, populationText } from "@/lib/calc/psa_pop";
import type { Finding, Verdict } from "@/lib/calc/psa_check";
import {
  checkSlabCert,
  clearSlabCert,
  saveSlabCert,
  type SlabCheck,
} from "@/lib/server/psa_check_actions";
import type { CertRow } from "@/lib/server/psa_certs";

const smallButton =
  "inline-flex items-center justify-center rounded-md px-3 h-9 text-sm font-medium border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50";

const VERDICT: Record<Verdict, { label: string; style: string }> = {
  match: {
    label: "Matches PSA's record",
    style:
      "border-emerald-300 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/20 text-emerald-800 dark:text-emerald-300",
  },
  check: {
    label: "Worth a look",
    style:
      "border-amber-300 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/20 text-amber-900 dark:text-amber-300",
  },
  mismatch: {
    label: "Does not match PSA's record",
    style:
      "border-rose-300 dark:border-rose-800 bg-rose-50/60 dark:bg-rose-950/20 text-rose-800 dark:text-rose-300",
  },
};

function FindingLine({ f }: { f: Finding }) {
  return (
    <li className="flex gap-1.5">
      <span
        className={
          f.level === "mismatch"
            ? "text-rose-600 dark:text-rose-400"
            : "text-amber-700 dark:text-amber-400"
        }
        aria-label={f.level === "mismatch" ? "mismatch" : "worth a look"}
      >
        {f.level === "mismatch" ? "✕" : "!"}
      </span>
      <span>{f.message}</span>
    </li>
  );
}

function Row({ row, psaEnabled }: { row: CertRow; psaEnabled: boolean }) {
  const [pending, startTransition] = useTransition();
  const [saved, setSaved] = useState<string | null>(row.psaCert);
  const [text, setText] = useState(row.psaCert ?? "");
  const [grade, setGrade] = useState<string | null>(row.snkrdunkGrade);
  const [checked, setChecked] = useState<SlabCheck | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<string[]>([]);
  const [renameTo, setRenameTo] = useState(false);
  const [regrade, setRegrade] = useState(false);
  const [name, setName] = useState(row.name);
  const [population, setPopulation] = useState(row.population);

  const certNumber = parseCertNumber(text);
  const badText = text.trim() !== "" && certNumber == null;

  function check() {
    setError(null);
    setNotes([]);
    setChecked(null);
    startTransition(async () => {
      const res = await checkSlabCert(row.itemId, text);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setChecked(res.data);
      setRenameTo(false);
      setRegrade(false);
    });
  }

  function save(withOptions: boolean) {
    setError(null);
    setNotes([]);
    startTransition(async () => {
      const res = await saveSlabCert({
        itemId: row.itemId,
        certNumber: text,
        newName:
          withOptions && renameTo && checked
            ? checked.check.suggestedName
            : null,
        snkrdunkGrade:
          withOptions && regrade && checked
            ? checked.check.suggestedSnkrdunkGrade
            : null,
        population: checked ? populationOf(checked.details.cert) : undefined,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSaved(res.data.certNumber);
      setText(res.data.certNumber);
      setNotes(res.data.notes);
      setPopulation(
        res.data.population
          ? {
              total: res.data.population.total,
              higher: res.data.population.higher,
              age: populationAge(new Date(res.data.population.readAt), new Date()),
            }
          : null,
      );
      if (res.data.renamed && checked) setName(checked.check.suggestedName);
      if (res.data.regraded && checked?.check.suggestedSnkrdunkGrade) {
        setGrade(checked.check.suggestedSnkrdunkGrade);
      }
      setChecked(null);
    });
  }

  function remove() {
    startTransition(async () => {
      const res = await clearSlabCert(row.itemId);
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setSaved(null);
      setText("");
      setChecked(null);
      setNotes([]);
      setPopulation(null);
    });
  }

  const c = checked?.check;
  const canRename =
    c != null &&
    c.suggestedName !== name &&
    c.findings.some((f) => f.kind !== "snkrdunk_grade");
  const canRegrade =
    c != null &&
    c.suggestedSnkrdunkGrade != null &&
    c.findings.some((f) => f.kind === "snkrdunk_grade");

  return (
    <div className="px-3 py-2.5 flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <Link
          href={`/items/${row.itemId}`}
          className="text-sm font-medium hover:underline"
        >
          {name}
        </Link>
        <span className="text-[11px] text-zinc-500">
          {row.held > 0 ? `${row.held} held` : "not held"}
          {grade ? ` · SNKRDUNK ${gradeLabel(grade) ?? grade}` : ""}
        </span>
      </div>

      <div className="flex gap-2 flex-wrap items-center">
        <TextInput
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setChecked(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter" && psaEnabled && certNumber && !pending)
              check();
          }}
          inputMode="numeric"
          placeholder="PSA certificate number"
          aria-label={`PSA certificate number for ${name}`}
          className="w-56"
        />
        {psaEnabled && (
          <button
            type="button"
            onClick={check}
            disabled={pending || !certNumber}
            className={smallButton}
          >
            {pending && !checked
              ? "Checking…"
              : saved
                ? "Check again"
                : "Check with PSA"}
          </button>
        )}
        {!checked && certNumber && certNumber !== saved && (
          <button
            type="button"
            onClick={() => save(false)}
            disabled={pending}
            className={smallButton}
          >
            {psaEnabled ? "Save without checking" : "Save certificate"}
          </button>
        )}
        {saved && (
          <>
            <a
              href={psaCertUrl(saved)}
              target="_blank"
              rel="noreferrer"
              className="text-xs text-zinc-500 hover:underline"
            >
              PSA page ↗
            </a>
            <button
              type="button"
              onClick={remove}
              disabled={pending}
              className="text-xs text-zinc-500 hover:underline disabled:opacity-50"
            >
              Remove
            </button>
          </>
        )}
      </div>

      {saved && population && (
        <div className="text-[11px] text-zinc-500">
          PSA population: {populationText(population)}
          {population.age ? ` (${population.age})` : ""}
        </div>
      )}

      {badText && (
        <div className="text-[11px] text-rose-600 dark:text-rose-400">
          That is not a certificate number (7 to 9 digits, or PSA&apos;s
          certificate page address).
        </div>
      )}
      {error && (
        <div className="text-[11px] text-rose-600 dark:text-rose-400">
          {error}
        </div>
      )}

      {checked && c && (
        <div
          className={`rounded-md border px-3 py-2 text-xs flex flex-col gap-1.5 ${VERDICT[c.verdict].style}`}
        >
          <div className="font-medium">{VERDICT[c.verdict].label}</div>
          <div className="text-zinc-700 dark:text-zinc-300">
            PSA:{" "}
            {checked.details.cert.cardGrade ??
              checked.details.cert.gradeDescription ??
              "graded"}
            {checked.details.cert.year ? ` · ${checked.details.cert.year}` : ""}
            {" · "}
            {checked.details.cert.subject ?? "(no subject)"}
            {checked.details.cert.cardNumber
              ? ` #${checked.details.cert.cardNumber}`
              : ""}
            {checked.details.cert.brand
              ? ` · ${checked.details.cert.brand}`
              : ""}
            {populationOf(checked.details.cert)
              ? ` · ${populationText(populationOf(checked.details.cert)!)}`
              : ""}
          </div>
          {c.findings.length > 0 && (
            <ul className="flex flex-col gap-1 text-zinc-800 dark:text-zinc-200">
              {c.findings.map((f, i) => (
                <FindingLine key={i} f={f} />
              ))}
            </ul>
          )}
          {checked.clash && (
            <div className="text-rose-700 dark:text-rose-400">
              This certificate is already on{" "}
              <Link
                href={`/items/${checked.clash.id}`}
                className="underline hover:no-underline"
              >
                {checked.clash.name}
              </Link>
              , so it cannot be saved here. One slab should be one item.
            </div>
          )}
          {(canRename || canRegrade) && (
            <div className="flex flex-col gap-1 text-zinc-800 dark:text-zinc-200">
              {canRename && (
                <label className="inline-flex items-start gap-2 cursor-pointer">
                  <Checkbox
                    checked={renameTo}
                    onChange={(e) => setRenameTo(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Rename to <strong>{c.suggestedName}</strong>
                  </span>
                </label>
              )}
              {canRegrade && c.suggestedSnkrdunkGrade && (
                <label className="inline-flex items-start gap-2 cursor-pointer">
                  <Checkbox
                    checked={regrade}
                    onChange={(e) => setRegrade(e.target.checked)}
                    className="mt-0.5"
                  />
                  <span>
                    Link it to SNKRDUNK at{" "}
                    <strong>
                      {gradeLabel(c.suggestedSnkrdunkGrade) ??
                        c.suggestedSnkrdunkGrade}
                    </strong>{" "}
                    and read that price now (a big change from the old price is
                    held for you to approve)
                  </span>
                </label>
              )}
            </div>
          )}
          <div>
            <button
              type="button"
              onClick={() => save(true)}
              disabled={pending || !!checked.clash}
              className={smallButton}
            >
              {pending ? "Saving…" : "Save certificate"}
            </button>
          </div>
        </div>
      )}

      {notes.length > 0 && (
        <ul className="text-[11px] text-emerald-700 dark:text-emerald-400 flex flex-col gap-0.5">
          <li>Certificate saved.</li>
          {notes.map((n, i) => (
            <li key={i} className="text-zinc-600 dark:text-zinc-400">
              {n}{" "}
              {n.includes("Held prices") && (
                <Link
                  href="/items/held-prices"
                  className="underline hover:no-underline"
                >
                  Review
                </Link>
              )}
            </li>
          ))}
        </ul>
      )}
      {notes.length === 0 &&
        saved &&
        !checked &&
        !pending &&
        saved === text &&
        row.psaCert !== saved && (
          <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
            Certificate saved.
          </div>
        )}
    </div>
  );
}

export function PsaCertList({
  rows,
  psaEnabled,
}: {
  rows: CertRow[];
  psaEnabled: boolean;
}) {
  // Rows are kept as first loaded: saving one revalidates the page, and a row that
  // just got its certificate should stay put (with its result) instead of moving.
  const [initial] = useState(rows);
  const [heldOnly, setHeldOnly] = useState(true);

  const { todo, done } = useMemo(() => {
    const visible = initial.filter((r) => !heldOnly || r.held > 0);
    return {
      todo: visible.filter((r) => !r.psaCert),
      done: visible.filter((r) => r.psaCert),
    };
  }, [initial, heldOnly]);

  if (initial.length === 0) {
    return (
      <Card className="p-6 text-sm">
        <div className="font-medium">No slabs found</div>
        <p className="mt-1 text-zinc-600 dark:text-zinc-300 max-w-prose">
          Items are treated as slabs when their name or tags mention slab,
          graded, PSA, BGS, CGC or SGC.
        </p>
      </Card>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <label className="inline-flex items-center gap-2 text-sm cursor-pointer select-none w-fit">
        <Checkbox
          checked={heldOnly}
          onChange={(e) => setHeldOnly(e.target.checked)}
        />
        Only slabs I hold
      </label>
      {psaEnabled && (
        <p className="text-[11px] text-zinc-500 max-w-prose leading-relaxed">
          Each check is one request to PSA, and the free plan allows 100 a day.
          A certificate looked up in the last ten minutes is not asked for
          again.
        </p>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">
          No certificate yet{" "}
          <span className="text-zinc-500 font-normal">({todo.length})</span>
        </h2>
        {todo.length === 0 ? (
          <div className="text-sm text-zinc-500">
            Every slab here has a certificate number.
          </div>
        ) : (
          <Card className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {todo.map((r) => (
              <Row key={r.itemId} row={r} psaEnabled={psaEnabled} />
            ))}
          </Card>
        )}
      </section>

      {done.length > 0 && (
        <details open>
          <summary className="text-sm font-medium cursor-pointer">
            Has a certificate{" "}
            <span className="text-zinc-500 font-normal">({done.length})</span>
          </summary>
          <Card className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800">
            {done.map((r) => (
              <Row key={r.itemId} row={r} psaEnabled={psaEnabled} />
            ))}
          </Card>
        </details>
      )}
    </div>
  );
}
