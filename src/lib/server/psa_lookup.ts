/**
 * Look a certificate up at PSA and shape the answer for the screens that use it.
 * A plain module, not "use server": the actions that call it are the way in from a
 * browser (`psa_actions.ts`, `psa_check_actions.ts`). See `lib/psa.ts` for the request.
 */

import {
  certNote,
  parseCertNumber,
  psaCertUrl,
  searchTextFor,
  slabName,
  snkrdunkGradeFor,
  type PsaCert,
} from "@/lib/calc/psa";
import type { SnkrdunkGradeKey } from "@/lib/calc/snkrdunk";
import { PsaError, fetchCert, psaConfigured } from "@/lib/psa";
import type { ActionResult } from "./items";

export type CertDetails = {
  cert: PsaCert;
  /** The item name in the app's slab form: "slab psa 10 Charizard ex 201 JP". */
  name: string;
  /** Where the details came from, for the item's note. */
  note: string;
  /** The card's name and number, to search SNKRDUNK and the catalogue by. */
  searchText: string;
  /** The SNKRDUNK grade bucket for this slab; null when its grade has no number. */
  gradeKey: SnkrdunkGradeKey | null;
  certUrl: string;
};

export async function lookupCertDetails(
  input: string,
): Promise<ActionResult<CertDetails & { certNumber: string }>> {
  const certNumber = parseCertNumber(input);
  if (!certNumber) {
    return {
      ok: false,
      error:
        "Enter the certificate number printed on the PSA label (7 to 9 digits).",
    };
  }
  if (!psaConfigured()) {
    return {
      ok: false,
      error:
        "PSA lookups are not set up. Add your PSA access token as PSA_API_TOKEN (see the README).",
    };
  }
  let result;
  try {
    result = await fetchCert(certNumber);
  } catch (err) {
    if (err instanceof PsaError) return { ok: false, error: err.message };
    throw err;
  }
  if (!result.ok) return { ok: false, error: result.message };
  const cert = result.cert;
  return {
    ok: true,
    data: {
      certNumber,
      cert,
      name: slabName(cert),
      note: certNote(cert),
      searchText: searchTextFor(cert),
      gradeKey: snkrdunkGradeFor(cert),
      certUrl: psaCertUrl(cert.certNumber),
    },
  };
}
