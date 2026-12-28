import Link from "next/link";
import { flip, type Dir } from "@/lib/calc/crypto_sort";

/** A column heading that sorts the table by that column (server-side, through the address). */
export function SortLink({
  label,
  sortKey,
  current,
  dir,
  defaultDir = "desc",
  align = "right",
}: {
  label: string;
  sortKey: string;
  current: string;
  dir: Dir;
  /** Which way the first click sorts (names read best A to Z, money biggest first). */
  defaultDir?: Dir;
  align?: "left" | "right";
}) {
  const active = current === sortKey;
  const next = active ? flip(dir) : defaultDir;
  return (
    <th
      className={`px-4 py-2 font-medium ${align === "left" ? "text-left" : ""}`}
      aria-sort={active ? (dir === "asc" ? "ascending" : "descending") : "none"}
    >
      <Link
        href={`?sort=${sortKey}&dir=${next}`}
        scroll={false}
        className={`hover:text-zinc-900 dark:hover:text-zinc-100 ${active ? "text-zinc-900 dark:text-zinc-100" : ""}`}
      >
        {label}
        {active && <span aria-hidden> {dir === "asc" ? "▲" : "▼"}</span>}
      </Link>
    </th>
  );
}
