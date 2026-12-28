import { NextResponse, type NextRequest } from "next/server";
import { pairFor } from "@/lib/calc/binance";
import { parseSimParams, type SimQuery } from "@/lib/calc/crypto_sim";
import { STRATEGY_KEYS, type StrategyKey } from "@/lib/calc/crypto_strategies";
import { runSimulation } from "@/lib/server/crypto_sim";

export const dynamic = "force-dynamic";

const csv = (v: string | number | null | undefined): string => {
  if (v == null) return "";
  const s = String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/**
 * GET /api/crypto/simulate/trades?coin=…&amount=…&horizon=…&fee=…&strategy=dca[&freq=…]
 * Every trade of one simulated way of buying, as CSV, so the numbers can be checked in a spreadsheet.
 * Takes the same settings as the Simulator page, plus `strategy` (lump, dca, value, dip or trend).
 */
export async function GET(req: NextRequest) {
  const q = req.nextUrl.searchParams;
  const raw: SimQuery = {};
  for (const key of ["coin", "amount", "horizon", "fee", "freq", "spread", "upfront", "dip", "tranches", "btc", "f"] as const) {
    const v = q.get(key);
    if (v != null) raw[key] = v;
  }
  const kind = q.get("strategy") ?? "";
  if (!(STRATEGY_KEYS as string[]).includes(kind)) {
    return NextResponse.json({ error: "Unknown strategy." }, { status: 400 });
  }
  // Run only the asked-for way of buying, on the coin alone.
  raw.s = kind;
  raw.btc = "0";
  raw.f = "1";
  const params = parseSimParams(raw, (id) => pairFor(id) != null);
  const r = await runSimulation(params);
  if (!r.ok) return NextResponse.json({ error: r.error }, { status: 502 });
  const run = r.coin.runs.find((x) => x.spec.kind === (kind as StrategyKey))?.result;
  if (!run) return NextResponse.json({ error: "Not enough history for that period." }, { status: 404 });

  let putIn = 0;
  let coins = 0;
  const lines = run.trades.map((t) => {
    if (t.kind === "buy") {
      putIn += t.own;
      coins += t.coins;
    } else coins -= t.coins;
    return [
      new Date(t.t).toISOString().slice(0, 10),
      t.kind,
      t.price.toFixed(8),
      t.dollars.toFixed(2),
      t.coins.toFixed(8),
      t.fee.toFixed(2),
      putIn.toFixed(2),
      Math.max(0, coins).toFixed(8),
    ].map(csv).join(",");
  });
  const body = ["date,action,price_usd,dollars,coins,fee_usd,own_money_put_in_so_far_usd,coins_held_after", ...lines].join("\n") + "\n";
  const name = `${params.coin}-${kind}-trades.csv`;
  return new NextResponse(body, {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  });
}
