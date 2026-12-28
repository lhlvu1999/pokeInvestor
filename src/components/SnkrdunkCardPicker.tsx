"use client";

/**
 * Choose a SNKRDUNK card and grade: paste its page address, or search by name and
 * pick a result. Controlled by its parent; it saves nothing and never links anything
 * by itself. Used when adding a watch entry and when editing one.
 */

import { useEffect, useRef, useState, useTransition } from "react";
import { Select, TextInput } from "@/components/ui";
import {
  SNKRDUNK_GRADES,
  guessSnkrdunkGrade,
  parseProductRef,
  type MatchConfidence,
} from "@/lib/calc/snkrdunk";
import {
  suggestSnkrdunkForWatch,
  type WatchSuggestion,
} from "@/lib/server/watch_snkrdunk_actions";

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

type Suggest =
  | { status: "loading" }
  | { status: "done"; keyword: string; suggestions: WatchSuggestion[] }
  | { status: "error"; message: string };

export function SnkrdunkCardPicker({
  link,
  onLink,
  grade,
  onGrade,
  searchText,
  onPickTitle,
  label,
  autoSearch = false,
}: {
  link: string;
  onLink: (value: string) => void;
  grade: string;
  onGrade: (value: string) => void;
  /** What to search SNKRDUNK for: a card name and number. */
  searchText: string;
  /** Called with the card's title when a search result is picked. */
  onPickTitle?: (title: string) => void;
  /** Names the fields for screen readers (the entry or form they belong to). */
  label: string;
  /**
   * Search once as soon as there is text to search for (and again if it changes),
   * instead of waiting for the button. For a parent that has just filled the text in
   * for the person, such as a PSA lookup.
   */
  autoSearch?: boolean;
}) {
  const [pending, startTransition] = useTransition();
  const [suggest, setSuggest] = useState<Suggest | null>(null);
  const gradeTouched = useRef(false);

  const badLink = link.trim() !== "" && parseProductRef(link) == null;

  function find() {
    setSuggest({ status: "loading" });
    startTransition(async () => {
      const res = await suggestSnkrdunkForWatch(searchText);
      if (!res.ok) {
        setSuggest({ status: "error", message: res.error });
        return;
      }
      // The name often says the grade ("… PSA 10"): pre-select it unless already chosen.
      const guess = guessSnkrdunkGrade(searchText);
      if (guess && !gradeTouched.current) onGrade(guess);
      setSuggest({
        status: "done",
        keyword: res.data.keyword,
        suggestions: res.data.suggestions,
      });
    });
  }

  // Search on its own when asked to: once per distinct text.
  const searchedFor = useRef<string | null>(null);
  useEffect(() => {
    const text = searchText.trim();
    if (!autoSearch || text === "" || searchedFor.current === text) return;
    searchedFor.current = text;
    find();
    // `find` only reads `searchText`, which is in the dependency list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoSearch, searchText]);

  function pick(s: WatchSuggestion) {
    onLink(s.url);
    onPickTitle?.(s.title);
    setSuggest(null);
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex gap-2 flex-wrap items-center">
        <TextInput
          value={link}
          onChange={(e) => onLink(e.target.value)}
          placeholder="https://snkrdunk.com/en/trading-cards/12345"
          aria-label={`SNKRDUNK card page for ${label}`}
          className="flex-1 min-w-[14rem]"
        />
        <Select
          value={grade}
          onChange={(e) => {
            gradeTouched.current = true;
            onGrade(e.target.value);
          }}
          aria-label={`Grade for ${label}`}
          className="w-auto"
        >
          {SNKRDUNK_GRADES.map((g) => (
            <option key={g.key} value={g.key}>
              {g.label}
            </option>
          ))}
        </Select>
        <button
          type="button"
          onClick={find}
          disabled={
            pending || searchText.trim() === "" || suggest?.status === "loading"
          }
          title={
            searchText.trim() === ""
              ? "Type the card's name first"
              : "Search SNKRDUNK for the name you typed"
          }
          className={smallButton}
        >
          {suggest?.status === "loading" ? "Searching…" : "Find on SNKRDUNK"}
        </button>
      </div>

      {badLink && (
        <div className="text-[11px] text-rose-600 dark:text-rose-400">
          That isn&apos;t a SNKRDUNK card page address (…/trading-cards/12345).
        </div>
      )}

      {suggest?.status === "error" && (
        <div className="text-[11px] text-rose-600 dark:text-rose-400">
          {suggest.message}
        </div>
      )}
      {suggest?.status === "done" && (
        <div className="rounded border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200 dark:divide-zinc-800">
          {suggest.suggestions.length === 0 ? (
            <div className="px-2.5 py-2 text-[11px] text-zinc-500">
              No cards found for &ldquo;{suggest.keyword}&rdquo;. Paste the page
              address instead.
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
                <div className="flex-1 min-w-[10rem]">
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
                  onClick={() => pick(s)}
                  className={smallButton}
                >
                  Use this card
                </button>
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}
