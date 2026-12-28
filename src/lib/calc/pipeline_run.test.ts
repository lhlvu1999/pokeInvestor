import { describe, expect, it } from "vitest";
import {
  PIPELINE_PHASES,
  isPipelinePhase,
  localCommand,
  outcomeOf,
  outputTail,
  phaseUrl,
  readPipelineConfig,
} from "./pipeline_run";

const SECRET = "0123456789abcdef0123";

describe("PIPELINE_PHASES", () => {
  it("lists each job once, with a label and a line on what it does", () => {
    const keys = PIPELINE_PHASES.map((p) => p.key);
    expect(new Set(keys).size).toBe(keys.length);
    for (const p of PIPELINE_PHASES) {
      expect(p.label.length).toBeGreaterThan(0);
      expect(p.detail.length).toBeGreaterThan(0);
    }
  });

  it("names only jobs the pipeline's web function accepts", () => {
    // Kept in step with PHASES in pipeline/api/cron.py.
    expect(PIPELINE_PHASES.map((p) => p.key).sort()).toEqual(
      [
        "backfill",
        "catalog-sync",
        "discover",
        "insights",
        "transcripts",
        "watchlist-alerts",
        "weekly-digest",
      ].sort(),
    );
  });
});

describe("isPipelinePhase", () => {
  it("accepts a listed job and nothing else", () => {
    expect(isPipelinePhase("catalog-sync")).toBe(true);
    expect(isPipelinePhase("all")).toBe(false);
    expect(isPipelinePhase("catalog-sync/../x")).toBe(false);
    expect(isPipelinePhase("")).toBe(false);
    expect(isPipelinePhase(undefined)).toBe(false);
    expect(isPipelinePhase(5)).toBe(false);
  });
});

describe("readPipelineConfig", () => {
  it("runs jobs locally with neither setting, on a computer of your own", () => {
    expect(readPipelineConfig({})).toEqual({ mode: "local" });
    expect(
      readPipelineConfig({ PIPELINE_URL: " ", PIPELINE_CRON_SECRET: "" }),
    ).toEqual({ mode: "local" });
  });

  it("is off with neither setting on Vercel, or when local is turned off", () => {
    expect(readPipelineConfig({ VERCEL: "1" })).toEqual({ mode: "off" });
    expect(readPipelineConfig({ PIPELINE_LOCAL: "off" })).toEqual({
      mode: "off",
    });
    expect(readPipelineConfig({ PIPELINE_LOCAL: "OFF" })).toEqual({
      mode: "off",
    });
    expect(readPipelineConfig({ PIPELINE_LOCAL: "on" })).toEqual({
      mode: "local",
    });
  });

  it("prefers the web address when it is set, even on a computer of your own", () => {
    expect(
      readPipelineConfig({
        PIPELINE_URL: "https://p.app",
        PIPELINE_CRON_SECRET: SECRET,
      }).mode,
    ).toBe("on");
  });

  it("is on with both, and tidies the address", () => {
    expect(
      readPipelineConfig({
        PIPELINE_URL: "https://p.vercel.app/",
        PIPELINE_CRON_SECRET: SECRET,
      }),
    ).toEqual({ mode: "on", baseUrl: "https://p.vercel.app", secret: SECRET });
    expect(
      readPipelineConfig({
        PIPELINE_URL: "http://localhost:8000/x//",
        PIPELINE_CRON_SECRET: SECRET,
      }),
    ).toMatchObject({ mode: "on", baseUrl: "http://localhost:8000/x" });
  });

  it("is broken when only one is set", () => {
    expect(readPipelineConfig({ PIPELINE_URL: "https://p.app" })).toMatchObject(
      {
        mode: "broken",
        reason: "PIPELINE_CRON_SECRET is not set.",
      },
    );
    expect(readPipelineConfig({ PIPELINE_CRON_SECRET: SECRET })).toMatchObject({
      mode: "broken",
      reason: "PIPELINE_URL is not set.",
    });
  });

  it("is broken for an address that is not http(s), or a short secret", () => {
    expect(
      readPipelineConfig({
        PIPELINE_URL: "not a url",
        PIPELINE_CRON_SECRET: SECRET,
      }).mode,
    ).toBe("broken");
    expect(
      readPipelineConfig({
        PIPELINE_URL: "ftp://p.app",
        PIPELINE_CRON_SECRET: SECRET,
      }).mode,
    ).toBe("broken");
    expect(
      readPipelineConfig({
        PIPELINE_URL: "https://p.app",
        PIPELINE_CRON_SECRET: "short",
      }).mode,
    ).toBe("broken");
  });

  it("never puts the secret in a reason", () => {
    const c = readPipelineConfig({
      PIPELINE_URL: "bad",
      PIPELINE_CRON_SECRET: SECRET,
    });
    expect(JSON.stringify(c)).not.toContain(SECRET);
  });
});

