"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { Card, Checkbox, Select, TextInput } from "@/components/ui";
import { formatAmount } from "@/lib/currency";
import { describeHold } from "@/lib/calc/price_guard";
import {
  DEFAULT_SNKRDUNK_GRADE,
  SNKRDUNK_GRADES,
  gradeLabel,
  parseProductRef,
  type MatchConfidence,
} from "@/lib/calc/snkrdunk";
import { refreshPriceFromSnkrdunk, setSnkrdunkLink } from "@/lib/server/prices";
import { readSnkrdunkTitles } from "@/lib/server/snkrdunk_title_actions";
import {
  auditLink,
  summarizeAudits,
  type LinkAudit,
} from "@/lib/calc/snkrdunk_audit";
import type { SnkrdunkLinkRow } from "@/lib/server/snkrdunk_links";
import {
  suggestSnkrdunkCards,
  type SnkrdunkSuggestion,
} from "@/lib/server/snkrdunk_suggest";

/** What happened the last time this row was saved. */
type Result =
  | { kind: "ok"; priceText: string; title: string | null }
  | { kind: "linked"; message: string } // link saved, but no price (e.g. out of stock)
  | { kind: "held"; message: string } // link saved; the price jumped, so it awaits review
  | { kind: "error"; message: string };

/** Where a row's search for matching SNKRDUNK cards stands. */
type Suggest =
  | { status: "loading" }
  | { status: "done"; keyword: string; suggestions: SnkrdunkSuggestion[] }
  | { status: "error"; message: string };

const PRICE_SOURCES: Record<string, string> = {
  manual: "set by you",
  tcgplayer: "TCGplayer",
  ebay: "eBay",
  pricecharting: "PriceCharting",
  snkrdunk: "SNKRDUNK",
  snkrdunk_sold: "SNKRDUNK last sale",
};

const CONFIDENCE: Record<MatchConfidence, { label: string; style: string }> = {
  strong: {
    label: "Strong match",
    style:
      "bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300",
  },
  likely: {
    label: "Likely",
    style:
      "bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300",
  },
  check: {
    label: "Check",
    style: "bg-zinc-200 text-zinc-700 dark:bg-zinc-800 dark:text-zinc-300",
  },
};

const smallButton =
  "inline-flex items-center justify-center rounded-md px-3 h-9 text-sm font-medium border border-zinc-300 dark:border-zinc-700 hover:bg-zinc-100 dark:hover:bg-zinc-800 disabled:opacity-50";

const AUDIT_STYLE: Record<
  LinkAudit["status"],
  { label: string; style: string } | null
> = {
  ok: {
    label: "Looks like the right card",
    style: "text-emerald-700 dark:text-emerald-400",
  },
  check: {
    label: "Worth a look",
    style: "text-amber-700 dark:text-amber-400",
  },
  mismatch: {
    label: "Looks like the wrong card",
    style: "text-rose-600 dark:text-rose-400",
  },
  no_title: null,
};

