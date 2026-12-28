"use client";

import { ItemLink } from "@/components/ItemDrawer";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ShowMore } from "@/components/ShowMore";
import { rowWindow } from "@/lib/calc/row_window";
import { Card, Select, TextInput } from "@/components/ui";
import { ItemThumb } from "@/components/ItemThumb";
import { Money } from "@/components/Money";
import { summarizePortfolio } from "@/lib/calc/portfolio";
import {
  PRODUCT_KIND_LABELS,
  productKind,
  type ProductKind,
} from "@/lib/calc/product_kind";
import { TagBadge } from "@/components/TagBadge";
import type { ItemWithValuation } from "@/lib/server/items";
import type { ConvertedItemValues } from "@/lib/calc/portfolio";
import { RangeBar } from "@/components/RangeBar";
import { heldFor } from "@/lib/calc/held_lots";
import { floorStanding } from "@/lib/calc/price_floor";
import { ageDays } from "@/lib/calc/stock_age";
import { sellTargetStanding } from "@/lib/calc/sell_target";
import {
  isStalePrice,
  priceAgeDays,
  staleAgeShort,
  staleAgeText,
} from "@/lib/calc/stale_prices";
import { activeProblem } from "@/lib/calc/price_problem";
import { isValuedAtSale } from "@/lib/calc/snkrdunk";

type SortKey =
  | "recent"
  | "name"
  | "status"
  | "held"
  | "age"
  | "pending"
  | "sold"
  | "avgCost"
  | "stockValue"
  | "worth"
  | "market"
  | "range"
  | "totalSpent"
  | "realized"
  | "unrealized"
  | "total";

type SortDir = "asc" | "desc";

type Row = {
  withVal: ItemWithValuation;
  conv: ConvertedItemValues;
  /** Where its price stands in its last 90 days, 0 (the low) to 1 (the high); null when unknown. */
  position: number | null;
};

const NUMERIC_KEYS: SortKey[] = [
  "recent",
  "held",
  "age",
  "pending",
  "sold",
  "avgCost",
  "stockValue",
  "worth",
  "market",
  "range",
  "totalSpent",
  "realized",
  "unrealized",
  "total",
];

/** Tags offered before the rest wait behind "+N more". */
const TAGS_SHOWN = 8;

type Status = "in-stock" | "on-the-way" | "sold-out" | "empty";

type ItemVal = {
  quantity: number;
  soldQuantity: number;
  pendingQuantity: number;
};

/**
 * Returns every status that applies to an item. An item with held > 0 AND
 * pending > 0 belongs to BOTH "in-stock" and "on-the-way" sets.
 */
function statusesOf(v: ItemVal): Status[] {
  const out: Status[] = [];
  if (v.quantity > 0) out.push("in-stock");
  if (v.pendingQuantity > 0) out.push("on-the-way");
  if (v.quantity === 0 && v.pendingQuantity === 0 && v.soldQuantity > 0)
    out.push("sold-out");
  if (v.quantity === 0 && v.pendingQuantity === 0 && v.soldQuantity === 0)
    out.push("empty");
  return out;
}

/** Primary status used for default sort ordering by the Status column. */
function primaryStatus(v: ItemVal): Status {
  const all = statusesOf(v);
  return all[0] ?? "empty";
}

const STATUS_ORDER: Record<Status, number> = {
  "in-stock": 0,
  "on-the-way": 1,
  "sold-out": 2,
  empty: 3,
};

type StatusFilter = "all" | Status | "alerts" | "old-price";

function parseStatusFilter(raw: string | null): StatusFilter {
  switch (raw) {
    case "in-stock":
    case "on-the-way":
    case "sold-out":
    case "empty":
    case "alerts":
    case "old-price":
      return raw;
    default:
      return "all";
  }
}

type KindFilter = "all" | ProductKind;

const KIND_ORDER = Object.keys(PRODUCT_KIND_LABELS) as ProductKind[];

function parseKindFilter(raw: string | null): KindFilter {
  return (KIND_ORDER as string[]).includes(raw ?? "")
    ? (raw as ProductKind)
    : "all";
}