describe("localCommand", () => {
  it("is the pipeline command for a listed job, as separate arguments", () => {
    expect(localCommand("catalog-sync")).toEqual({
      cmd: "uv",
      args: ["run", "poke-pipeline", "catalog-sync"],
    });
  });
  it("is null for anything not on the list, so nothing else can be run", () => {
    expect(localCommand("all")).toBeNull();
    expect(localCommand("insights; rm -rf /")).toBeNull();
    expect(localCommand("--help")).toBeNull();
  });
});

describe("outputTail", () => {
  it("keeps the last lines", () => {
    const text = Array.from({ length: 30 }, (_, i) => `line ${i}`).join("\n");
    const t = outputTail(text, 3);
    expect(t).toBe("line 27\nline 28\nline 29");
  });
  it("caps the length and ignores trailing blank lines and carriage returns", () => {
    expect(outputTail("a\r\nb\r\n\n\n")).toBe("a\nb");
    expect(outputTail("x".repeat(5000), 12, 100)).toHaveLength(100);
    expect(outputTail("")).toBe("");
  });
});

describe("phaseUrl", () => {
  it("builds the address of a listed job", () => {
    expect(phaseUrl("https://p.app", "insights")).toBe(
      "https://p.app/api/cron/insights",
    );
    expect(phaseUrl("https://p.app/", "insights")).toBe(
      "https://p.app/api/cron/insights",
    );
  });
  it("is null for a job not on the list", () => {
    expect(phaseUrl("https://p.app", "all")).toBeNull();
    expect(phaseUrl("https://p.app", "../admin")).toBeNull();
  });
});

describe("outcomeOf", () => {
  it("is fine on a 200, with the seconds it took", () => {
    expect(outcomeOf(200, { phase: "x", ok: true, seconds: 12.5 })).toEqual({
      ok: true,
      seconds: 12.5,
    });
    expect(outcomeOf(200, {})).toEqual({ ok: true, seconds: null });
  });
  it("is not fine when the body says it failed, whatever the status", () => {
    expect(outcomeOf(200, { ok: false }).ok).toBe(false);
  });
  it("explains the usual refusals", () => {
    expect(outcomeOf(401, {})).toMatchObject({
      ok: false,
      error: expect.stringContaining("401"),
    });
    expect(outcomeOf(404, {})).toMatchObject({
      ok: false,
      error: expect.stringContaining("404"),
    });
    expect(outcomeOf(503, {})).toMatchObject({
      ok: false,
      error: expect.stringContaining("503"),
    });
    expect(outcomeOf(504, {})).toMatchObject({
      ok: false,
      error: expect.stringContaining("timed out"),
    });
    expect(outcomeOf(500, {})).toMatchObject({
      ok: false,
      error: expect.stringContaining("failed"),
    });
    expect(outcomeOf(418, null)).toEqual({
      ok: false,
      error: "The pipeline answered 418.",
    });
  });
  it("does not echo what the pipeline sent back", () => {
    const o = outcomeOf(500, { error: "secret stack trace" });
    expect(JSON.stringify(o)).not.toContain("secret stack trace");
  });
});