function Row({
  row,
  title,
  suggest,
  onFind,
  onTitle,
}: {
  row: SnkrdunkLinkRow;
  /** The linked card's title as last read; null when not read yet. */
  title: string | null;
  suggest: Suggest | undefined;
  onFind: () => void;
  /** Tell the list the title this row's link now has (null once the link is cleared). */
  onTitle: (title: string | null) => void;
}) {
  const [pending, startTransition] = useTransition();
  const [link, setLink] = useState(
    row.linkedId ? `https://snkrdunk.com/en/trading-cards/${row.linkedId}` : "",
  );
  const [grade, setGrade] = useState<string>(
    row.linkedGrade ?? row.guessedGrade ?? DEFAULT_SNKRDUNK_GRADE,
  );
  const [result, setResult] = useState<Result | null>(null);
  const [linkedId, setLinkedId] = useState(row.linkedId);

  const parsed = link.trim() === "" ? null : parseProductRef(link);
  const badLink = link.trim() !== "" && parsed == null;

  // `text` lets a suggestion save its own address without waiting for the box to update.
  function save(text: string = link) {
    setResult(null);
    const id = text.trim() === "" ? null : parseProductRef(text);
    startTransition(async () => {
      const saved = await setSnkrdunkLink(row.itemId, text, grade);
      if (!saved.ok) {
        setResult({ kind: "error", message: saved.error });
        return;
      }
      setLinkedId(id);
      if (id !== row.linkedId) onTitle(null); // a different card: the old title is stale
      if (!id) return; // an emptied box clears the link
      const priced = await refreshPriceFromSnkrdunk(row.itemId);
      if (priced.ok && priced.data.title) onTitle(priced.data.title);
      if (priced.ok && priced.data.held) {
        setResult({
          kind: "held",
          message: describeHold("snkrdunk", priced.data.currency, priced.data.held),
        });
      } else if (priced.ok) {
        setResult({
          kind: "ok",
          priceText: formatAmount(priced.data.priceCents, priced.data.currency),
          title: priced.data.title,
        });
      } else {
        setResult({ kind: "linked", message: priced.error });
      }
    });
  }

  function pickSuggestion(s: SnkrdunkSuggestion) {
    setLink(s.url);
    save(s.url);
  }

  const canFind = !linkedId && link.trim() === "";

  return (
    <div className="px-3 py-2.5 flex flex-col gap-2">
      <div className="flex items-baseline justify-between gap-3 flex-wrap">
        <Link
          href={`/items/${row.itemId}`}
          className="text-sm font-medium hover:underline"
        >
          {row.name}
        </Link>
        <span className="text-[11px] text-zinc-500 tabular-nums">
          {row.held > 0 ? `${row.held} held` : "not held"}
          {row.priceCents != null && row.priceCurrency && (
            <>
              {" · now "}
              {formatAmount(row.priceCents, row.priceCurrency)} (
              {PRICE_SOURCES[row.priceSource ?? ""] ?? row.priceSource})
            </>
          )}
        </span>
      </div>
      <div className="flex gap-2 flex-wrap items-center">
        <TextInput
          value={link}
          onChange={(e) => setLink(e.target.value)}
          placeholder="https://snkrdunk.com/en/trading-cards/12345"
          aria-label={`SNKRDUNK page for ${row.name}`}
          className="flex-1 min-w-[16rem]"
        />
        <Select
          value={grade}
          onChange={(e) => setGrade(e.target.value)}
          aria-label={`Grade for ${row.name}`}
          className="w-auto"
        >
          {SNKRDUNK_GRADES.map((g) => (
            <option key={g.key} value={g.key}>
              {g.label}
            </option>
          ))}
        </Select>
        {canFind && (
          <button
            type="button"
            onClick={onFind}
            disabled={pending || suggest?.status === "loading"}
            className={smallButton}
          >
            {suggest?.status === "loading" ? "Searching…" : "Find on SNKRDUNK"}
          </button>
        )}
        <button
          type="button"
          onClick={() => save()}
          disabled={pending || badLink || (link.trim() === "" && !linkedId)}
          className={smallButton}
        >
          {pending
            ? "Working…"
            : link.trim() === "" && linkedId
              ? "Clear link"
              : "Save & price"}
        </button>
      </div>

      {canFind && suggest?.status === "done" && (
        <div className="rounded border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200 dark:divide-zinc-800">
          {suggest.suggestions.length === 0 ? (
            <div className="px-2.5 py-2 text-[11px] text-zinc-500">
              No cards found for &ldquo;{suggest.keyword}&rdquo;. Paste the link
              instead.
            </div>
          ) : (
            suggest.suggestions.map((s) => (
              <div
                key={s.id}
                className="px-2.5 py-2 flex items-center gap-2.5 flex-wrap"
              >
                {s.imageUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={s.imageUrl}
                    alt=""
                    width={32}
                    height={44}
                    className="h-11 w-8 object-contain shrink-0"
                    loading="lazy"
                  />
                )}
                <div className="flex-1 min-w-[12rem]">
                  <div className="text-xs">{s.title}</div>
                  <div className="text-[11px] text-zinc-500 flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`rounded px-1.5 py-0.5 text-[10px] font-medium ${CONFIDENCE[s.confidence].style}`}
                    >
                      {CONFIDENCE[s.confidence].label}
                    </span>
                    {s.numberMatch === false && (
                      <span className="text-rose-600 dark:text-rose-400">
                        card number differs
                      </span>
                    )}
                    {s.fromPrice && <span>raw from {s.fromPrice}</span>}
                    <a
                      href={s.url}
                      target="_blank"
                      rel="noreferrer"
                      className="hover:underline"
                    >
                      open ↗
                    </a>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => pickSuggestion(s)}
                  disabled={pending}
                  className={smallButton}
                >
                  Use &amp; price
                </button>
              </div>
            ))
          )}
        </div>
      )}
      {canFind && suggest?.status === "error" && (
        <div className="text-[11px] text-rose-600 dark:text-rose-400">
          {suggest.message}
        </div>
      )}

      {linkedId && (() => {
        const audit = auditLink({
          name: row.name,
          cardNumber: row.cardNumber,
          title,
        });
        const look = AUDIT_STYLE[audit.status];
        return (
          <div className="text-[11px] leading-relaxed">
            <div className="text-zinc-500">
              SNKRDUNK card:{" "}
              {title ? (
                <>
                  <span className="text-zinc-700 dark:text-zinc-300">{title}</span>{" "}
                  <a
                    href={`https://snkrdunk.com/en/trading-cards/${linkedId}`}
                    target="_blank"
                    rel="noreferrer"
                    className="hover:underline"
                  >
                    open ↗
                  </a>
                </>
              ) : (
                "not read yet"
              )}
            </div>
            {look && (
              <div className={look.style}>
                {look.label}
                {audit.findings.map((f, i) => (
                  <span key={i} className="block text-zinc-600 dark:text-zinc-400">
                    {f.message}
                  </span>
                ))}
              </div>
            )}
          </div>
        );
      })()}
      {row.guessedGrade == null && linkedId == null && (
        <div className="text-[11px] text-amber-700 dark:text-amber-400">
          The name doesn&apos;t say the grade: check it before saving.
        </div>
      )}
      {badLink && (
        <div className="text-[11px] text-rose-600 dark:text-rose-400">
          That isn&apos;t a SNKRDUNK card page address (…/trading-cards/12345).
        </div>
      )}
      {result?.kind === "ok" && (
        <div className="text-[11px] text-emerald-700 dark:text-emerald-400">
          Saved {result.priceText} ({gradeLabel(grade)} ask).
          {result.title && (
            <span className="text-zinc-600 dark:text-zinc-400">
              {" "}
              Page: {result.title}
            </span>
          )}
        </div>
      )}
      {result?.kind === "held" && (
        <div className="text-[11px] text-amber-700 dark:text-amber-400">
          Link saved. {result.message}{" "}
          <Link href="/items/held-prices" className="underline hover:no-underline">
            Review
          </Link>
        </div>
      )}
      {result?.kind === "linked" && (
        <div className="text-[11px] text-amber-700 dark:text-amber-400">
          Link saved, no price yet: {result.message}
        </div>
      )}
      {result?.kind === "error" && (
        <div className="text-[11px] text-rose-600 dark:text-rose-400">
          {result.message}
        </div>
      )}
    </div>
  );
}

