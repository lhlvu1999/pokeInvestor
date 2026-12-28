import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PsaError, clearCertCache, fetchCert, psaConfigured } from "./psa";

const TOKEN = "tok-SECRET-123";
const hit = {
  IsValidRequest: true,
  ServerMessage: "Request successful",
  PSACert: {
    CertNumber: "12345678",
    Subject: "PIKACHU",
    CardGrade: "GEM MT 10",
    Year: "1999",
  },
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  clearCertCache();
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("PSA_API_TOKEN", TOKEN);
  vi.stubEnv("PSA_API_BASE", "https://psa.test/publicapi");
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

async function failure(promise: Promise<unknown>): Promise<PsaError> {
  try {
    await promise;
  } catch (err) {
    expect(err).toBeInstanceOf(PsaError);
    return err as PsaError;
  }
  throw new Error("expected the call to fail");
}

describe("psaConfigured", () => {
  it("is true only with a token", () => {
    expect(psaConfigured()).toBe(true);
    vi.stubEnv("PSA_API_TOKEN", "  ");
    expect(psaConfigured()).toBe(false);
    vi.stubEnv("PSA_API_TOKEN", "");
    expect(psaConfigured()).toBe(false);
  });
});

describe("fetchCert", () => {
  it("asks PSA once, with the bearer token, and reads the answer", async () => {
    fetchMock.mockResolvedValueOnce(json(hit));
    const r = await fetchCert("12345678");
    expect(r).toMatchObject({
      ok: true,
      cert: { subject: "PIKACHU", cardGrade: "GEM MT 10" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe(
      "https://psa.test/publicapi/cert/GetByCertNumber/12345678",
    );
    expect(init.headers.authorization).toBe(`bearer ${TOKEN}`);
  });

  it("accepts a token pasted with its Bearer prefix", async () => {
    vi.stubEnv("PSA_API_TOKEN", `Bearer ${TOKEN}`);
    fetchMock.mockResolvedValueOnce(json(hit));
    await fetchCert("12345678");
    expect(fetchMock.mock.calls[0][1].headers.authorization).toBe(
      `bearer ${TOKEN}`,
    );
  });

  it("does not ask without a token", async () => {
    vi.stubEnv("PSA_API_TOKEN", "");
    const err = await failure(fetchCert("12345678"));
    expect(err.kind).toBe("not_configured");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("never lets anything but digits into the address", async () => {
    for (const bad of ["../x", "12345678/..", "12 345", "", "123"]) {
      await expect(fetchCert(bad)).rejects.toThrow(
        /Not a PSA certificate number/,
      );
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("remembers an answer for ten minutes, so asking again costs nothing", async () => {
    // A fresh Response each time: a body can only be read once.
    fetchMock.mockImplementation(() => Promise.resolve(json(hit)));
    await fetchCert("12345678");
    await fetchCert("12345678");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    vi.useFakeTimers({ now: Date.now() + 11 * 60_000 });
    try {
      await fetchCert("12345678");
    } finally {
      vi.useRealTimers();
    }
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("remembers 'no such card' too, but not an answer it could not read", async () => {
    fetchMock.mockResolvedValue(
      json({ IsValidRequest: true, ServerMessage: "No data found" }),
    );
    expect(await fetchCert("11111111")).toMatchObject({ reason: "not_found" });
    await fetchCert("11111111");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockClear();
    fetchMock.mockImplementation(() => Promise.resolve(json({ something: "else" })));
    expect(await fetchCert("22222222")).toMatchObject({ reason: "unreadable" });
    await fetchCert("22222222");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reports a refused token, and a 500, as a token problem", async () => {
    fetchMock.mockResolvedValueOnce(new Response("no", { status: 401 }));
    expect((await failure(fetchCert("12345678"))).kind).toBe("unauthorized");
    fetchMock.mockResolvedValueOnce(new Response("no", { status: 403 }));
    expect((await failure(fetchCert("12345678"))).kind).toBe("unauthorized");
    fetchMock.mockResolvedValueOnce(new Response("boom", { status: 500 }));
    expect((await failure(fetchCert("12345678"))).kind).toBe("unauthorized");
  });

  it("reports the daily limit", async () => {
    fetchMock.mockResolvedValueOnce(new Response("slow down", { status: 429 }));
    const a = await failure(fetchCert("12345678"));
    expect(a.kind).toBe("rate_limited");
    expect(a.message).toContain("100 a day");
    fetchMock.mockResolvedValueOnce(
      new Response("Daily quota exceeded", { status: 503 }),
    );
    expect((await failure(fetchCert("12345678"))).kind).toBe("rate_limited");
  });

  it("treats an empty answer as a number PSA cannot use", async () => {
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect(await fetchCert("12345678")).toMatchObject({
      ok: false,
      reason: "invalid_cert",
    });
  });

  it("reports PSA being unreachable or broken", async () => {
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    expect((await failure(fetchCert("12345678"))).kind).toBe("unavailable");
    fetchMock.mockResolvedValueOnce(new Response("down", { status: 503 }));
    expect((await failure(fetchCert("12345678"))).kind).toBe("unavailable");
    fetchMock.mockResolvedValueOnce(new Response("<html>", { status: 200 }));
    expect((await failure(fetchCert("12345678"))).kind).toBe("unavailable");
  });

  it("never puts the token in an error message", async () => {
    const answers = [
      new Response("no", { status: 401 }),
      new Response("slow", { status: 429 }),
      new Response("boom", { status: 500 }),
      new Response("down", { status: 503 }),
    ];
    for (const a of answers) {
      fetchMock.mockResolvedValueOnce(a);
      const err = await failure(fetchCert("12345678"));
      expect(err.message).not.toContain("SECRET");
    }
    fetchMock.mockRejectedValueOnce(new TypeError(`failed with ${TOKEN}`));
    expect((await failure(fetchCert("12345678"))).message).not.toContain(
      "SECRET",
    );
  });
});
