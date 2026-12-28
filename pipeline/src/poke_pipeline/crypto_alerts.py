"""Daily crypto price-target alerts.

A crypto watch says "tell me when this coin is at or below (or above) $X". The web
app keeps each coin's latest US-dollar price (read from CoinGecko by its scheduled
refresh); this module compares them and posts one webhook message listing every watch
that has reached its target.

Same rules as the watchlist alerts, chosen to be quiet rather than chatty:

- **Alert once per crossing.** ``alerted_at`` records that an alert went out. While the
  price stays on the target side, later runs say nothing. When it leaves that side the
  flag is cleared ("re-armed"), so the next crossing alerts again.
- **A webhook failure loses nothing.** Watches are marked alerted only after the POST
  succeeded, so a failed run is retried by the next one.
- **Only recent prices.** A price the web app has not been able to refresh for
  ``PRICE_MAX_AGE_HOURS`` says nothing about today, so that watch is left alone (neither
  alerted nor re-armed) until it is read again.

Same webhook as the other alerts (``ALERT_WEBHOOK_URL``).
"""

from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

from psycopg import Connection

from poke_pipeline import webhook_batches as wb
from poke_pipeline.config import load_settings
from poke_pipeline.db import connection
from poke_pipeline.webhook import post_text

log = logging.getLogger(__name__)

# The web app refreshes prices daily: allow a day plus slack for a late run, but do not
# judge a watch by a price that is days old.
PRICE_MAX_AGE_HOURS = 36


@dataclass(frozen=True)
class Candidate:
    id: str
    symbol: str
    name: str
    direction: str
    """'below' or 'above'."""
    target_usd: float
    price_usd: float
    alerted: bool


@dataclass(frozen=True)
class Decision:
    to_alert: tuple[Candidate, ...]
    to_rearm: tuple[Candidate, ...]


@dataclass(frozen=True)
class Result:
    checked: int
    alerted: int
    rearmed: int
    posted: bool


def reached(c: Candidate) -> bool:
    return c.price_usd <= c.target_usd if c.direction == "below" else c.price_usd >= c.target_usd


def decide(candidates: list[Candidate]) -> Decision:
    """Pure rule: which watches to alert on, and which to re-arm."""
    to_alert: list[Candidate] = []
    to_rearm: list[Candidate] = []
    for c in candidates:
        if c.direction not in ("below", "above"):
            continue
        hit = reached(c)
        if hit and not c.alerted:
            to_alert.append(c)
        elif not hit and c.alerted:
            to_rearm.append(c)
    return Decision(tuple(to_alert), tuple(to_rearm))


def format_usd(usd: float) -> str:
    """A dollar price with enough digits for small coins: $64,210.50, $0.4821, $0.00001234."""
    a = abs(usd)
    digits = 2 if a >= 1 else 4 if a >= 0.01 else 6 if a >= 0.0001 else 8
    s = f"{usd:,.{digits}f}"
    # Keep at least two decimals, drop the rest of the trailing zeros.
    whole, _, frac = s.partition(".")
    frac = frac.rstrip("0").ljust(2, "0")
    return f"${whole}.{frac}"


def _line(c: Candidate) -> str:
    word = "at or below" if c.direction == "below" else "at or above"
    return (
        f"• *{wb.trim_name(c.name)}* ({c.symbol}) — now {format_usd(c.price_usd)}, "
        f"{word} your target of {format_usd(c.target_usd)}"
    )


def build_message(alerts: tuple[Candidate, ...]) -> str:
    n = len(alerts)
    noun = "coin has" if n == 1 else "coins have"
    lines = [f"🪙 *Crypto: {n} {noun} reached your price target*", ""]
    lines.extend(_line(c) for c in alerts)
    return "\n".join(lines)


def fetch_candidates(conn: Connection[Any]) -> list[Candidate]:
    """Every watch whose coin has a recent price."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
              w.id::text AS id,
              a.symbol,
              a.name,
              w.direction,
              w.target_usd AS target,
              a.price_usd AS price,
              (w.alerted_at IS NOT NULL) AS alerted
            FROM crypto_watches w
            JOIN crypto_assets a ON a.id = w.asset_id
            WHERE a.price_usd IS NOT NULL
              AND a.price_at >= now() - make_interval(hours => %s)
            ORDER BY a.name, w.target_usd
            """,
            (PRICE_MAX_AGE_HOURS,),
        )
        rows = cur.fetchall()
    return [
        Candidate(
            id=r["id"],
            symbol=r["symbol"],
            name=r["name"],
            direction=r["direction"],
            target_usd=float(r["target"]),
            price_usd=float(r["price"]),
            alerted=bool(r["alerted"]),
        )
        for r in rows
    ]


def _set_alerted(conn: Connection[Any], ids: list[str], alerted: bool) -> None:
    if not ids:
        return
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE crypto_watches
            SET alerted_at = CASE WHEN %s THEN now() ELSE NULL END
            WHERE id = ANY(%s::uuid[])
            """,
            (alerted, ids),
        )


def _post(webhook_url: str, text: str) -> bool:
    return post_text(webhook_url, text, who="crypto-alerts")


def run(*, dry_run: bool = False, webhook_url: str | None = None) -> Result:
    """Check every crypto watch and alert on new crossings.

    `dry_run` prints what would be sent and changes nothing: no POST, no writes.
    """
    url = webhook_url if webhook_url is not None else load_settings().alert_webhook_url

    with connection() as conn:
        candidates = fetch_candidates(conn)
        decision = decide(candidates)
        groups = wb.split_alerts(decision.to_alert, build_message)

        if dry_run:
            log.info("crypto-alerts: dry run — nothing sent or written")
            print("\n\n".join(build_message(g) for g in groups) if groups else "(no new alerts)")
            if decision.to_rearm:
                print(f"(would re-arm {len(decision.to_rearm)} watch(es))")
            return Result(len(candidates), len(decision.to_alert), len(decision.to_rearm), False)

        # Re-arming is plain bookkeeping and needs no webhook.
        _set_alerted(conn, [c.id for c in decision.to_rearm], False)

        delivered = 0
        if groups and not url:
            log.warning(
                "crypto-alerts: %d watch(es) reached target but ALERT_WEBHOOK_URL is not set "
                "— will retry next run",
                len(decision.to_alert),
            )
        elif groups:
            delivered = wb.deliver(
                groups,
                build_message,
                lambda text: _post(url, text),
                lambda g: _set_alerted(conn, [c.id for c in g], True),
            )
            if delivered:
                log.info("crypto-alerts: alerted on %d watch(es)", delivered)

        return Result(len(candidates), delivered, len(decision.to_rearm), delivered > 0)
