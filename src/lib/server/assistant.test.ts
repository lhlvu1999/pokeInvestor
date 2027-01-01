import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import type { Reading } from "@/lib/calc/assistant";
import { ask, askForData, assistantAvailable } from "./assistant";

/**
 * A stand-in for the real program, so these tests need no sign-in and ask nobody anything. What it does is chosen by
 * the first word of the question, and it writes down how it was started.
 */
const FAKE = `#!${process.execPath}
const fs = require("node:fs");
let text = "";
process.stdin.on("data", (d) => (text += d)).on("end", () => {
  fs.writeFileSync(process.env.HOME + "/seen.json", JSON.stringify({ args: process.argv.slice(2), env: process.env, cwd: process.cwd(), text, pid: process.pid }));
  const line = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
  const piece = (t) => ({ type: "stream_event", event: { type: "content_block_delta", delta: { type: "text_delta", text: t } } });
  if (text.startsWith("signedout")) { line({ type: "result", subtype: "success", is_error: true, result: "Not logged in · Please run /login" }); process.exit(1); }
  if (text.startsWith("crash")) { console.error("boom"); process.exit(3); }
  if (text.startsWith("data")) { line({ type: "result", subtype: "success", is_error: false, result: "", structured_output: { coin: "bitcoin" } }); return; }
  if (text.startsWith("slow")) { line(piece("one ")); setInterval(() => {}, 1000); return; }
  // One line cut across two writes, with a character that takes several bytes.
  const s = JSON.stringify(piece("café ")) + "\\n";
  process.stdout.write(s.slice(0, 40));
  setTimeout(() => { process.stdout.write(s.slice(40)); line(piece("done")); line({ type: "result", subtype: "success", is_error: false, result: "café done" }); }, 30);
});
`;

let home: string;
const saved = { ...process.env };
const all = async (g: AsyncGenerator<Reading>) => {
  const out: Reading[] = [];
  for await (const r of g) out.push(r);
  return out;
};
const seen = () => JSON.parse(readFileSync(path.join(home, "seen.json"), "utf8"));
const gone = async (pid: number) => {
  for (let i = 0; i < 100; i++) {
    try {
      process.kill(pid, 0);
    } catch {
      return true;
    }
    await new Promise((r) => setTimeout(r, 20));
  }
  return false;
};

beforeAll(() => {
  home = mkdtempSync(path.join(tmpdir(), "assistant-"));
  const file = path.join(home, "claude");
  writeFileSync(file, FAKE);
  chmodSync(file, 0o755);
});
beforeEach(() => {
  process.env = { ...saved, HOME: home, ASSISTANT_CLAUDE_PATH: path.join(home, "claude"), DATABASE_URL: "postgres://secret" };
  delete process.env.VERCEL;
  delete process.env.ASSISTANT;
  delete process.env.ASSISTANT_MODEL;
  delete process.env.ASSISTANT_CLAUDE_KEY;
  delete process.env.ANTHROPIC_API_KEY;
});
afterAll(() => {
  process.env = saved;
  rmSync(home, { recursive: true, force: true });
});

describe("asking", () => {
  it("passes the text pieces on, then ends once", async () => {
    expect(await all(ask("claude", { system: "S", text: "hello" }))).toEqual([
      { kind: "text", text: "café " },
      { kind: "text", text: "done" },
      { kind: "done", text: "café done", data: null },
    ]);
  });
  it("sends the text privately, in an empty folder, with its own sign-in and no app secrets", async () => {
    await all(ask("claude", { system: "S", text: "hello, I hold 2 BTC" }));
    const s = seen();
    expect(s.text).toBe("hello, I hold 2 BTC");
    expect(s.args.join(" ")).not.toContain("2 BTC");
    expect(s.cwd.endsWith("/.poke-investor/run")).toBe(true);
    expect(s.env.CLAUDE_CONFIG_DIR).toBe(path.join(home, ".poke-investor/claude"));
    expect(s.env.DATABASE_URL).toBeUndefined();
  });
  it("answers on your API key when there is one, out of sight of the command line", async () => {
    process.env.ASSISTANT_CLAUDE_KEY = "made-up-key";
    await all(ask("claude", { system: "S", text: "hello" }));
    expect(seen().env.ANTHROPIC_API_KEY).toBe("made-up-key");
    expect(seen().env.ASSISTANT_CLAUDE_KEY).toBeUndefined();
    expect(seen().args.join(" ")).not.toContain("made-up-key");
  });
  it("with ASSISTANT=key never starts without a key, whoever is signed in", async () => {
    process.env.ASSISTANT = "key";
    process.env.ANTHROPIC_API_KEY = "set for something else";
    unlinkSync(path.join(home, "seen.json"));
    expect(assistantAvailable()).toBe(false);
    expect(await all(ask("claude", { system: "S", text: "hello" }))).toMatchObject([{ kind: "error", problem: "missing" }]);
    expect(existsSync(path.join(home, "seen.json"))).toBe(false);
    process.env.ASSISTANT_CLAUDE_KEY = "made-up-key";
    expect(assistantAvailable()).toBe(true);
    expect((await all(ask("claude", { system: "S", text: "hello" }))).at(-1)).toMatchObject({ kind: "done" });
  });
  it("returns data, or the reason there is none", async () => {
    expect(await askForData("claude", { system: "S", text: "data", schema: {} })).toEqual({ ok: true, data: { coin: "bitcoin" } });
    expect(await askForData("claude", { system: "S", text: "signedout", schema: {} })).toMatchObject({ ok: false, problem: "signed-out" });
  });
  it("says so when it stops without answering", async () => {
    expect(await all(ask("claude", { system: "S", text: "crash" }))).toMatchObject([{ kind: "error", problem: "other" }]);
  });
  it("stops the program when the reader leaves or presses stop", async () => {
    for await (const r of ask("claude", { system: "S", text: "slow" })) {
      expect(r).toEqual({ kind: "text", text: "one " });
      break;
    }
    expect(await gone(seen().pid)).toBe(true);

    const stop = new AbortController();
    const got: Reading[] = [];
    for await (const r of ask("claude", { system: "S", text: "slow" }, stop.signal)) {
      got.push(r);
      stop.abort();
    }
    expect(got).toEqual([{ kind: "text", text: "one " }]);
    expect(await gone(seen().pid)).toBe(true);
  });
  it("answers two at a time and turns a third away, then has room again", async () => {
    const a = ask("claude", { system: "S", text: "slow" });
    const b = ask("claude", { system: "S", text: "slow" });
    await Promise.all([a.next(), b.next()]);
    expect(await all(ask("claude", { system: "S", text: "hello" }))).toMatchObject([{ kind: "error", problem: "busy" }]);
    await Promise.all([a.return(undefined), b.return(undefined)]);
    expect((await all(ask("claude", { system: "S", text: "hello" }))).at(-1)).toMatchObject({ kind: "done" });
  });
  it("is unavailable on Vercel, when off, or when not installed", async () => {
    expect(assistantAvailable()).toBe(true);
    process.env.VERCEL = "1";
    expect(assistantAvailable()).toBe(false);
    expect(await all(ask("claude", { system: "S", text: "hello" }))).toMatchObject([{ kind: "error", problem: "missing" }]);
    delete process.env.VERCEL;
    process.env.ASSISTANT_CLAUDE_PATH = path.join(home, "nothing-here");
    expect(existsSync(process.env.ASSISTANT_CLAUDE_PATH)).toBe(false);
    expect(assistantAvailable()).toBe(false);
  });
});