function valueFor(
  row: Row,
  key: SortKey,
  displayCurrency: string,
): number | string {
  const { withVal, conv } = row;
  switch (key) {
    case "recent":
      // Items with no transactions sort to the bottom by default (Number.MIN_SAFE_INTEGER).
      return withVal.lastTxAt?.getTime() ?? Number.MIN_SAFE_INTEGER;
    case "name":
      return withVal.item.name.toLowerCase();
    case "status":
      return STATUS_ORDER[primaryStatus(withVal.valuation)];
    case "held":
      return withVal.valuation.quantity;
    case "age":
      // How long the oldest unit still held has been held; nothing held sorts last when oldest
      // comes first.
      return withVal.oldestHeldAt
        ? Date.now() - withVal.oldestHeldAt.getTime()
        : -1;
    case "pending":
      return withVal.valuation.pendingQuantity;
    case "sold":
      return withVal.valuation.soldQuantity;
    case "avgCost":
      // Avg cost is in native currency; for cross-currency comparison fall
      // back to inventoryCost / quantity in display currency when held > 0.
      return withVal.valuation.quantity > 0
        ? conv.inventoryCost / withVal.valuation.quantity
        : 0;
    case "stockValue":
      return conv.inventoryCost;
    case "worth":
      // Items without a price sort below everything when highest comes first.
      return conv.hasPrice ? conv.marketValue : -1;
    case "market":
      return withVal.latestPrice?.priceCents ?? -1;
    case "range":
      // Items whose range is unknown sort below everything when highest comes first.
      return row.position ?? -1;
    case "totalSpent":
      return conv.totalSpent;
    case "realized":
      return conv.realized;
    case "unrealized":
      return conv.unrealized;
    case "total":
      return conv.realized + conv.unrealized;
  }
  // exhaustiveness fallback
  void displayCurrency;
  return 0;
}

function compare(
  a: Row,
  b: Row,
  key: SortKey,
  dir: SortDir,
  displayCurrency: string,
): number {
  const av = valueFor(a, key, displayCurrency);
  const bv = valueFor(b, key, displayCurrency);
  let cmp: number;
  if (typeof av === "string" && typeof bv === "string") {
    cmp = av.localeCompare(bv);
  } else {
    cmp = (av as number) - (bv as number);
  }
  return dir === "asc" ? cmp : -cmp;
}

/** Items drawn at a time (each is drawn twice, as a phone card and a table row). */
const ITEMS_PAGE = 200;