export function SnkrdunkLinkList({ rows }: { rows: SnkrdunkLinkRow[] }) {
  // Rows are kept as first loaded: saving one revalidates the page, and a row that
  // just got linked should stay put (with its result) instead of vanishing.
  const [initial] = useState(rows);
  const [heldOnly, setHeldOnly] = useState(true);
  const [suggest, setSuggest] = useState<Record<string, Suggest>>({});
  const [bulk, setBulk] = useState<{ done: number; total: number } | null>(
    null,
  );
  const stopRef = useRef(false);
  // Titles read or learned in this visit, over the ones the page loaded with.
  const [titles, setTitles] = useState<Record<string, string | null>>({});
  const [reading, setReading] = useState<{ done: number; total: number } | null>(
    null,
  );
  const [readNote, setReadNote] = useState<string | null>(null);
  const titleOf = (r: SnkrdunkLinkRow) =>
    r.itemId in titles ? titles[r.itemId] : r.title;

  const { todo, done } = useMemo(() => {
    const visible = initial.filter((r) => !heldOnly || r.held > 0);
    return {
      todo: visible.filter((r) => !r.linkedId),
      done: visible.filter((r) => r.linkedId),
    };
  }, [initial, heldOnly]);

  async function findOne(itemId: string) {
    setSuggest((s) => ({ ...s, [itemId]: { status: "loading" } }));
    const res = await suggestSnkrdunkCards(itemId);
    setSuggest((s) => ({
      ...s,
      [itemId]: res.ok
        ? {
            status: "done",
            keyword: res.data.keyword,
            suggestions: res.data.suggestions,
          }
        : { status: "error", message: res.error },
    }));
    return res;
  }

  // One search per slab, one after another (the server also spaces them out), so
  // progress is live and it can be stopped. Nothing is linked: you confirm each one.
  async function findAll() {
    const queue = todo.filter((r) => suggest[r.itemId]?.status !== "done");
    stopRef.current = false;
    setBulk({ done: 0, total: queue.length });
    for (let i = 0; i < queue.length; i++) {
      if (stopRef.current) break;
      const res = await findOne(queue[i].itemId);
      setBulk({ done: i + 1, total: queue.length });
      // A refusal from the site (rate limit, block) won't fix itself mid-run: stop.
      if (!res.ok && /refused the request/.test(res.error)) break;
    }
    setBulk(null);
  }

  // Every linked slab in view, whatever its link was when the page loaded.
  const linkedRows = done;
  const audits = linkedRows.map((r) =>
    auditLink({ name: r.name, cardNumber: r.cardNumber, title: titleOf(r) }),
  );
  const audit = summarizeAudits(audits);
  const unread = linkedRows.filter((r) => !titleOf(r));

  // A few at a time, so progress is live and it can be stopped. Titles only: no price is read.
  async function readTitles() {
    const queue = unread.map((r) => r.itemId);
    stopRef.current = false;
    setReadNote(null);
    setReading({ done: 0, total: queue.length });
    let failed = 0;
    for (let i = 0; i < queue.length && !stopRef.current; i += 5) {
      const res = await readSnkrdunkTitles(queue.slice(i, i + 5));
      if (!res.ok) {
        setReadNote(res.error);
        break;
      }
      setTitles((t) => {
        const next = { ...t };
        for (const o of res.data.outcomes) {
          if (o.status === "read" && o.title) next[o.itemId] = o.title;
        }
        return next;
      });
      failed += res.data.outcomes.filter((o) => o.status !== "read").length;
      setReading({ done: Math.min(i + 5, queue.length), total: queue.length });
      if (res.data.stop) {
        setReadNote("SNKRDUNK refused the request; try again later.");
        break;
      }
    }
    setReading(null);
    if (failed > 0) setReadNote((n) => n ?? `${failed} could not be read.`);
  }

  if (initial.length === 0) {
    return (
      <Card className="p-6 text-sm">
        <div className="font-medium">No slabs found</div>
        <p className="mt-1 text-zinc-600 dark:text-zinc-300 max-w-prose">
          Items are treated as slabs when their name or tags mention slab,
          graded, PSA, BGS, CGC or SGC.
        </p>
      </Card>
    );
  }

  const pendingFind = todo.filter(
    (r) => suggest[r.itemId]?.status !== "done",
  ).length;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4 flex-wrap">
        <label className="inline-flex items-center gap-2 text-sm cursor-pointer select-none w-fit">
          <Checkbox
            checked={heldOnly}
            onChange={(e) => setHeldOnly(e.target.checked)}
          />
          Only slabs I hold
        </label>
        {bulk ? (
          <button
            type="button"
            onClick={() => {
              stopRef.current = true;
            }}
            className={smallButton}
          >
            Stop ({bulk.done}/{bulk.total})
          </button>
        ) : (
          <button
            type="button"
            onClick={findAll}
            disabled={pendingFind === 0}
            className={smallButton}
          >
            Find matches for all ({pendingFind})
          </button>
        )}
      </div>
      <p className="text-[11px] text-zinc-500 max-w-prose leading-relaxed">
        Searches use SNKRDUNK&apos;s own card search, one slab at a time, a few
        seconds apart. They only suggest: nothing is linked until you click
        &ldquo;Use &amp; price&rdquo; on a result. Check the card title and
        number, especially for anything not marked a strong match.
      </p>

      {linkedRows.length > 0 && (
        <div className="flex items-center gap-3 flex-wrap rounded-md border border-zinc-200 dark:border-zinc-800 px-3 py-2 text-sm">
          <span>
            Link check:{" "}
            <strong
              className={
                audit.mismatch > 0 ? "text-rose-600 dark:text-rose-400" : ""
              }
            >
              {audit.mismatch} look wrong
            </strong>
            , {audit.check} worth a look, {audit.ok} look right
            {audit.noTitle > 0 ? `, ${audit.noTitle} not read yet` : ""}.
          </span>
          {reading ? (
            <button
              type="button"
              className={smallButton}
              onClick={() => {
                stopRef.current = true;
              }}
            >
              Stop ({reading.done}/{reading.total})
            </button>
          ) : (
            unread.length > 0 && (
              <button
                type="button"
                className={smallButton}
                onClick={() => void readTitles()}
              >
                Read {unread.length} card title{unread.length === 1 ? "" : "s"}
              </button>
            )
          )}
          {readNote && <span className="text-xs text-zinc-500">{readNote}</span>}
        </div>
      )}

      <section className="flex flex-col gap-2">
        <h2 className="text-sm font-medium">
          Not linked{" "}
          <span className="text-zinc-500 font-normal">({todo.length})</span>
        </h2>
        {todo.length === 0 ? (
          <div className="text-sm text-zinc-500">
            Every slab here is linked.
          </div>
        ) : (
          <Card className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {todo.map((r) => (
              <Row
                key={r.itemId}
                row={r}
                title={titleOf(r)}
                suggest={suggest[r.itemId]}
                onFind={() => void findOne(r.itemId)}
                onTitle={(t) => setTitles((x) => ({ ...x, [r.itemId]: t }))}
              />
            ))}
          </Card>
        )}
      </section>

      {done.length > 0 && (
        <details>
          <summary className="text-sm font-medium cursor-pointer">
            Linked{" "}
            <span className="text-zinc-500 font-normal">({done.length})</span>
          </summary>
          <Card className="mt-2 divide-y divide-zinc-200 dark:divide-zinc-800">
            {done.map((r) => (
              <Row
                key={r.itemId}
                row={r}
                title={titleOf(r)}
                suggest={undefined}
                onFind={() => undefined}
                onTitle={(t) => setTitles((x) => ({ ...x, [r.itemId]: t }))}
              />
            ))}
          </Card>
        </details>
      )}
    </div>
  );
}
