/**
 * Looking a graded card up at PSA by its certificate number. See `calc/psa.ts` for
 * what is read from the answer.
 *
 * This is PSA's own public API, used the way PSA documents it: one `GET` per lookup, a
 * bearer token you get with a free PSA account (`PSA_API_TOKEN`). The free plan allows
 * 100 calls a day, so a lookup happens only when a person asks for one, and an answer is
 * remembered in memory for ten minutes so asking again for the same number is free. The
 * token stays on the server: it is never sent to a browser, never logged, and never part
 * of an error message.
 *
 * `PSA_API_BASE` swaps the address (for tests against a stand-in server).
 */

import { parsePsaResponse, type PsaLookup } from "./calc/psa";

const apiBase = () =>
  (process.env.PSA_API_BASE || "https://api.psacard.com/publicapi").replace(
    /\/$/,
    "",
  );
const TIMEOUT_MS = 10_000;
const CACHE_MS = 10 * 60_000;
const CACHE_MAX = 50;

/** Why a lookup could not be made at all (as opposed to PSA having no such card). */
export type PsaFailure =
  "not_configured" | "unauthorized" | "rate_limited" | "unavailable";

export class PsaError extends Error {
  constructor(
    message: string,
    public kind: PsaFailure,
  ) {
    super(message);
    this.name = "PsaError";
  }
}

function token(): string | null {
  const t = (process.env.PSA_API_TOKEN ?? "").trim();
  // Accept a token pasted with its "Bearer " prefix.
  return t === "" ? null : t.replace(/^bearer\s+/i, "");
}

/** Whether a PSA token is set, so the screen can say how to turn the lookup on. */
export function psaConfigured(): boolean {
  return token() !== null;
}

const cache = new Map<string, { at: number; result: PsaLookup }>();

/** Ask PSA about one certificate. Throws `PsaError` when PSA cannot be asked or refuses. */
export async function fetchCert(certNumber: string): Promise<PsaLookup> {
  // Digits only, so a stored or typed value can never steer the request elsewhere.
  if (!/^\d{6,10}$/.test(certNumber)) {
    throw new Error(`Not a PSA certificate number: ${certNumber}`);
  }
  const t = token();
  if (!t) {
    throw new PsaError(
      "PSA lookups are not set up: add your PSA access token as PSA_API_TOKEN.",
      "not_configured",
    );
  }

  const hit = cache.get(certNumber);
  if (hit && Date.now() - hit.at < CACHE_MS) return hit.result;

  let res: Response;
  try {
    res = await fetch(`${apiBase()}/cert/GetByCertNumber/${certNumber}`, {
      headers: { authorization: `bearer ${t}`, accept: "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new PsaError(
      "Could not reach PSA. Try again in a moment.",
      "unavailable",
    );
  }

  if (res.status === 401 || res.status === 403) {
    throw new PsaError(
      "PSA did not accept the access token. It may have expired: get a new one at psacard.com/publicapi and update PSA_API_TOKEN.",
      "unauthorized",
    );
  }
  if (res.status === 429) {
    throw new PsaError(
      "PSA's daily limit for lookups has been reached (the free plan allows 100 a day). Try again tomorrow.",
      "rate_limited",
    );
  }
  if (res.status === 204) {
    return {
      ok: false,
      reason: "invalid_cert",
      message: "PSA says that is not a valid certificate number.",
    };
  }
  if (res.status === 500) {
    // PSA documents a 500 as usually meaning invalid credentials.
    throw new PsaError(
      "PSA answered with an error (HTTP 500). That usually means the access token is wrong; it can also mean PSA is having trouble.",
      "unauthorized",
    );
  }
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).slice(0, 300);
    if (/limit|quota|too many/i.test(body)) {
      throw new PsaError(
        "PSA's daily limit for lookups has been reached. Try again tomorrow.",
        "rate_limited",
      );
    }
    throw new PsaError(`PSA answered with HTTP ${res.status}.`, "unavailable");
  }

  let json: unknown;
  try {
    json = await res.json();
  } catch {
    throw new PsaError(
      "PSA answered with something unreadable.",
      "unavailable",
    );
  }
  const result = parsePsaResponse(json, certNumber);

  // Remember answers PSA gave (a card, or "no such card"), not unreadable ones.
  if (
    result.ok ||
    result.reason === "not_found" ||
    result.reason === "invalid_cert"
  ) {
    if (cache.size >= CACHE_MAX) {
      const oldest = cache.keys().next().value;
      if (oldest !== undefined) cache.delete(oldest);
    }
    cache.set(certNumber, { at: Date.now(), result });
  }
  return result;
}

/** For tests: forget remembered answers. */
export function clearCertCache(): void {
  cache.clear();
}
