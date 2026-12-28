"use client";

/**
 * Header typeahead for items and for the app's own pages. Cmd/Ctrl+K focuses;
 * typing 2+ chars triggers a debounced call to `searchItems` and matches page
 * names straight away; arrow keys navigate, Enter opens the highlighted
 * result. Kept intentionally small — no framework, no fetch
 * cache, just useState + a router.push.
 */

import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { searchItems, type SearchHit } from "@/lib/server/search";
import { searchPages } from "@/lib/calc/nav";
import { ItemThumb } from "./ItemThumb";

type Option = { kind: "item"; hit: SearchHit } | { kind: "page"; page: ReturnType<typeof searchPages>[number] };

/** `onDone` runs after a result is opened (the phone menu uses it to close itself). */
export function GlobalSearch({ onDone }: { onDone?: () => void } = {}) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [found, setHits] = useState<SearchHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [loading, setLoading] = useState(false);
  // Short queries show nothing; derived here so no effect has to clear state.
  const hits = q.trim().length >= 2 ? found : [];
  const pages = q.trim().length >= 2 ? searchPages(q) : [];
  const options: Option[] = [
    ...hits.map((hit): Option => ({ kind: "item", hit })),
    ...pages.map((page): Option => ({ kind: "page", page })),
  ];
  const inputRef = useRef<HTMLInputElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);

  // Cmd/Ctrl+K global focus shortcut.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // Close on click outside.
  useEffect(() => {
    function onClick(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    window.addEventListener("mousedown", onClick);
    return () => window.removeEventListener("mousedown", onClick);
  }, []);

  // Debounced search — 150ms feels responsive without hammering the DB.
  useEffect(() => {
    if (q.trim().length < 2) return;
    const handle = setTimeout(async () => {
      try {
        const rows = await searchItems(q);
        setHits(rows);
        setActive(0);
      } finally {
        setLoading(false);
      }
    }, 150);
    return () => clearTimeout(handle);
  }, [q]);

  function pick(o: Option) {
    setOpen(false);
    setQ("");
    setHits([]);
    router.push(o.kind === "item" ? `/items/${o.hit.id}` : o.page.href);
    onDone?.();
  }

  function onInputKey(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActive((i) => Math.min(options.length - 1, i + 1));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === "Enter") {
      const chosen = options[active];
      if (chosen) {
        e.preventDefault();
        pick(chosen);
      }
    } else if (e.key === "Escape") {
      setOpen(false);
      inputRef.current?.blur();
    }
  }

  return (
    <div ref={rootRef} className="relative w-full lg:max-w-sm">
      <input
        ref={inputRef}
        type="search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setLoading(e.target.value.trim().length >= 2);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onInputKey}
        placeholder="Search items and pages (⌘K)"
        aria-label="Search items and pages"
        className="w-full h-9 px-3 pr-8 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 text-sm placeholder:text-zinc-400 focus:outline-none focus:border-accent focus:ring-2 focus:ring-accent/20"
        autoComplete="off"
        spellCheck={false}
      />
      {loading && (
        <span
          className="absolute right-2 top-1/2 -translate-y-1/2 text-[10px] text-zinc-400"
          aria-hidden="true"
        >
          …
        </span>
      )}

      {open && q.trim().length >= 2 && (
        <div className="absolute left-0 right-0 mt-1 rounded-lg border border-zinc-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 shadow-lg max-h-80 overflow-y-auto z-20">
          {options.length === 0 ? (
            <div className="px-3 py-2 text-xs text-zinc-500">
              {loading ? "Searching…" : "No matches."}
            </div>
          ) : (
            <ul>
              {options.map((o, i) => (
                <li key={o.kind === "item" ? o.hit.id : o.page.href}>
                  <button
                    type="button"
                    onClick={() => pick(o)}
                    onMouseEnter={() => setActive(i)}
                    className={`w-full text-left px-3 py-2 flex items-center gap-3 text-sm ${
                      i === active
                        ? "bg-zinc-100 dark:bg-zinc-800"
                        : "hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
                    }`}
                  >
                    {o.kind === "item" ? (
                      <>
                        <ItemThumb imageUrl={o.hit.imageUrl} name={o.hit.name} size={28} />
                        <div className="min-w-0">
                          <div className="truncate font-medium">{o.hit.name}</div>
                          {(o.hit.setCode || o.hit.cardNumber) && (
                            <div className="text-[11px] text-zinc-500 truncate">
                              {[o.hit.setCode, o.hit.cardNumber].filter(Boolean).join(" • ")}
                            </div>
                          )}
                        </div>
                      </>
                    ) : (
                      <div className="min-w-0">
                        <div className="truncate">
                          <span className="font-medium">{o.page.label}</span>
                          {o.page.group && <span className="text-zinc-500"> · {o.page.group}</span>}
                        </div>
                        <div className="text-[11px] text-zinc-500 truncate">{o.page.description}</div>
                      </div>
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
