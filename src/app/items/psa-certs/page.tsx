export const dynamic = "force-dynamic";

import Link from "next/link";
import { psaConfigured } from "@/lib/psa";
import { getCertCheckList } from "@/lib/server/psa_certs";
import { PsaCertList } from "./PsaCertList";

/**
 * Keep each slab's PSA certificate number on its item, and check the slab against
 * PSA's record of it: a wrong grade or card number is easy to type, and a slab linked
 * to SNKRDUNK is priced at the grade it is linked at.
 */
export default async function PsaCertsPage() {
  const rows = await getCertCheckList();
  return (
    <div className="flex flex-col gap-5 max-w-4xl">
      <div>
        <Link href="/items" className="text-sm text-zinc-500 hover:underline">
          ← Items
        </Link>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight">
          Check slabs against PSA
        </h1>
        <p className="text-xs text-zinc-500 mt-1 max-w-prose leading-relaxed">
          Type the certificate number from each slab&apos;s PSA label. The app asks
          PSA for its record and lists anything that disagrees with the item: a
          different grade, a different card number, or a SNKRDUNK link at the wrong
          grade. A wrong grade matters because a linked slab is priced at the grade
          it is linked at. Nothing changes until you save, and the name and SNKRDUNK
          grade are only changed if you tick them.
        </p>
      </div>
      {!psaConfigured() && (
        <div className="rounded-md border border-amber-300 dark:border-amber-800 bg-amber-50/60 dark:bg-amber-950/20 px-3 py-2 text-xs text-amber-900 dark:text-amber-200 max-w-prose">
          PSA checks are not set up: set <code>PSA_API_TOKEN</code> to the access token
          from your free PSA account (psacard.com/publicapi), then restart the app. You
          can still save certificate numbers without checking them.
        </div>
      )}
      <PsaCertList rows={rows} psaEnabled={psaConfigured()} />
    </div>
  );
}
