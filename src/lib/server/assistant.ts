/**
 * Starts the assistant program on this computer and hands back what it writes. A plain module (not "use server"): only
 * the /api/assistant routes and the pages use it. What it may do and what it is told is in `lib/calc/assistant.ts`.
 *
 * The question goes in through standard input, not the command line, because other programs can read command lines and
 * the text can hold your holdings.
 */

import { spawn, type ChildProcess } from "node:child_process";
import { accessSync, constants, mkdirSync } from "node:fs";
import { homedir } from "node:os";
import path from "node:path";
import { assistantOff, childEnv, commandCandidates, PROVIDERS, type Problem, type Provider, type Reading } from "@/lib/calc/assistant";

export type AssistantId = keyof typeof PROVIDERS;

const TIMEOUT_MS = 120_000;
/** Answers being written at once, so a stuck page or an impatient finger cannot start a crowd of them. */
const MAX_RUNNING = 2;
const MAX_ERRORS_KEPT = 4_000;

const provider = (id: AssistantId): Provider => PROVIDERS[id];

/** The app's own folder for the assistant's sign-in and for it to run in (empty, so there is nothing to look at). */
export function assistantFolders(id: AssistantId): { signIn: string; run: string } {
  const base = path.join(process.env.HOME || homedir(), ".poke-investor");
  const out = { signIn: path.join(base, provider(id).folder), run: path.join(base, "run") };
  for (const dir of Object.values(out)) mkdirSync(dir, { recursive: true, mode: 0o700 });
  return out;
}

export function assistantCommand(id: AssistantId): string | null {
  for (const file of commandCandidates(provider(id), process.env)) {
    try {
      accessSync(file, constants.X_OK);
      return file;
    } catch {
      // Not there: try the next place.
    }
  }
  return null;
}

/** Whether to show the assistant at all: this is your own computer, the program is installed and it is not switched off. */
export const assistantAvailable = (id: AssistantId = "claude"): boolean => !assistantOff(provider(id), process.env) && assistantCommand(id) != null;

let running = 0;

export type AskInput = { system: string; text: string; schema?: object };

const failed = (problem: Problem, message: string): Reading => ({ kind: "error", problem, message });

/**
 * Ask once and yield what comes back: pieces of text, then `done` or `error` (always exactly one, last). Leaving the
 * loop early or aborting `signal` stops the program.
 */
export async function* ask(id: AssistantId, input: AskInput, signal?: AbortSignal): AsyncGenerator<Reading> {
  const p = provider(id);
  const command = assistantOff(p, process.env) ? null : assistantCommand(id);
  if (!command) return yield failed("missing", `${p.label} is not installed on the computer that runs this app.`);
  if (running >= MAX_RUNNING) return yield failed("busy", `${p.label} is already answering. Wait for that to finish, or stop it.`);
  if (signal?.aborted) return;

  const folders = assistantFolders(id);
  const model = process.env.ASSISTANT_MODEL?.trim() || p.defaultModel;
  running++;
  let child: ChildProcess | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let onAbort: (() => void) | undefined;
  try {
    const queue: Reading[] = [];
    let ended = false;
    let wake: (() => void) | null = null;
    const push = (r: Reading | null) => {
      if (r) queue.push(r);
      wake?.();
    };
    const end = () => {
      ended = true;
      wake?.();
    };

    child = spawn(command, p.args({ system: input.system, model, schema: input.schema }), {
      cwd: folders.run,
      env: childEnv(p, process.env, folders.signIn) as NodeJS.ProcessEnv,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let line = "";
    let errors = "";
    child.stdout!.setEncoding("utf8").on("data", (chunk: string) => {
      const lines = (line + chunk).split("\n");
      line = lines.pop() ?? "";
      for (const l of lines) push(p.read(l));
    });
    child.stderr!.setEncoding("utf8").on("data", (chunk: string) => {
      errors = (errors + chunk).slice(-MAX_ERRORS_KEPT);
    });
    child.on("error", (err) => {
      errors = err.message;
      end();
    });
    child.on("close", () => {
      if (line.trim()) push(p.read(line));
      end();
    });
    // The program can stop before reading it all (when signed out, say); its own message explains why.
    child.stdin!.on("error", () => {});
    child.stdin!.end(input.text);

    let timedOut = false;
    timer = setTimeout(() => {
      timedOut = true;
      child?.kill("SIGTERM");
      end();
    }, TIMEOUT_MS);
    onAbort = end;
    signal?.addEventListener("abort", onAbort, { once: true });

    for (;;) {
      const next = queue.shift();
      if (next) {
        yield next;
        if (next.kind !== "text") return;
        continue;
      }
      if (signal?.aborted) return;
      if (timedOut) return yield failed("timeout", `${p.label} took longer than ${TIMEOUT_MS / 60_000} minutes, so it was stopped. Try a shorter question.`);
      if (ended) {
        if (errors) console.error(`[assistant] ${p.label} stopped without an answer:`, errors.trim().slice(0, 500));
        return yield failed("other", `${p.label} stopped without an answer. The app's log says more.`);
      }
      await new Promise<void>((resolve) => {
        wake = resolve;
      });
      wake = null;
    }
  } finally {
    running--;
    clearTimeout(timer);
    if (onAbort) signal?.removeEventListener("abort", onAbort);
    if (child && child.exitCode == null && child.signalCode == null) {
      const c = child;
      c.kill("SIGTERM");
      setTimeout(() => c.exitCode == null && c.signalCode == null && c.kill("SIGKILL"), 3_000).unref();
    }
  }
}

/** Ask for JSON of a given shape. The caller still has to check what comes back. */
export async function askForData(id: AssistantId, input: Required<AskInput>, signal?: AbortSignal): Promise<{ ok: true; data: unknown } | { ok: false; problem: Problem; message: string }> {
  for await (const r of ask(id, input, signal)) {
    if (r.kind === "error") return { ok: false, problem: r.problem, message: r.message };
    if (r.kind === "done") return { ok: true, data: r.data };
  }
  return { ok: false, problem: "other", message: "Stopped." };
}
