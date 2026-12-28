"use server";

import { existsSync } from "node:fs";
import path from "node:path";
import {
  isPipelinePhase,
  localCommand,
  outcomeOf,
  outputTail,
  phaseUrl,
  readPipelineConfig,
} from "@/lib/calc/pipeline_run";
import { runLocal } from "./local_run";

/** The longest a job may run before the app stops waiting (the pipeline's own limit is 300s). */
const WAIT_MS = 295_000;

export type PipelineRunResult =
  | {
      ok: true;
      data: { phase: string; seconds: number | null; output?: string };
    }
  | { ok: false; error: string; output?: string };

/** Run the job as a command from the pipeline folder (a computer of your own). */
async function runHere(phase: string): Promise<PipelineRunResult> {
  const cmd = localCommand(phase);
  const dir = path.join(process.cwd(), "pipeline");
  if (!cmd || !existsSync(path.join(dir, "pyproject.toml")))
    return {
      ok: false,
      error:
        "There is no pipeline folder next to the app to run a job from. Set PIPELINE_URL and PIPELINE_CRON_SECRET, or run it from a terminal.",
    };
  const r = await runLocal(cmd.cmd, cmd.args, dir, WAIT_MS);
  if (r.kind === "missing")
    return {
      ok: false,
      error:
        "`uv` was not found on this computer. Install it (https://docs.astral.sh/uv/) or run the job from a terminal.",
    };
  if (r.kind === "timeout")
    return {
      ok: false,
      error: "Gave up waiting; the job was stopped.",
      output: outputTail(r.output),
    };
  return r.code === 0
    ? {
        ok: true,
        data: { phase, seconds: r.seconds, output: outputTail(r.output) },
      }
    : {
        ok: false,
        error: `The job failed (exit code ${r.code}). The end of its output is below.`,
        output: outputTail(r.output),
      };
}

/**
 * Start one pipeline job and wait for it to finish. The browser sends only the job's name; the
 * address and the secret come from the server's environment, and the name must be on the fixed
 * list, so this cannot be used to reach anywhere else or to run anything else.
 */
export async function runPipelinePhase(
  phase: string,
): Promise<PipelineRunResult> {
  if (!isPipelinePhase(phase)) return { ok: false, error: "Unknown job." };
  const cfg = readPipelineConfig(process.env);
  if (cfg.mode === "local") return runHere(phase);
  if (cfg.mode === "off")
    return {
      ok: false,
      error:
        "The pipeline is not connected (set PIPELINE_URL and PIPELINE_CRON_SECRET).",
    };
  if (cfg.mode === "broken") return { ok: false, error: cfg.reason };
  const url = phaseUrl(cfg.baseUrl, phase);
  if (!url) return { ok: false, error: "Unknown job." };

  try {
    const res = await fetch(url, {
      method: "POST",
      headers: { Authorization: `Bearer ${cfg.secret}` },
      cache: "no-store",
      redirect: "error",
      signal: AbortSignal.timeout(WAIT_MS),
    });
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      body = null;
    }
    const out = outcomeOf(res.status, body);
    return out.ok
      ? { ok: true, data: { phase, seconds: out.seconds } }
      : { ok: false, error: out.error };
  } catch (err) {
    const timedOut = err instanceof Error && err.name === "TimeoutError";
    return {
      ok: false,
      error: timedOut
        ? "Gave up waiting. The job may still be running: check the pipeline's logs."
        : "Could not reach the pipeline. Check PIPELINE_URL and that it is deployed.",
    };
  }
}
