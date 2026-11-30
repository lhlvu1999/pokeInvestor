export const dynamic = "force-dynamic";

import Link from "next/link";
import { getSnkrdunkLinkList } from "@/lib/server/snkrdunk_links";
import { SnkrdunkLinkList } from "./SnkrdunkLinkList";

/**
 * Link each graded slab to its SNKRDUNK card page, so it is priced from SNKRDUNK's
 * lowest ask for its grade (TCGplayer or eBay only when SNKRDUNK has no price).
 * Matches are suggested from its search; nothing is linked until you confirm.
 */
export default async function SnkrdunkLinksPage() {
  const rows = await getSnkrdunkLinkList();
  return (
    <div className="flex flex-col gap-5 max-w-4xl">
      <div>
        <Link href="/items" className="text-sm text-zinc-500 hover:underline">
          ← Items
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          Link slabs to SNKRDUNK
        </h1>
        <p className="text-xs text-zinc-500 mt-1 max-w-prose leading-relaxed">
          Find the card on SNKRDUNK, copy its page address, and paste it next to
          the slab. The grade is pre-selected from the name. A linked slab is
          priced from SNKRDUNK&apos;s <strong>lowest asking price</strong> for
          its grade (not a sold price). If SNKRDUNK has no price for it, TCGplayer
          or eBay is used instead. Check the card title shown after saving to
          make sure it is the right card.
        </p>
      </div>
      <SnkrdunkLinkList rows={rows} />
    </div>
  );
}
