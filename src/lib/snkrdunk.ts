/**
 * Fetching from SNKRDUNK (a product page, or a card search). See `calc/snkrdunk.ts` for what is read from it
 * and why only that.
 *
 * Politeness is built in, not left to callers:
 *  - one request at a time, at least `MIN_GAP_MS` apart (a bulk refresh of sixty
 *    slabs takes about a minute and a half, never a burst);
 *  - an honest User-Agent that says what this is;
 *  - only two things are ever requested: `productPath(id)` (digits-only id, fixed
 *    path) and the card search (fixed path and filters, a plain keyword);
 *  - 403/429 from the site is reported as "blocked", never retried around.
 */

import {
  parseSearchResults,
  productPath,
  quoteForGrade,
  type SnkrdunkCandidate,
  type SnkrdunkGradeKey,
  type SnkrdunkQuote,
} from "./calc/snkrdunk";

const ORIGIN = "https://snkrdunk.com";
const USER_AGENT =
  "poke-investor/0.1 (personal portfolio tracker; one page per owned or watched card; low volume)";
const SEARCH_PATH = "/en/v2/search";
const MIN_GAP_MS = 1500;
const RETRY_AFTER_MS = 2500;
const TIMEOUT_MS = 15_000;

export class SnkrdunkError extends Error {
  constructor(
    message: string,
    public httpStatus?: number,
  ) {
    super(message);
    this.name = "SnkrdunkError";
  }
}

// A single queue for the whole process: callers may run concurrently, requests don't.
let tail: Promise<unknown> = Promise.resolve();
let lastStart = 0;

function inLine<T>(job: () => Promise<T>): Promise<T> {
  const run = tail.then(async () => {
    const wait = lastStart + MIN_GAP_MS - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastStart = Date.now();
    return job();
  });
  tail = run.catch(() => undefined);
  return run;
}

/** One polite GET (queued, honest User-Agent). Throws `SnkrdunkError` with a readable message. */
function politeGet(url: string, accept: string, notFound: string): Promise<Response> {
  return inLine(async () => {
    // One retry, for a dropped connection only. A refusal (403/429) is never retried.
    let res: Response | undefined;
    let lastError: unknown;
    for (let attempt = 1; attempt <= 2 && !res; attempt++) {
      try {
        res = await fetch(url, {
          headers: { "User-Agent": USER_AGENT, Accept: accept, "Accept-Language": "en" },
          cache: "no-store",
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
      } catch (err) {
        lastError = err;
        if (attempt === 1) await new Promise((r) => setTimeout(r, RETRY_AFTER_MS));
      }
    }
    if (!res) {
      throw new SnkrdunkError(
        "Could not reach SNKRDUNK: " +
          (lastError instanceof Error ? lastError.message : String(lastError)),
      );
    }
    if (res.status === 404) throw new SnkrdunkError(notFound, 404);
    if (res.status === 403 || res.status === 429) {
      throw new SnkrdunkError(
        `SNKRDUNK refused the request (HTTP ${res.status}); it may be limiting automated access. Try again later.`,
        res.status,
      );
    }
    if (!res.ok) throw new SnkrdunkError(`SNKRDUNK returned HTTP ${res.status}.`, res.status);
    return res;
  });
}

/** The HTML of one product page. */
export async function fetchProductPage(id: string): Promise<string> {
  const res = await politeGet(
    ORIGIN + productPath(id),
    "text/html",
    "SNKRDUNK has no product with this id (404). Check the link.",
  );
  return res.text();
}

/** Fetch a product page and read the ask for one grade. */
export async function fetchQuote(
  id: string,
  grade: SnkrdunkGradeKey,
): Promise<SnkrdunkQuote> {
  return quoteForGrade(await fetchProductPage(id), grade);
}

/**
 * The cards SNKRDUNK's search returns for a keyword, to suggest links for slabs.
 * The same search its own site runs when you type in the box: Pokémon singles only,
 * one page of results, one request per keyword, queued like everything else here.
 * The keyword is a plain string we build from an item name, never anything else.
 */
export async function searchCards(keyword: string): Promise<SnkrdunkCandidate[]> {
  const text = keyword.trim().slice(0, 120);
  if (text === "") return [];
  const params = new URLSearchParams({
    keyword: text,
    page: "1",
    perPage: "20",
    brandIds: "pokemon",
    categoryIds: "6/33",
  });
  const res = await politeGet(
    `${ORIGIN}${SEARCH_PATH}?${params.toString()}`,
    "application/json",
    "SNKRDUNK search was not found (404); the site may have changed.",
  );
  try {
    return parseSearchResults(await res.json());
  } catch {
    throw new SnkrdunkError("SNKRDUNK search returned something unreadable; the site may have changed.");
  }
}
