"use client";

import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui";
import { useToast } from "@/components/Toast";
import {
  deleteCryptoTransaction,
  deleteCryptoWatch,
  refreshCryptoPricesNow,
} from "@/lib/server/crypto_actions";

export function RefreshCryptoButton() {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant="secondary"
      disabled={pending}
      onClick={() =>
        start(async () => {
          const res = await refreshCryptoPricesNow();
          if (!res.ok) {
            toast.show({ kind: "error", message: res.error });
            return;
          }
          const note = res.missing.length ? ` (${res.missing.length} had no price)` : "";
          toast.show({ kind: "success", message: `Updated ${res.updated} of ${res.asked} coins${note}` });
          router.refresh();
        })
      }
    >
      {pending ? "Updating…" : "Update prices"}
    </Button>
  );
}

export function DeleteCryptoRowButton({
  kind,
  id,
  label,
}: {
  kind: "transaction" | "watch";
  id: string;
  label: string;
}) {
  const router = useRouter();
  const toast = useToast();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      aria-label={`Delete ${label}`}
      className="text-xs text-zinc-400 hover:text-rose-600 disabled:opacity-50"
      onClick={() => {
        if (!window.confirm(`Delete ${label}?`)) return;
        start(async () => {
          const res =
            kind === "transaction" ? await deleteCryptoTransaction(id) : await deleteCryptoWatch(id);
          if (!res.ok) {
            toast.show({ kind: "error", message: res.error });
            return;
          }
          router.refresh();
        });
      }}
    >
      Delete
    </button>
  );
}
