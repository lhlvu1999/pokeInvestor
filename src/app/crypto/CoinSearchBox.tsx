"use client";

/** Search for any coin and open its research page. */

import { useRouter } from "next/navigation";
import { useState } from "react";
import type { CoinHit } from "@/lib/calc/coingecko";
import { CoinPicker } from "./CoinPicker";

export function CoinSearchBox() {
  const router = useRouter();
  const [chosen, setChosen] = useState<CoinHit | null>(null);
  return (
    <CoinPicker
      chosen={chosen}
      onChoose={(c) => {
        setChosen(c);
        if (c) router.push(`/crypto/coin/${c.id}`);
      }}
    />
  );
}
