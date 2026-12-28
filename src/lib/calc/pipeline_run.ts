/**
 * Starting a pipeline job from the app.
 *
 * The pipeline is a separate Python service. Where it runs as a web function (Vercel) each job is
 * one address, `/api/cron/<phase>`, guarded by a bearer secret. The app can call that address for
 * you when it knows where the pipeline lives (`PIPELINE_URL`) and holds the same secret
 * (`PIPELINE_CRON_SECRET`, the pipeline's own `CRON_SECRET`). Both stay on the server: the browser
 * only ever sends the name of a job from the fixed list below.
 *
 * Pure: no network, no database.
 */

export type PipelinePhase = {
  key: string;
  label: string;
  /** What it does, in a line. */
  detail: string;
};

/** The jobs that can be started: the same names the pipeline's web function accepts. */
export const PIPELINE_PHASES: ReadonlyArray<PipelinePhase> = [
  {
    key: "catalog-sync",
    label: "Sync the catalogue",
    detail:
      "Fetch today's TCGplayer sets, products and prices, and link your items to them.",
  },
  {
    key: "discover",
    label: "Find new videos",
    detail: "Look for new videos from the YouTube sources you follow.",
  },
  {
    key: "transcripts",
    label: "Fetch transcripts",
    detail: "Download the transcripts of videos found but not yet read.",
  },
  {
    key: "insights",
    label: "Extract insights",
    detail: "Run the prompt over new transcripts to pull out product mentions.",
  },
  {
    key: "backfill",
    label: "Back-fill older videos",
    detail: "Work back through older videos from your sources.",
  },
  {
    key: "watchlist-alerts",
    label: "Check watchlist alerts",
    detail:
      "Send a message for any watched product at or under your buy price.",
  },
  {
    key: "weekly-digest",
    label: "Send the weekly summary",
    detail: "Send the weekly summary to your alert webhook now.",
  },
];

export function isPipelinePhase(key: unknown): key is string {
  return typeof key === "string" && PIPELINE_PHASES.some((p) => p.key === key);
}

export const MIN_PIPELINE_SECRET_LENGTH = 16;

export type PipelineConfig =
  /** Not connected, and not somewhere the job can be run on this machine either. */
  | { mode: "off" }
  /**
   * No web address, but the app is running on a computer of your own: a job is run as the
   * `poke-pipeline` command from the pipeline folder instead.
   */
  | { mode: "local" }
  | { mode: "broken"; reason: string }
  | { mode: "on"; baseUrl: string; secret: string };

/** Read where the pipeline is and the secret to call it with. */
export function readPipelineConfig(
  env: Record<string, string | undefined>,
): PipelineConfig {
  const rawUrl = (env.PIPELINE_URL ?? "").trim();
  const secret = env.PIPELINE_CRON_SECRET ?? "";
  if (rawUrl === "" && secret.trim() === "") {
    // On Vercel there is no pipeline folder to run a command in. `PIPELINE_LOCAL=off` turns it off
    // anywhere else too.
    const onVercel = (env.VERCEL ?? "") !== "";
    return onVercel || (env.PIPELINE_LOCAL ?? "").toLowerCase() === "off"
      ? { mode: "off" }
      : { mode: "local" };
  }
  if (rawUrl === "")
    return { mode: "broken", reason: "PIPELINE_URL is not set." };
  if (secret.trim() === "")
    return { mode: "broken", reason: "PIPELINE_CRON_SECRET is not set." };
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    return {
      mode: "broken",
      reason:
        "PIPELINE_URL is not a web address (try https://your-pipeline.vercel.app).",
    };
  }
  if (url.protocol !== "https:" && url.protocol !== "http:")
    return {
      mode: "broken",
      reason: "PIPELINE_URL must start with https:// or http://.",
    };
  if (secret.length < MIN_PIPELINE_SECRET_LENGTH)
    return {
      mode: "broken",
      reason: `PIPELINE_CRON_SECRET must be at least ${MIN_PIPELINE_SECRET_LENGTH} characters.`,
    };
  return {
    mode: "on",
    baseUrl: url.origin + url.pathname.replace(/\/+$/, ""),
    secret,
  };
}

/** The command and arguments that run one job on this machine, or null for a name not on the list. */
export function localCommand(
  phase: string,
): { cmd: string; args: string[] } | null {
  return isPipelinePhase(phase)
    ? { cmd: "uv", args: ["run", "poke-pipeline", phase] }
    : null;
}

/** The last few lines of a command's output, never more than `max` characters. */
export function outputTail(text: string, lines = 12, max = 1500): string {
  const tail = text
    .replace(/\r/g, "")
    .trimEnd()
    .split("\n")
    .slice(-lines)
    .join("\n");
  return tail.length > max ? tail.slice(tail.length - max) : tail;
}

/** The address that runs one job, or null for a name not on the list. */
export function phaseUrl(baseUrl: string, phase: string): string | null {
  return isPipelinePhase(phase)
    ? `${baseUrl.replace(/\/+$/, "")}/api/cron/${phase}`
    : null;
}

export type PipelineOutcome =
  { ok: true; seconds: number | null } | { ok: false; error: string };

/** What a job's answer means, from its HTTP status and body (never echoing the body back). */
export function outcomeOf(status: number, body: unknown): PipelineOutcome {
  const obj =
    body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  const seconds = typeof obj.seconds === "number" ? obj.seconds : null;
  if (status >= 200 && status < 300 && obj.ok !== false)
    return { ok: true, seconds };
  if (status === 401)
    return {
      ok: false,
      error:
        "The pipeline refused the secret (401). Check PIPELINE_CRON_SECRET matches its CRON_SECRET.",
    };
  if (status === 404)
    return {
      ok: false,
      error:
        "The pipeline does not know that job (404). Is PIPELINE_URL the pipeline project?",
    };
  if (status === 503)
    return {
      ok: false,
      error: "The pipeline has no CRON_SECRET set, so it refuses to run (503).",
    };
  if (status === 504 || status === 408)
    return {
      ok: false,
      error:
        "The pipeline took too long and timed out. It may still have finished: check its logs.",
    };
  if (status >= 500)
    return {
      ok: false,
      error: `The job failed on the pipeline (${status}). Its logs say why.`,
    };
  return { ok: false, error: `The pipeline answered ${status}.` };
}
