"use client";

/**
 * "Refresh: Off / 1m / 5m / 15m" for the crypto pages. The choice is remembered in this
 * browser and shared by the pages that show it. While the tab is hidden nothing is read;
 * coming back after the interval has passed refreshes at once.
 *
 * `savePrices`: also read new prices from CoinGecko and save them (the portfolio's numbers
 * come from saved prices). The market list reads CoinGecko itself, so it only reloads.
 * Never faster than one minute: CoinGecko's free allowance is small.
 */

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { refreshCryptoPricesNow } from "@/lib/server/crypto_actions";

const OPTIONS = [
  { label: "Off", ms: 0 },
  { label: "1m", ms: 60_000 },
  { label: "5m", ms: 300_000 },
  { label: "15m", ms: 900_000 },
] as const;
const KEY = "crypto.refresh_ms";

export function AutoRefresh({ savePrices }: { savePrices: boolean }) {
  const router = useRouter();
  const [ms, setMs] = useState<number>(0);
  const [ready, setReady] = useState(false);
  const [lastAt, setLastAt] = useState<Date | null>(null);
  const [error, setError] = useState<string | null>(null);
  const busy = useRef(false);
  const last = useRef(0);

  // Read the saved choice after the first render, so the server and browser agree on it.
  useEffect(() => {
    const saved = Number(window.localStorage.getItem(KEY));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- localStorage is only readable in the browser
    if (OPTIONS.some((o) => o.ms === saved)) setMs(saved);
    setReady(true);
  }, []);

  const tick = useCallback(async () => {
    if (busy.current) return;
    busy.current = true;
    try {
      if (savePrices) {
        const res = await refreshCryptoPricesNow();
        setError(res.ok ? null : res.error);
      }
      router.refresh();
      last.current = Date.now();
      setLastAt(new Date());
    } finally {
      busy.current = false;
    }
  }, [router, savePrices]);

  useEffect(() => {
    if (!ms) return;
    last.current = Date.now(); // counting starts when a rate is chosen
    const id = window.setInterval(() => {
      if (!document.hidden) void tick();
    }, ms);
    const onVisible = () => {
      if (!document.hidden && Date.now() - last.current >= ms) void tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [ms, tick]);

  function choose(next: number) {
    setMs(next);
    window.localStorage.setItem(KEY, String(next));
  }

  return (
    <div className="flex items-center gap-2 text-xs text-zinc-500" aria-live="polite">
      <span>Auto-refresh</span>
      <div className="flex gap-0.5" role="group" aria-label="Auto-refresh interval">
        {OPTIONS.map((o) => (
          <button
            key={o.label}
            type="button"
            disabled={!ready}
            aria-pressed={ready && o.ms === ms}
            onClick={() => choose(o.ms)}
            className={`px-2 py-1 rounded-md font-medium transition-colors ${
              ready && o.ms === ms
                ? "bg-zinc-900 text-white dark:bg-accent dark:text-zinc-950"
                : "text-zinc-600 dark:text-zinc-300 hover:bg-zinc-100 dark:hover:bg-zinc-800"
            }`}
          >
            {o.label}
          </button>
        ))}
      </div>
      {error ? (
        <span className="text-rose-600 dark:text-rose-400">{error}</span>
      ) : (
        ms > 0 && lastAt && <span className="tabular-nums">updated {lastAt.toLocaleTimeString()}</span>
      )}
    </div>
  );
}