export function ItemsTable({
  items,
  converted,
  displayCurrency,
  nowMs,
  positions,
}: {
  items: ItemWithValuation[];
  converted: ConvertedItemValues[];
  displayCurrency: string;
  /** Where each held item's price stands in its last 90 days (item id → 0..1). */
  positions: Record<string, number>;
  /** The time the page was built, so what counts as an old price is the same on the server and in the browser. */
  nowMs: number;
}) {
  // Filter state is persisted in the URL so it survives refresh, can be
  // bookmarked, and is shareable. Initial values come from URL params on
  // first render; subsequent state changes sync back via router.replace.
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const initialSort = searchParams.get("sort") as SortKey | null;
  const initialDir = searchParams.get("dir") as SortDir | null;
  // Default: most-recently-touched first. With 150+ items alphabetical
  // wastes the fold; users almost always want to see what they just
  // touched. Explicit `?sort=name` still works.
  const [sortKey, setSortKey] = useState<SortKey>(initialSort ?? "recent");
  const [sortDir, setSortDir] = useState<SortDir>(
    initialDir === "asc" || initialDir === "desc"
      ? initialDir
      : initialSort
        ? "asc"
        : "desc",
  );
  const [search, setSearch] = useState(() => searchParams.get("q") ?? "");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(() =>
    parseStatusFilter(searchParams.get("status")),
  );
  const [kindFilter, setKindFilter] = useState<KindFilter>(() =>
    parseKindFilter(searchParams.get("kind")),
  );
  const [activeTags, setActiveTags] = useState<string[]>(
    () =>
      searchParams
        .get("tags")
        ?.split(",")
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean) ?? [],
  );

  // Sync state → URL. Debounced so typing in the search field doesn't spam
  // the address bar on every keystroke.
  useEffect(() => {
    const timer = setTimeout(() => {
      const params = new URLSearchParams();
      const trimmed = search.trim();
      if (trimmed) params.set("q", trimmed);
      if (statusFilter !== "all") params.set("status", statusFilter);
      if (kindFilter !== "all") params.set("kind", kindFilter);
      if (activeTags.length > 0) params.set("tags", activeTags.join(","));
      // "recent desc" is the default state — no URL params needed.
      if (sortKey !== "recent") params.set("sort", sortKey);
      const defaultDir: SortDir = sortKey === "recent" ? "desc" : "asc";
      if (sortDir !== defaultDir) params.set("dir", sortDir);
      const next = params.toString();
      // Skip the replace when the URL already matches — prevents an extra
      // navigation on mount and on echo from our own replace.
      if (next === searchParams.toString()) return;
      const url = next ? `${pathname}?${next}` : pathname;
      router.replace(url, { scroll: false });
    }, 200);
    return () => clearTimeout(timer);
  }, [
    search,
    statusFilter,
    kindFilter,
    activeTags,
    sortKey,
    sortDir,
    pathname,
    router,
    searchParams,
  ]);

  // Most used first. Only the first few are shown until you ask for the rest; one you have picked
  // is always in view, wherever it stands.
  const allTags = useMemo(() => {
    const uses = new Map<string, number>();
    for (const it of items) {
      for (const t of it.item.tags) uses.set(t, (uses.get(t) ?? 0) + 1);
    }
    return [...uses.keys()].sort(
      (a, b) => uses.get(b)! - uses.get(a)! || a.localeCompare(b),
    );
  }, [items]);
  const [allTagsShown, setAllTagsShown] = useState(false);
  const shownTags = allTagsShown
    ? allTags
    : allTags.filter((t, i) => i < TAGS_SHOWN || activeTags.includes(t));

  function toggleTag(tag: string) {
    setActiveTags((prev) =>
      prev.includes(tag) ? prev.filter((t) => t !== tag) : [...prev, tag],
    );
  }

  function onHeaderClick(key: SortKey) {
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      // Numeric columns default to descending (largest first); name defaults to ascending.
      setSortDir(NUMERIC_KEYS.includes(key) ? "desc" : "asc");
    }
  }

  const sorted = useMemo(() => {
    const term = search.trim().toLowerCase();
    const rows: Row[] = items
      .map((withVal, i) => ({
        withVal,
        conv: converted[i],
        position: positions[withVal.item.id] ?? null,
      }))
      .filter(({ withVal }) => {
        if (term && !withVal.item.name.toLowerCase().includes(term)) {
          return false;
        }
        if (statusFilter === "alerts") {
          const a = alertsOf(
            withVal.item,
            withVal.valuation,
            withVal.latestPrice,
          );
          if (!a.atTarget && !a.atFloor) return false;
        } else if (statusFilter === "old-price") {
          if (
            withVal.valuation.quantity <= 0 ||
            isValuedAtSale(withVal.item) ||
            !isStalePrice(withVal.latestPrice?.fetchedAt, new Date(nowMs))
          )
            return false;
        } else if (statusFilter !== "all") {
          const has = statusesOf(withVal.valuation);
          if (!has.includes(statusFilter)) return false;
        }
        if (
          kindFilter !== "all" &&
          productKind(withVal.item.name) !== kindFilter
        ) {
          return false;
        }
        if (activeTags.length > 0) {
          const itemTags = withVal.item.tags;
          // AND match: item must have every active tag.
          for (const t of activeTags) {
            if (!itemTags.includes(t)) return false;
          }
        }
        return true;
      });
    rows.sort((a, b) => compare(a, b, sortKey, sortDir, displayCurrency));
    return rows;
  }, [
    items,
    converted,
    positions,
    sortKey,
    sortDir,
    displayCurrency,
    search,
    statusFilter,
    kindFilter,
    activeTags,
    nowMs,
  ]);

  // How many items are of each kind (by name), for the kind filter.
  const kindCounts = useMemo(() => {
    const counts = new Map<ProductKind, number>();
    for (const { item } of items) {
      const k = productKind(item.name);
      counts.set(k, (counts.get(k) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  const totalCount = items.length;
  const shownCount = sorted.length;
  // What the items in view add up to, worked out the same way as the dashboard's totals.
  const summary = useMemo(
    () => summarizePortfolio(sorted.map((r) => r.conv)),
    [sorted],
  );

  // Draw a window of the matching items. Search, filters and sorting above still
  // cover every item; the window restarts when they change. Today's list fits in
  // one window, so this only matters as the list grows.
  const windowKey = [
    search,
    statusFilter,
    kindFilter,
    activeTags.join(","),
    sortKey,
    sortDir,
  ].join("\u0000");
  const [widen, setWiden] = useState({ key: windowKey, extra: 0 });
  const extra = widen.key === windowKey ? widen.extra : 0;
  const win = rowWindow(sorted.length, ITEMS_PAGE, extra);
  const drawn = sorted.slice(0, win.shown);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex items-center gap-3 flex-wrap">
        <TextInput
          type="search"
          placeholder="Search items..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          className="min-w-[260px] flex-1 sm:flex-initial"
        />
        <Select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
          aria-label="Status filter"
        >
          <option value="all">All statuses</option>
          <option value="in-stock">In stock only</option>
          <option value="on-the-way">On the way only</option>
          <option value="sold-out">Sold out only</option>
          <option value="empty">No transactions</option>
          <option value="alerts">At target or floor</option>
          <option value="old-price">Price over a week old</option>
        </Select>
        <Select
          value={kindFilter}
          onChange={(e) => setKindFilter(e.target.value as KindFilter)}
          aria-label="Kind filter"
          title="The kind of product, read from the item's name"
        >
          <option value="all">All kinds</option>
          {KIND_ORDER.filter((k) => (kindCounts.get(k) ?? 0) > 0).map((k) => (
            <option key={k} value={k}>
              {PRODUCT_KIND_LABELS[k]} ({kindCounts.get(k)})
            </option>
          ))}
        </Select>
        <div className="text-xs text-zinc-500 ml-auto">
          {shownCount === totalCount
            ? `${totalCount} items`
            : `${shownCount} of ${totalCount} items`}
        </div>
      </div>
      {allTags.length > 0 && (
        <div className="flex items-center gap-1.5 overflow-x-auto sm:flex-wrap sm:overflow-visible -mx-4 px-4 sm:mx-0 sm:px-0 pb-1 sm:pb-0">
          <span className="text-xs text-zinc-500 mr-1 shrink-0">Tags</span>
          {shownTags.map((tag) => {
            const active = activeTags.includes(tag);
            return (
              <button
                key={tag}
                type="button"
                onClick={() => toggleTag(tag)}
                className={`shrink-0 text-xs rounded-full px-3 py-1.5 sm:px-2.5 sm:py-1 border ${
                  active
                    ? "border-zinc-900 bg-zinc-900 text-white dark:border-accent dark:bg-accent dark:text-zinc-950"
                    : "border-zinc-300 dark:border-zinc-700 text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
                }`}
              >
                {tag}
              </button>
            );
          })}
          {allTags.length > TAGS_SHOWN && (
            <button
              type="button"
              aria-expanded={allTagsShown}
              onClick={() => setAllTagsShown((v) => !v)}
              className="shrink-0 text-xs text-zinc-500 hover:text-zinc-900 dark:hover:text-zinc-100 px-2 py-1.5 sm:py-0.5"
            >
              {allTagsShown
                ? "Fewer"
                : `+${allTags.length - shownTags.length} more`}
            </button>
          )}
          {activeTags.length > 0 && (
            <button
              type="button"
              onClick={() => setActiveTags([])}
              className="shrink-0 text-xs text-zinc-500 hover:underline px-2 py-1.5 sm:py-0.5"
            >
              clear
            </button>
          )}
        </div>
      )}
      <div className="flex items-center gap-2 sm:hidden">
        <Select
          value={sortKey}
          onChange={(e) => {
            const key = e.target.value as SortKey;
            setSortKey(key);
            setSortDir(NUMERIC_KEYS.includes(key) ? "desc" : "asc");
          }}
          aria-label="Sort by"
          className="flex-1"
        >
          {MOBILE_SORTS.map(([key, label]) => (
            <option key={key} value={key}>
              Sort: {label}
            </option>
          ))}
        </Select>
        <button
          type="button"
          onClick={() => setSortDir((d) => (d === "asc" ? "desc" : "asc"))}
          aria-label={sortDir === "asc" ? "Ascending" : "Descending"}
          className="h-10 w-10 shrink-0 rounded-lg border border-zinc-300 dark:border-zinc-700 text-sm"
        >
          {sortDir === "asc" ? "▲" : "▼"}
        </button>
      </div>
      <div className="hidden sm:block text-[11px] text-zinc-500">
        Sorted by{" "}
        <span className="font-medium text-zinc-700 dark:text-zinc-300">
          {sortKey === "recent"
            ? "most recently updated"
            : `${SORT_LABELS[sortKey].toLowerCase()}, ${sortWay(sortKey, sortDir)}`}
        </span>
        {sortKey !== "recent" && (
          <button
            type="button"
            onClick={() => {
              setSortKey("recent");
              setSortDir("desc");
            }}
            className="ml-2 text-zinc-500 hover:underline"
          >
            reset
          </button>
        )}
      </div>
      {sorted.length > 0 && (
        <ItemsSummary summary={summary} currency={displayCurrency} />
      )}
      <Card className="sm:hidden divide-y divide-zinc-200 dark:divide-zinc-800">
        {drawn.map(
          ({
            withVal: { item, valuation, latestPrice, oldestHeldAt },
            conv,
            position,
          }) => (
            <ItemCard
              key={item.id}
              item={item}
              oldestHeldAt={oldestHeldAt}
              position={position}
              valuation={valuation}
              latestPrice={latestPrice}
              conv={conv}
              displayCurrency={displayCurrency}
              nowMs={nowMs}
              onTag={toggleTag}
            />
          ),
        )}
        {sorted.length === 0 && (
          <div className="px-4 py-8 text-center text-sm text-zinc-500">
            No items match the current filters.
          </div>
        )}
      </Card>
      <Card className="hidden sm:block overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="border-b border-zinc-200 dark:border-zinc-800 text-xs uppercase tracking-wide text-zinc-500">
            <tr>
              <SortHeader
                col="name"
                label="Item"
                align="left"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
              <SortHeader
                col="status"
                label="Status"
                align="left"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
              <SortHeader
                col="held"
                label="Held"
                align="right"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
              <SortHeader
                col="market"
                label="Market"
                align="right"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
              <SortHeader
                col="worth"
                label="Worth"
                align="right"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
              <SortHeader
                col="unrealized"
                label="Unrealized"
                align="right"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
              <SortHeader
                col="stockValue"
                label="Cost"
                align="right"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
              <SortHeader
                col="avgCost"
                label="Avg cost"
                align="right"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
              <SortHeader
                col="range"
                label="In range"
                align="right"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
              <SortHeader
                col="age"
                label="Oldest"
                align="right"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
              <SortHeader
                col="realized"
                label="Realized"
                align="right"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
              <SortHeader
                col="total"
                label="Total profit"
                align="right"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
              <SortHeader
                col="sold"
                label="Sold"
                align="right"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
              <SortHeader
                col="totalSpent"
                label="Total spent"
                align="right"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
              <SortHeader
                col="pending"
                label="Pending"
                align="right"
                sortKey={sortKey}
                sortDir={sortDir}
                onClick={onHeaderClick}
              />
            </tr>
          </thead>
          <tbody className="divide-y divide-zinc-200 dark:divide-zinc-800">
            {drawn.map(
              ({
                withVal: { item, valuation, latestPrice, oldestHeldAt },
                conv,
                position,
              }) => (
                <tr
                  key={item.id}
                  className="hover:bg-zinc-50 dark:hover:bg-zinc-900/40"
                >
                  <td className="px-4 py-3 min-w-64">
                    <div className="flex items-center gap-3 min-w-0">
                      <ItemThumb imageUrl={item.imageUrl} name={item.name} />
                      <div className="min-w-0">
                        <ItemLink
                          itemId={item.id}
                          className="font-medium hover:underline"
                        >
                          {item.name}
                        </ItemLink>{" "}
                        <AlertFlags
                          item={item}
                          valuation={valuation}
                          latestPrice={latestPrice}
                        />
                        {(item.setCode || item.cardNumber) && (
                          <div className="text-xs text-zinc-500">
                            {[item.setCode, item.cardNumber]
                              .filter(Boolean)
                              .join(" • ")}
                          </div>
                        )}
                        {item.tags.length > 0 && (
                          <div className="mt-1.5 flex flex-wrap gap-1">
                            {item.tags.map((t) => (
                              <button
                                key={t}
                                type="button"
                                onClick={() => toggleTag(t)}
                                className="cursor-pointer"
                              >
                                <TagBadge tag={t} />
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="flex flex-col items-start gap-1 whitespace-nowrap">
                      {statusesOf(valuation).map((s) => (
                        <StatusBadge key={s} status={s} />
                      ))}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    {valuation.quantity}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <Money
                      amount={latestPrice?.priceCents ?? null}
                      currency={latestPrice?.currency ?? null}
                    />
                    <OldPrice
                      held={isValuedAtSale(item) ? 0 : valuation.quantity}
                      priceAt={latestPrice?.fetchedAt ?? null}
                      nowMs={nowMs}
                      problem={
                        activeProblem(
                          item.priceProblem,
                          item.priceProblemAt,
                          latestPrice?.fetchedAt,
                        )?.note ?? null
                      }
                    />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums font-medium">
                    <Money
                      amount={
                        valuation.quantity > 0 && conv.hasPrice
                          ? conv.marketValue
                          : null
                      }
                      currency={displayCurrency}
                    />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <Money
                      amount={valuation.quantity > 0 && latestPrice ? conv.unrealized : null}
                      currency={displayCurrency}
                      signed
                    />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <Money
                      amount={
                        valuation.quantity > 0 ? conv.inventoryCost : null
                      }
                      currency={displayCurrency}
                    />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <Money
                      amount={valuation.quantity > 0 ? valuation.avgCostCents : null}
                      currency={valuation.currency}
                    />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums whitespace-nowrap">
                    {position != null ? (
                      <span className="inline-flex items-center gap-2">
                        <RangeBar position={position} />
                        <span className="w-9 text-right text-xs text-zinc-500">
                          {Math.round(position * 100)}%
                        </span>
                      </span>
                    ) : (
                      <span className="text-zinc-400">—</span>
                    )}
                  </td>
                  <td
                    className="px-4 py-3 text-right tabular-nums text-zinc-500 whitespace-nowrap"
                    title={
                      oldestHeldAt
                        ? `The oldest unit still held was bought ${oldestHeldAt.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}`
                        : undefined
                    }
                  >
                    {oldestHeldAt
                      ? heldFor(ageDays(oldestHeldAt, new Date(nowMs)))
                      : "—"}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <Money
                      amount={conv.realized}
                      currency={displayCurrency}
                      signed
                    />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <Money
                      amount={
                        conv.realized + (latestPrice ? conv.unrealized : 0)
                      }
                      currency={displayCurrency}
                      signed
                    />
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-zinc-500">
                    {valuation.soldQuantity}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums">
                    <Money
                      amount={conv.totalSpent}
                      currency={displayCurrency}
                    />
                  </td>
                  <td
                    className={`px-4 py-3 text-right tabular-nums ${
                      valuation.pendingQuantity > 0
                        ? "text-amber-700 dark:text-amber-400 font-medium"
                        : "text-zinc-400"
                    }`}
                    title={
                      valuation.pendingQuantity > 0
                        ? "Buys paid for but not yet received"
                        : undefined
                    }
                  >
                    {valuation.pendingQuantity}
                  </td>
                </tr>
              ),
            )}
            {sorted.length === 0 && (
              <tr>
                <td
                  colSpan={15}
                  className="px-4 py-8 text-center text-sm text-zinc-500"
                >
                  No items match the current filters.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </Card>
      <ShowMore
        window={win}
        noun="items"
        pageSize={ITEMS_PAGE}
        onMore={() => setWiden({ key: windowKey, extra: extra + ITEMS_PAGE })}
        onAll={() => setWiden({ key: windowKey, extra: sorted.length })}
      />
    </div>
  );
}

const SORT_LABELS: Record<SortKey, string> = {
  recent: "Recently updated",
  name: "Name",
  worth: "Worth",
  stockValue: "Cost of stock",
  total: "Total profit",
  unrealized: "Unrealized",
  realized: "Realized",
  held: "Held",
  age: "Oldest stock",
  market: "Market price",
  range: "Position in range",
  avgCost: "Avg cost",
  totalSpent: "Total spent",
  status: "Status",
  sold: "Sold",
  pending: "Pending",
};
/** Offered in the phone's sort menu, where there are no column headings to press. */
const MOBILE_SORTS = Object.entries(SORT_LABELS) as [SortKey, string][];

const sortWay = (key: SortKey, dir: SortDir): string =>
  NUMERIC_KEYS.includes(key)
    ? dir === "desc"
      ? "highest first"
      : "lowest first"
    : dir === "asc"
      ? "A to Z"
      : "Z to A";

/**
 * Small flags for a held item whose market price has reached the sell target
 * or fallen to the price floor you set. Descriptive only.
 */
function alertsOf(
  item: ItemWithValuation["item"],
  valuation: ItemWithValuation["valuation"],
  latestPrice: ItemWithValuation["latestPrice"],
): { atTarget: boolean; atFloor: boolean } {
  if (valuation.quantity <= 0) return { atTarget: false, atFloor: false };
  const price = {
    priceCents: latestPrice?.priceCents ?? null,
    priceCurrency: latestPrice?.currency ?? null,
  };
  return {
    atTarget:
      sellTargetStanding({
        targetCents: item.sellTargetCents,
        targetCurrency: item.sellTargetCurrency,
        ...price,
      }).state === "reached",
    atFloor:
      floorStanding({
        floorCents: item.floorCents,
        floorCurrency: item.floorCurrency,
        ...price,
      }).state === "reached",
  };
}

function AlertFlags({
  item,
  valuation,
  latestPrice,
}: {
  item: ItemWithValuation["item"];
  valuation: ItemWithValuation["valuation"];
  latestPrice: ItemWithValuation["latestPrice"];
}) {
  const { atTarget, atFloor } = alertsOf(item, valuation, latestPrice);
  if (!atTarget && !atFloor) return null;
  return (
    <span className="inline-flex flex-wrap gap-1 align-middle">
      {atTarget && (
        <span
          title="The market price has reached the sell target you set"
          className="rounded px-1.5 py-0.5 text-[10px] font-medium bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-300"
        >
          At target
        </span>
      )}
      {atFloor && (
        <span
          title="The market price has fallen to the price floor you set"
          className="rounded px-1.5 py-0.5 text-[10px] font-medium bg-amber-100 text-amber-800 dark:bg-amber-900/40 dark:text-amber-300"
        >
          At floor
        </span>
      )}
    </span>
  );
}

/** One item as a phone-sized card: the numbers that matter, no sideways scroll. */
/**
 * How old a held item's price is, when it is a week old or more: a price that is never
 * refreshed is still counted at full value in every total, so its age is shown beside it.
 */
function OldPrice({
  held,
  priceAt,
  nowMs,
  problem,
}: {
  held: number;
  priceAt: Date | null;
  nowMs: number;
  /** Why the last refresh could not update this price, when it recorded one. */
  problem: string | null;
}) {
  const now = new Date(nowMs);
  if (held <= 0 || !isStalePrice(priceAt, now)) return null;
  const days = priceAgeDays(priceAt as Date, now);
  return (
    <span
      className="ml-1.5 text-[10px] font-medium text-amber-700 dark:text-amber-400"
      title={`This price is ${staleAgeText(days)}. It is still counted at full value in your totals.${problem ? ` Why it is not updating: ${problem}` : ""}`}
    >
      {staleAgeShort(days)}
    </span>
  );
}

function ItemCard({
  item,
  oldestHeldAt,
  position,
  valuation,
  latestPrice,
  conv,
  displayCurrency,
  nowMs,
  onTag,
}: {
  item: ItemWithValuation["item"];
  oldestHeldAt: ItemWithValuation["oldestHeldAt"];
  position: number | null;
  valuation: ItemWithValuation["valuation"];
  latestPrice: ItemWithValuation["latestPrice"];
  conv: ConvertedItemValues;
  displayCurrency: string;
  nowMs: number;
  onTag: (tag: string) => void;
}) {
  const total = conv.realized + (latestPrice ? conv.unrealized : 0);
  const sub = [item.setCode, item.cardNumber].filter(Boolean).join(" • ");
  return (
    <div className="p-3 flex gap-3">
      <ItemThumb imageUrl={item.imageUrl} name={item.name} size={48} />
      <div className="min-w-0 flex-1">
        <ItemLink
          itemId={item.id}
          className="font-medium leading-snug hover:underline block"
        >
          {item.name}
        </ItemLink>
        {sub && <div className="text-xs text-zinc-500">{sub}</div>}
        <div className="flex flex-wrap gap-1 mt-1.5">
          <AlertFlags
            item={item}
            valuation={valuation}
            latestPrice={latestPrice}
          />
          {statusesOf(valuation).map((s) => (
            <StatusBadge key={s} status={s} />
          ))}
          {item.tags.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => onTag(t)}
              className="cursor-pointer"
            >
              <TagBadge tag={t} />
            </button>
          ))}
        </div>
        <dl className="grid grid-cols-3 gap-x-2 gap-y-1.5 mt-2.5 text-xs">
          <CardStat label="Held">
            <span className="tabular-nums">{valuation.quantity}</span>
            {valuation.pendingQuantity > 0 && (
              <span className="text-amber-700 dark:text-amber-400">
                {" "}
                +{valuation.pendingQuantity}
              </span>
            )}
            {oldestHeldAt && (
              <span
                className="block text-[10px] font-normal text-zinc-500"
                title="How long the oldest unit still held has been held"
              >
                oldest {heldFor(ageDays(oldestHeldAt, new Date(nowMs)))}
              </span>
            )}
          </CardStat>
          <CardStat label="Market">
            <Money
              amount={latestPrice?.priceCents ?? null}
              currency={latestPrice?.currency ?? null}
            />
            <OldPrice
              held={isValuedAtSale(item) ? 0 : valuation.quantity}
              priceAt={latestPrice?.fetchedAt ?? null}
              nowMs={nowMs}
              problem={
                activeProblem(
                  item.priceProblem,
                  item.priceProblemAt,
                  latestPrice?.fetchedAt,
                )?.note ?? null
              }
            />
            {position != null && (
              <span
                className="block text-[10px] font-normal text-zinc-500"
                title="Where its price stands in its last 90 days, from the low (0%) to the high (100%)"
              >
                {Math.round(position * 100)}% of its range
              </span>
            )}
          </CardStat>
          <CardStat label="Worth">
            <Money
              amount={valuation.quantity > 0 && conv.hasPrice ? conv.marketValue : null}
              currency={displayCurrency}
            />
          </CardStat>
          <CardStat label="Cost">
            <Money
              amount={valuation.quantity > 0 ? conv.inventoryCost : null}
              currency={displayCurrency}
            />
          </CardStat>
          <CardStat label="Avg cost">
            <Money
              amount={valuation.quantity > 0 ? valuation.avgCostCents : null}
              currency={valuation.currency}
            />
          </CardStat>
          <CardStat label="Realized">
            <Money amount={conv.realized} currency={displayCurrency} signed />
          </CardStat>
          <CardStat label="Total" strong>
            <Money amount={total} currency={displayCurrency} signed />
          </CardStat>
        </dl>
      </div>
    </div>
  );
}

function CardStat({
  label,
  strong,
  children,
}: {
  label: string;
  strong?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="min-w-0">
      <dt className="text-[10px] uppercase tracking-wide text-zinc-500">
        {label}
      </dt>
      <dd className={`tabular-nums truncate ${strong ? "font-semibold" : ""}`}>
        {children}
      </dd>
    </div>
  );
}

function StatusBadge({ status }: { status: Status }) {
  const map: Record<Status, { label: string; className: string }> = {
    "in-stock": {
      label: "In stock",
      className:
        "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-300 dark:border-emerald-900",
    },
    "on-the-way": {
      label: "On the way",
      className:
        "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-300 dark:border-amber-900",
    },
    "sold-out": {
      label: "Sold out",
      className:
        "bg-zinc-100 text-zinc-600 border-zinc-200 dark:bg-zinc-800 dark:text-zinc-300 dark:border-zinc-700",
    },
    empty: {
      label: "No transactions",
      className:
        "bg-zinc-50 text-zinc-500 border-zinc-200 dark:bg-zinc-900 dark:text-zinc-400 dark:border-zinc-700",
    },
  };
  const { label, className } = map[status];
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium ${className}`}
    >
      {label}
    </span>
  );
}

function SortHeader({
  col,
  label,
  align,
  sortKey,
  sortDir,
  onClick,
}: {
  col: SortKey;
  label: string;
  align: "left" | "right";
  sortKey: SortKey;
  sortDir: SortDir;
  onClick: (col: SortKey) => void;
}) {
  const active = sortKey === col;
  const arrow = active ? (sortDir === "asc" ? "▲" : "▼") : "";
  return (
    <th
      className={`px-4 py-2 font-medium ${align === "right" ? "text-right" : "text-left"}`}
    >
      <button
        type="button"
        onClick={() => onClick(col)}
        className={`inline-flex items-center gap-1 hover:text-zinc-900 dark:hover:text-zinc-100 ${
          active ? "text-zinc-900 dark:text-zinc-100" : ""
        }`}
      >
        <span>{label}</span>
        {arrow && <span className="text-[10px]">{arrow}</span>}
      </button>
    </th>
  );
}

/** What the items in view add up to: stock, its value, and what has been made so far. */
function ItemsSummary({
  summary,
  currency,
}: {
  summary: ReturnType<typeof summarizePortfolio>;
  currency: string;
}) {
  const gainPct =
    summary.investedPriced > 0
      ? summary.unrealized / summary.investedPriced
      : null;
  const tone = (n: number) =>
    n > 0
      ? "text-emerald-700 dark:text-emerald-400"
      : n < 0
        ? "text-rose-700 dark:text-rose-400"
        : "";
  return (
    <div className="flex flex-wrap gap-x-5 gap-y-1 rounded-lg border border-zinc-200 dark:border-zinc-800 px-3 py-2 text-xs text-zinc-600 dark:text-zinc-300">
      <span>
        <span className="tabular-nums font-medium">
          {summary.itemsHeld.toLocaleString("en-US")}
        </span>{" "}
        {summary.itemsHeld === 1 ? "item" : "items"} held
      </span>
      <span>
        Cost <Money amount={summary.invested} currency={currency} />
      </span>
      <span>
        Worth <Money amount={summary.currentValue} currency={currency} />
        {summary.unpricedItemsHeld > 0 && (
          <span
            className="text-zinc-500"
            title={`${summary.unpricedItemsHeld} held without a market price: their cost is not counted in the value`}
          >
            {" "}
            ({summary.unpricedItemsHeld} unpriced)
          </span>
        )}
      </span>
      <span className={tone(summary.unrealized)}>
        Unrealized{" "}
        <Money amount={summary.unrealized} currency={currency} signed />
        {gainPct != null &&
          ` (${gainPct >= 0 ? "+" : "−"}${Math.abs(gainPct * 100).toFixed(1)}%)`}
      </span>
      <span className={tone(summary.realized)}>
        Realized <Money amount={summary.realized} currency={currency} signed />
      </span>
      <span className={`font-medium ${tone(summary.total)}`}>
        Total <Money amount={summary.total} currency={currency} signed />
      </span>
    </div>
  );
}
