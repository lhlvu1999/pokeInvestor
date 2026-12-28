"use client";

import { useState, useTransition } from "react";
import { Button } from "@/components/ui";
import type { PipelinePhase } from "@/lib/calc/pipeline_run";
import { runPipelinePhase } from "@/lib/server/pipeline_actions";

type Done = { ok: boolean; text: string; output?: string };

export function PipelineSection({
  phases,
  where,
  state,
}: {
  phases: ReadonlyArray<PipelinePhase>;
  /** Where a job runs: on the pipeline's web address, or as a command on this computer. */
  where: "remote" | "local";
  /** null when connected; otherwise why not. */
  state: { kind: "off" } | { kind: "broken"; reason: string } | null;
}) {
  const [running, setRunning] = useState<string | null>(null);
  const [done, setDone] = useState<Record<string, Done>>({});
  const [, startTransition] = useTransition();

  function run(key: string) {
    setRunning(key);
    setDone((d) => {
      const next = { ...d };
      delete next[key];
      return next;
    });
    startTransition(async () => {
      const res = await runPipelinePhase(key);
      setDone((d) => ({
        ...d,
        [key]: res.ok
          ? {
              ok: true,
              text:
                res.data.seconds != null
                  ? `Done in ${res.data.seconds}s.`
                  : "Done.",
              output: res.data.output,
            }
          : { ok: false, text: res.error, output: res.output },
      }));
      setRunning(null);
    });
  }

  if (state) {
    return (
      <div className="text-sm text-zinc-600 dark:text-zinc-300">
        {state.kind === "broken" ? (
          <p className="text-amber-700 dark:text-amber-300">{state.reason}</p>
        ) : (
          <p>
            The pipeline is a separate service, so the app needs to know where
            it is before it can start its jobs. Set these where the app runs,
            then restart it:
          </p>
        )}
        <pre className="mt-2 rounded-lg bg-zinc-100 dark:bg-zinc-800 p-3 text-xs overflow-x-auto">
          {`PIPELINE_URL=https://your-pipeline.vercel.app
PIPELINE_CRON_SECRET=   # the pipeline's own CRON_SECRET`}
        </pre>
        <p className="mt-2 text-xs text-zinc-500">
          On your own computer, run a job from a terminal instead:{" "}
          <code>cd pipeline &amp;&amp; uv run poke-pipeline catalog-sync</code>
        </p>
      </div>
    );
  }

  return (
    <>
      {where === "local" && (
        <p className="mb-2 text-xs text-zinc-500">
          Runs on this computer, as{" "}
          <code>uv run poke-pipeline &lt;job&gt;</code> from the pipeline
          folder. Set PIPELINE_URL to use a deployed pipeline instead.
        </p>
      )}
      <ul className="divide-y divide-zinc-200 dark:divide-zinc-800">
        {phases.map((p) => {
          const result = done[p.key];
          const busy = running === p.key;
          return (
            <li
              key={p.key}
              className="py-3 flex flex-wrap items-center gap-x-4 gap-y-1"
            >
              <div className="min-w-0 flex-1 basis-60">
                <div className="text-sm font-medium">{p.label}</div>
                <div className="text-xs text-zinc-500">{p.detail}</div>
                {result && (
                  <div
                    className={`mt-1 text-xs ${
                      result.ok
                        ? "text-emerald-700 dark:text-emerald-400"
                        : "text-rose-700 dark:text-rose-400"
                    }`}
                  >
                    {result.text}
                  </div>
                )}
                {result?.output && (
                  <pre className="mt-1 max-h-48 overflow-auto rounded bg-zinc-100 dark:bg-zinc-800 p-2 text-[11px] whitespace-pre-wrap break-all">
                    {result.output}
                  </pre>
                )}
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => run(p.key)}
                disabled={running !== null}
              >
                {busy ? "Running…" : "Run now"}
              </Button>
            </li>
          );
        })}
      </ul>
    </>
  );
}
