/**
 * Gathers what the assistant is given for a page: the figures the page last showed, or the page's own loaders run again
 * when that was a while ago. The browser only says which page and which settings; it never supplies the figures.
 */

import { isCoinId } from "@/lib/calc/coingecko";
import { pairFor, SIM_COIN_NAMES, SIM_COINS } from "@/lib/calc/binance";
import type { AssistantPage } from "@/lib/calc/assistant";
import { SETUP_PROMPT, setupText } from "@/lib/calc/assistant";
import { COMPARE_SETUP_SCHEMA, compareSetup, matchCoin, readCompareAnswer, simSetup, simSetupSchema, type NamedCoin, type Setup } from "@/lib/calc/assistant_setup";
import { MIN_COMPARE, parseCompareIds } from "@/lib/calc/crypto_compare";
import { parseSimParams, type SimQuery } from "@/lib/calc/crypto_sim";
import { fetchMarkets, searchCoins } from "@/lib/coingecko";
import { askForData, type AssistantId } from "./assistant";
import { recentlyShown } from "./assistant_shown";
import { coinFacts, compareFacts, holdingsFacts, simFacts } from "./assistant_facts";
import { getCryptoOverview, type CryptoOverview } from "./crypto";
import { loadCompare } from "./crypto_compare";
import { loadResearch } from "./crypto_research";
import { runSimulation } from "./crypto_sim";

export type Facts = { ok: true; facts: string } | { ok: false; error: string };

async function pageFacts(page: AssistantPage, query: URLSearchParams): Promise<Facts> {
  const facts = recentlyShown(page, query.toString());
  if (facts != null) return { ok: true, facts };
  if (page === "simulate") {
    const sp: SimQuery = { ...Object.fromEntries(query), s: query.has("s") ? query.getAll("s") : undefined };
    const r = await runSimulation(parseSimParams(sp, (id) => pairFor(id) != null));
    return r.ok ? { ok: true, facts: simFacts(r) } : r;
  }
  if (page === "coin") {
    const id = query.get("id") ?? "";
    if (!isCoinId(id)) return { ok: false, error: "Unknown coin." };
    const r = await loadResearch(id);
    return r.ok ? { ok: true, facts: coinFacts(r) } : r;
  }
  const ids = parseCompareIds(query.get("coins") ?? undefined, isCoinId);
  if (ids.length < MIN_COMPARE) return { ok: false, error: `Choose at least ${MIN_COMPARE} coins first.` };
  const r = await loadCompare(ids);
  return r.ok ? { ok: true, facts: compareFacts(r) } : r;
}

/** The page's figures and what you hold, as the text that is sent. */
export async function factsFor(page: AssistantPage, query: URLSearchParams): Promise<Facts> {
  const [p, holdings] = await Promise.all([pageFacts(page, query), getCryptoOverview().then(holdingsFacts)]);
  return p.ok ? { ok: true, facts: `${p.facts}\n\nWHAT THE PERSON HOLDS NOW (in all of crypto, not only this page):\n${holdings}` } : p;
}

const listed = (o: CryptoOverview): NamedCoin[] =>
  [...o.holdings.map((h) => h.asset), ...o.watches.map((w) => w.asset)].map(({ id, symbol, name }) => ({ id, symbol, name }));

const MAJOR: NamedCoin[] = SIM_COINS.map((id) => {
  const [, name, symbol] = /^(.*) \((.*)\)$/.exec(SIM_COIN_NAMES[id]) ?? ["", id, id];
  return { id, name, symbol };
});

/** Real coins for the suggested ones: yours and the well-known ones first, asking CoinGecko only for the rest. */
async function findCoins(wanted: ReturnType<typeof readCompareAnswer>["coins"], mine: NamedCoin[]): Promise<{ found: NamedCoin[]; missing: string[] }> {
  const known = [...mine, ...MAJOR];
  if (wanted.some((w) => !matchCoin(w, known))) {
    const market = await fetchMarkets(250).catch(() => []);
    known.push(...market.map(({ id, symbol, name }) => ({ id, symbol, name })));
  }
  const found: NamedCoin[] = [];
  const missing: string[] = [];
  for (const w of wanted) {
    const hit = matchCoin(w, known) ?? matchCoin(w, await searchCoins(w.name || w.symbol).catch(() => []));
    if (hit) found.push(hit);
    else missing.push(w.name || w.symbol || "one coin");
  }
  return { found, missing };
}

/** Turn a sentence into the address of a filled-in page. */
export async function setupFor(assistant: AssistantId, page: "simulate" | "compare", sentence: string, signal?: AbortSignal): Promise<Setup & { setupNeeded?: boolean }> {
  const o = await getCryptoOverview();
  const holdings = holdingsFacts(o);
  const text =
    page === "simulate" ? setupText(sentence, holdings, SIM_COINS.map((id) => `${id}: ${SIM_COIN_NAMES[id]}`).join("\n")) : setupText(sentence, holdings);
  const r = await askForData(assistant, { system: SETUP_PROMPT[page], text, schema: page === "simulate" ? simSetupSchema(SIM_COINS) : COMPARE_SETUP_SCHEMA }, signal);
  if (!r.ok) return { ok: false, error: r.message, setupNeeded: r.problem === "signed-out" };
  if (page === "simulate") return simSetup(r.data, SIM_COIN_NAMES, Date.now());
  const answer = readCompareAnswer(r.data);
  const { found, missing } = await findCoins(answer.coins, listed(o));
  return compareSetup(found, missing, answer.leftOut);
}
