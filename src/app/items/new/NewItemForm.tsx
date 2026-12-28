"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import Link from "next/link";
import { createItem } from "@/lib/server/items";
import { lookupPsaCert, type PsaLookupData } from "@/lib/server/psa_actions";
import { DEFAULT_SNKRDUNK_GRADE } from "@/lib/calc/snkrdunk";
import { populationOf, populationText } from "@/lib/calc/psa_pop";
import { SnkrdunkCardPicker } from "@/components/SnkrdunkCardPicker";
import type { CatalogHit } from "@/lib/server/catalog_search";
import { useCatalogueSearch } from "@/components/useCatalogueSearch";
import { CatalogueHitLabel } from "@/components/CatalogueHitLabel";
import { useToast } from "@/components/Toast";
import { Button, ButtonLink, Card, Field, Textarea, TextInput } from "@/components/ui";

export function NewItemForm({
  returnTo,
  psaEnabled,
}: {
  returnTo: string | null;
  /** Whether a PSA access token is set, so a slab can be looked up by cert number. */
  psaEnabled: boolean;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const toast = useToast();

  // The catalogue entry this item is tied to, so it counts in its set's analytics.
  const [name, setName] = useState("");
  const [setCode, setSetCode] = useState("");
  const [cardNumber, setCardNumber] = useState("");
  const [imageUrl, setImageUrl] = useState("");
  const [note, setNote] = useState("");
  const [chosen, setChosen] = useState<CatalogHit | null>(null);
  const [unlinked, setUnlinked] = useState(false);

  // A slab filled in from its PSA certificate: what PSA said (`found`), and the one the
  // person applied to the form (`applied`), which the item is saved with.
  const [certInput, setCertInput] = useState("");
  const [found, setFound] = useState<PsaLookupData | null>(null);
  const [applied, setApplied] = useState<PsaLookupData | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [looking, startLookup] = useTransition();
  const [snkLink, setSnkLink] = useState("");
  const [snkGrade, setSnkGrade] = useState<string>(DEFAULT_SNKRDUNK_GRADE);

  // A slab is found in the catalogue by its card name and number, not by "slab psa 10 …".
  const hits = useCatalogueSearch(
    applied ? applied.searchText : name,
    !chosen && !unlinked,
  );

  function lookUp() {
    setLookupError(null);
    setFound(null);
    startLookup(async () => {
      const res = await lookupPsaCert(certInput);
      if (!res.ok) {
        setLookupError(res.error);
        return;
      }
      setFound(res.data);
    });
  }

  // Applying is an explicit click, so it replaces the name and number; the note is added to.
  function applyFound(data: PsaLookupData) {
    setApplied(data);
    setName(data.name);
    setCardNumber(data.cert.cardNumber ?? "");
    setNote((n) =>
      n.includes(data.note) ? n : n.trim() ? `${n.trim()}\n${data.note}` : data.note,
    );
    setSnkLink("");
    setSnkGrade(data.gradeKey ?? DEFAULT_SNKRDUNK_GRADE);
    setChosen(null);
    setUnlinked(false);
  }

  function choose(hit: CatalogHit) {
    setChosen(hit);
    // Fill only what is empty, so nothing the person typed is overwritten.
    if (!name.trim()) setName(hit.name);
    if (!setCode.trim() && hit.setAbbreviation) setSetCode(hit.setAbbreviation);
    if (!cardNumber.trim() && hit.cardNumber) setCardNumber(hit.cardNumber);
    if (!imageUrl.trim() && hit.imageUrl) setImageUrl(hit.imageUrl);
  }

  function onSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const res = await createItem({
        name: String(formData.get("name") ?? ""),
        setCode: String(formData.get("setCode") ?? ""),
        cardNumber: String(formData.get("cardNumber") ?? ""),
        imageUrl: String(formData.get("imageUrl") ?? ""),
        sourceUrl: String(formData.get("sourceUrl") ?? ""),
        pricechartingId: String(formData.get("pricechartingId") ?? ""),
        note: String(formData.get("note") ?? ""),
        psaCert: applied?.cert.certNumber,
        psaPopulation: applied ? populationOf(applied.cert) : undefined,
        tags: applied ? ["slab"] : undefined,
        snkrdunk: snkLink.trim() !== "" ? { ref: snkLink, grade: snkGrade } : undefined,
        catalogProductId: chosen?.productId,
        autoLink: !chosen && !unlinked,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      const link = res.data.link;
      toast.show({
        kind: "success",
        message: link
          ? `Created "${res.data.name}" and linked it to ${link.productName} (${link.setName}).`
          : `Created "${res.data.name}". It isn't linked to the catalogue yet.`,
      });
      const dest = returnTo
        ? `${returnTo}${returnTo.includes("?") ? "&" : "?"}itemId=${res.data.id}`
        : `/items/${res.data.id}`;
      router.push(dest);
      router.refresh();
    });
  }

  return (
    <Card className="p-5">
      <form action={onSubmit} className="flex flex-col gap-4">
        <div className="flex flex-col gap-2 rounded-md border border-zinc-200 dark:border-zinc-800 p-3">
          <div className="text-sm font-medium">Graded slab?</div>
          {psaEnabled ? (
            <>
              <p className="text-xs text-zinc-500">
                Type the certificate number from the PSA label and the card, its grade and
                year are filled in for you.
              </p>
              <div className="flex gap-2">
                <TextInput
                  value={certInput}
                  onChange={(e) => setCertInput(e.target.value)}
                  onKeyDown={(e) => {
                    // Enter looks the number up; it must not save the whole form.
                    if (e.key === "Enter") {
                      e.preventDefault();
                      if (certInput.trim() !== "" && !looking) lookUp();
                    }
                  }}
                  inputMode="numeric"
                  placeholder="Certificate number"
                  aria-label="PSA certificate number"
                  className="flex-1 min-w-0"
                />
                <Button
                  type="button"
                  variant="secondary"
                  disabled={looking || certInput.trim() === ""}
                  onClick={lookUp}
                >
                  {looking ? "Looking up…" : "Look up"}
                </Button>
              </div>
              {lookupError && (
                <div className="text-xs text-rose-600 dark:text-rose-400">
                  {lookupError}
                </div>
              )}
              {found && (
                <div className="rounded border border-zinc-200 dark:border-zinc-800 bg-zinc-50 dark:bg-zinc-900/40 p-2.5 text-sm flex flex-col gap-1.5">
                  <div className="font-medium">
                    {found.cert.cardGrade ?? found.cert.gradeDescription ?? "Graded"}
                    {found.cert.year ? ` · ${found.cert.year}` : ""}
                  </div>
                  <div>
                    {found.cert.subject ?? "(no subject)"}
                    {found.cert.cardNumber ? ` #${found.cert.cardNumber}` : ""}
                    {found.cert.variety ? ` — ${found.cert.variety}` : ""}
                  </div>
                  {found.cert.brand && (
                    <div className="text-xs text-zinc-500">{found.cert.brand}</div>
                  )}
                  {populationOf(found.cert) && (
                    <div className="text-xs text-zinc-500">
                      Population: {populationText(populationOf(found.cert)!)}. It is
                      kept on the item when you save.
                    </div>
                  )}
                  {found.existing && (
                    <div className="text-xs text-amber-700 dark:text-amber-400">
                      This certificate is already on{" "}
                      <Link
                        href={`/items/${found.existing.id}`}
                        className="underline hover:no-underline"
                      >
                        {found.existing.name}
                      </Link>
                      . If it is the same slab, buy or sell on that item instead.
                    </div>
                  )}
                  <div className="flex items-center gap-3">
                    <Button type="button" onClick={() => applyFound(found)}>
                      Use these details
                    </Button>
                    <a
                      href={found.certUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs text-zinc-500 hover:underline"
                    >
                      PSA page ↗
                    </a>
                  </div>
                </div>
              )}
            </>
          ) : (
            <p className="text-xs text-zinc-500">
              To fill a slab in from its PSA certificate number, set{" "}
              <code>PSA_API_TOKEN</code> to the access token from your free PSA account
              (psacard.com/publicapi), then restart the app. See the README.
            </p>
          )}
        </div>
        <Field label="Name" htmlFor="name" hint="e.g. Charizard 4/102 Base Set">
          <TextInput
            id="name"
            name="name"
            required
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        {chosen ? (
          <div className="flex items-center justify-between gap-3 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 px-3 py-2 text-sm">
            <span className="min-w-0">
              <span className="block text-[11px] text-emerald-700 dark:text-emerald-400">
                Linked to the catalogue
              </span>
              <CatalogueHitLabel hit={chosen} />
            </span>
            <button
              type="button"
              className="shrink-0 text-xs text-sky-700 dark:text-sky-400 hover:underline"
              onClick={() => {
                setChosen(null);
                setUnlinked(true);
              }}
            >
              Remove link
            </button>
          </div>
        ) : hits.length > 0 ? (
          <div className="flex flex-col gap-1 -mt-2">
            <div className="text-xs text-zinc-500">
              In the catalogue — pick one to link this item to its set:
            </div>
            <ul className="rounded-md border border-zinc-200 dark:border-zinc-800 divide-y divide-zinc-200 dark:divide-zinc-800 text-sm">
              {hits.map((h) => (
                <li key={h.productId}>
                  <button
                    type="button"
                    onClick={() => choose(h)}
                    className="w-full px-3 py-2 hover:bg-zinc-50 dark:hover:bg-zinc-900"
                  >
                    <CatalogueHitLabel hit={h} />
                  </button>
                </li>
              ))}
            </ul>
            <button
              type="button"
              className="self-start text-xs text-zinc-500 hover:underline"
              onClick={() => setUnlinked(true)}
            >
              None of these
            </button>
          </div>
        ) : null}
        <div className="grid grid-cols-2 gap-4">
          <Field label="Set code" htmlFor="setCode">
            <TextInput
              id="setCode"
              name="setCode"
              placeholder="BASE1"
              value={setCode}
              onChange={(e) => setSetCode(e.target.value)}
            />
          </Field>
          <Field label="Card number" htmlFor="cardNumber">
            <TextInput
              id="cardNumber"
              name="cardNumber"
              placeholder="4/102"
              value={cardNumber}
              onChange={(e) => setCardNumber(e.target.value)}
            />
          </Field>
        </div>
        <Field label="Image URL" htmlFor="imageUrl">
          <TextInput
            id="imageUrl"
            name="imageUrl"
            type="url"
            placeholder="https://..."
            value={imageUrl}
            onChange={(e) => setImageUrl(e.target.value)}
          />
        </Field>
        <Field
          label="Reference URL"
          htmlFor="sourceUrl"
          hint="e.g. TCGPlayer product page — shown as a one-click link on the item"
        >
          <TextInput
            id="sourceUrl"
            name="sourceUrl"
            type="url"
            placeholder="https://www.tcgplayer.com/product/..."
          />
        </Field>
        <Field
          label="PriceCharting product ID"
          htmlFor="pricechartingId"
          hint="Numeric ID from a PriceCharting product page — enables 'Refresh price' on this item"
        >
          <TextInput
            id="pricechartingId"
            name="pricechartingId"
            placeholder="e.g. 123456"
          />
        </Field>
        {applied && (
          <div className="flex flex-col gap-2 rounded-md border border-zinc-200 dark:border-zinc-800 p-3">
            <div className="text-sm font-medium">SNKRDUNK card</div>
            <p className="text-xs text-zinc-500">
              Pick the matching card to price this slab from its lowest ask. Check the
              title and number; you can also paste the page address or skip this.
            </p>
            <SnkrdunkCardPicker
              link={snkLink}
              onLink={setSnkLink}
              grade={snkGrade}
              onGrade={setSnkGrade}
              searchText={applied.searchText}
              autoSearch
              label="this slab"
            />
          </div>
        )}
        <Field label="Note" htmlFor="note">
          <Textarea
            id="note"
            name="note"
            rows={3}
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </Field>

        {error && (
          <div className="text-sm text-rose-600 dark:text-rose-400">
            {error}
          </div>
        )}

        <div className="flex items-center gap-2 justify-end">
          <ButtonLink href="/items" variant="secondary">
            Cancel
          </ButtonLink>
          <Button type="submit" disabled={pending}>
            {pending ? "Saving..." : "Save item"}
          </Button>
        </div>
      </form>
    </Card>
  );
}
