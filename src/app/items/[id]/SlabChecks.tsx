/**
 * Checks on a slab linked to SNKRDUNK, on its own page: does the linked card look like
 * this slab, and how does the Japan price compare with the US one. A server component:
 * it only shows what is already stored. The one control, looking the US price up, is the
 * same button the Japan vs US page uses.
 */

import Link from "next/link";
import { RowLookup } from "@/app/analytics/jp-us/UsLookup";
import {
  gapSentence,
  gapText,
  STATUS_TEXT,
  type GapRow,
} from "@/lib/calc/jp_us_gap";
import { auditLink } from "@/lib/calc/snkrdunk_audit";
import { formatAmount } from "@/lib/currency";
import { GradeLadder } from "./GradeLadder";

function ago(d: Date, now: Date): string {
  const hours = Math.floor((now.getTime() - d.getTime()) / 3_600_000);
  if (hours < 1) return "just now";
  if (hours < 48) return `${hours}h ago`;
  return `${Math.floor(hours / 24)}d ago`;
}

const VERDICT = {
  ok: { text: "Looks like the right card", style: "text-emerald-700 dark:text-emerald-400" },
  check: { text: "Worth a look", style: "text-amber-700 dark:text-amber-400" },
  mismatch: { text: "Looks like the wrong card", style: "text-rose-600 dark:text-rose-400" },
} as const;

export function SlabChecks({
  itemId,
  name,
  cardNumber,
  snkrdunkId,
  title,
  gap,
  now,
}: {
  itemId: string;
  name: string;
  cardNumber: string | null;
  snkrdunkId: string;
  /** The linked card's title as last read; null when not read yet. */
  title: string | null;
  /** The Japan and US prices side by side; null when this item has no such row. */
  gap: GapRow | null;
  now: Date;
}) {
  const audit = auditLink({ name, cardNumber, title });
  const verdict = audit.status === "no_title" ? null : VERDICT[audit.status];

  return (
    <div className="flex flex-col gap-2.5">
      <div className="text-xs font-medium">Slab checks</div>

      <div className="text-[11px] leading-relaxed">
        <div className="text-zinc-500">
          SNKRDUNK card:{" "}
          {title ? (
            <>
              <span className="text-zinc-700 dark:text-zinc-300">{title}</span>{" "}
              <a
                href={`https://snkrdunk.com/en/trading-cards/${snkrdunkId}`}
                target="_blank"
                rel="noreferrer"
                className="hover:underline"
              >
                open ↗
              </a>
            </>
          ) : (
            "not read yet (a refresh from SNKRDUNK reads it)"
          )}
        </div>
        {verdict && (
          <div className={verdict.style}>
            {verdict.text}
            {audit.findings.map((f, i) => (
              <span key={i} className="block text-zinc-600 dark:text-zinc-400">
                {f.message}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="text-[11px] leading-relaxed">
        <div className="flex items-baseline gap-2 flex-wrap">
          <span className="text-zinc-500">Japan vs US:</span>
          {gap?.us ? (
            <>
              <span className="tabular-nums">
                {gap.jp ? `Japan ${formatAmount(gap.jp.cents, gap.jp.currency)}` : "no Japan ask"}
                {" · "}US {formatAmount(gap.us.cents, gap.us.currency)}
                <span className="text-zinc-500"> ({ago(gap.us.at, now)}, {gap.us.confidence} match)</span>
              </span>
              {gap.gap != null ? (
                <span
                  className={`font-medium tabular-nums ${gap.status === "compared" ? "" : "text-zinc-400"}`}
                >
                  {gapText(gap.gap)}{" "}
                  <span className="font-normal text-zinc-500">{gapSentence(gap.gap)}</span>
                </span>
              ) : (
                <span className="text-zinc-500">{STATUS_TEXT[gap.status]}</span>
              )}
            </>
          ) : (
            <span className="text-zinc-500">no US price yet</span>
          )}
          <RowLookup id={itemId} kind="item" name={name} />
        </div>
        {gap?.status === "weak" && (
          <div className="text-amber-700 dark:text-amber-400">
            The eBay match is weak, so this gap is not counted on the{" "}
            <Link href="/analytics/jp-us" className="underline hover:no-underline">
              Japan vs US page
            </Link>
            .
          </div>
        )}
        <div className="text-zinc-500">
          Both are asking prices before shipping, duty and fees: where to look, not what a
          trade would earn.
        </div>
      </div>

      <GradeLadder itemId={itemId} />
    </div>
  );
}
