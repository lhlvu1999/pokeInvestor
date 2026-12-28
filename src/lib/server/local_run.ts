/**
 * Run one command on this machine and wait for it: the plain helper behind the local mode of
 * "Run now". Not an action (the browser cannot call it); `pipeline_actions.ts` decides what may be
 * run. No shell is used, so nothing in the arguments is interpreted.
 */

import { spawn } from "node:child_process";

export type LocalRun =
  | { kind: "exited"; code: number; output: string; seconds: number }
  | { kind: "timeout"; output: string }
  | { kind: "missing" };

export function runLocal(
  cmd: string,
  args: string[],
  cwd: string,
  timeoutMs: number,
): Promise<LocalRun> {
  return new Promise((resolve) => {
    const started = Date.now();
    let output = "";
    let settled = false;
    const done = (r: LocalRun) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(r);
    };
    const child = spawn(cmd, args, {
      cwd,
      env: process.env,
      stdio: ["ignore", "pipe", "pipe"],
    });
    const keep = (b: Buffer) => {
      output = (output + b.toString()).slice(-20_000);
    };
    child.stdout.on("data", keep);
    child.stderr.on("data", keep);
    const timer = setTimeout(() => {
      child.kill("SIGTERM");
      done({ kind: "timeout", output });
    }, timeoutMs);
    child.on("error", (err: NodeJS.ErrnoException) => {
      done(
        err.code === "ENOENT"
          ? { kind: "missing" }
          : {
              kind: "exited",
              code: 1,
              output: String(err.message),
              seconds: 0,
            },
      );
    });
    child.on("close", (code) =>
      done({
        kind: "exited",
        code: code ?? 1,
        output,
        seconds: Math.round((Date.now() - started) / 100) / 10,
      }),
    );
  });
}
