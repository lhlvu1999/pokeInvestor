import type { AssistantPage } from "@/lib/calc/assistant";

/**
 * What each page showed lately. Asking about a page then uses the very figures on screen, and costs no more of
 * CoinGecko's small allowance (about 5 calls a minute without a key). Kept on globalThis because Next.js gives pages
 * and routes separate copies of a module.
 */
const SHOWN_FOR_MS = 60 * 60_000;
const SHOWN_MAX = 40;
type Shown = Map<string, { at: number; facts: string }>;
const store = globalThis as typeof globalThis & { __assistantShown?: Shown };
const shown: Shown = (store.__assistantShown ??= new Map());

/** The same settings give the same key whatever order they are in. */
function shownKey(page: AssistantPage, query: string): string {
  const q = new URLSearchParams(query);
  q.sort();
  return `${page}?${q}`;
}

/** Called by a page as it is drawn. `query` must be the one it gives its question box. */
export function rememberShown(page: AssistantPage, query: string, facts: string, now = Date.now()): void {
  const key = shownKey(page, query);
  shown.delete(key);
  shown.set(key, { at: now, facts });
  for (const old of shown.keys()) {
    if (shown.size <= SHOWN_MAX) break;
    shown.delete(old);
  }
}

export function recentlyShown(page: AssistantPage, query: string, now = Date.now()): string | null {
  const hit = shown.get(shownKey(page, query));
  return hit && now - hit.at < SHOWN_FOR_MS ? hit.facts : null;
}
