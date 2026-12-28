"use server";

/**
 * Look up a graded card at PSA by its certificate number, to start a new slab item
 * from. Read-only: nothing is saved, and the access token never leaves the server.
 * See `lib/psa.ts` (the request) and `lib/calc/psa.ts` (what is read from the answer).
 */

import { eq } from "drizzle-orm";
import { db } from "@/db/client";
import { items } from "@/db/schema";
import type { ActionResult } from "./items";
import { lookupCertDetails, type CertDetails } from "./psa_lookup";

export type PsaLookupData = CertDetails & {
  /** An item that already carries this certificate number, if any. */
  existing: { id: string; name: string } | null;
};

export async function lookupPsaCert(
  input: string,
): Promise<ActionResult<PsaLookupData>> {
  const found = await lookupCertDetails(input);
  if (!found.ok) return found;

  const { certNumber, ...details } = found.data;
  const [existing] = await db
    .select({ id: items.id, name: items.name })
    .from(items)
    .where(eq(items.psaCert, certNumber))
    .limit(1);
  return { ok: true, data: { ...details, existing: existing ?? null } };
}
