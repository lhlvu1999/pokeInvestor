"""Daily watchlist price-target alerts.

A watchlist entry can carry a *buy target* ("tell me when this drops to
₫2.5M"). The web app stores the target; nothing in it ever compared the
target to the market price. This module does, on a schedule, and posts one
webhook message listing everything that has reached its target.

Rules, chosen to be quiet rather than chatty:

- **Alert once per crossing.** `target_alerted_at` records that an alert
  went out. While the price stays at or below target, later runs say
  nothing. When it climbs back above target the flag is cleared
  ("re-armed"), so the next dip alerts again.
- **A webhook failure loses nothing.** Entries are marked alerted only
  after the POST succeeds, so a failed run is retried by the next one.
- **Only comparable prices.** The entry must be linked to an item (that is
  where the market price lives) and the price must be in the same currency
  as the target. Anything else is skipped and counted, never guessed at —
  the pipeline has no FX rates, and converting with a stale rate could
  fire a false alert.
- **Sealed products you only watch.** An entry that follows a catalogue product
  (``catalog_product_id``) uses TCGplayer's market price for it, kept daily by the
  catalogue sync (US dollars, and so is the target). It needs no item and no
  refresh by the web app. Like a watched card's ask, it is used only while
  recent (``CATALOG_MAX_AGE_DAYS``): if the catalogue has not updated, the entry
  is left alone rather than judged by an old price.
- **Cards you only watch.** An entry tracked on SNKRDUNK (``snkrdunk_id``)
  has no item, so it carries its own lowest ask, kept by the web app, and its
  target is in the ask's currency (US dollars). That ask is used instead of
  any item price — but only while it is recent: an ask the web app has not
  been able to refresh for ``ASK_MAX_AGE_DAYS`` days says nothing about
  today, so the entry is left alone (neither alerted nor re-armed) until it
  is read again. The web app also holds back an ask that jumped a lot until a
  later reading agrees, so one bad reading never reaches this module.

`hit_at` is deliberately untouched: it retires an entry from the active
watchlist, which is the user's call (they bought it), not ours.

Same webhook as the mention alerts (`ALERT_WEBHOOK_URL`): the body carries
both `text` and `content`, so it works with Slack, Discord and generic
JSON endpoints.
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

# Currencies with no minor unit — mirrors `exponent: 0` in the app's
# SUPPORTED_CURRENCIES. Everything else is stored in hundredths.
_ZERO_DECIMAL = frozenset({"VND", "JPY", "KRW"})
_SYMBOLS = {"VND": "₫", "USD": "$", "EUR": "€", "JPY": "¥", "GBP": "£", "KRW": "₩"}

# A watched card's own ask older than this is not used. Mirrors ASK_MAX_AGE_DAYS in
# the web app's calc/watch_ask.ts.
ASK_MAX_AGE_DAYS = 3
# The same for a followed catalogue product's daily price (its `day`, a date).
CATALOG_MAX_AGE_DAYS = 3


@dataclass(frozen=True)
class Candidate:
    """One active watchlist entry with a target and a current price."""

    id: str
    name: str
    target_minor: int
    currency: str
    price_minor: int
    price_currency: str
    alerted: bool
    """True when `target_alerted_at` is already set."""
    via: str | None = None
    """Where the price came from, when it is not the linked item (e.g. 'SNKRDUNK ask')."""


@dataclass(frozen=True)
class Decision:
    to_alert: tuple[Candidate, ...]
    to_rearm: tuple[Candidate, ...]
    skipped: tuple[Candidate, ...]
    """Price and target are in different currencies — not comparable."""


@dataclass(frozen=True)
class Result:
    checked: int
    alerted: int
    rearmed: int
    skipped: int
    posted: bool
    """True only if a message was actually delivered."""


def decide(candidates: list[Candidate]) -> Decision:
    """Pure rule: which entries to alert on, re-arm, or skip."""
    to_alert: list[Candidate] = []
    to_rearm: list[Candidate] = []
    skipped: list[Candidate] = []
    for c in candidates:
        if c.price_currency != c.currency:
            skipped.append(c)
            continue
        at_target = c.price_minor <= c.target_minor
        if at_target and not c.alerted:
            to_alert.append(c)
        elif not at_target and c.alerted:
            to_rearm.append(c)
    return Decision(tuple(to_alert), tuple(to_rearm), tuple(skipped))


def format_money(minor: int, currency: str) -> str:
    """Human amount from minor units, e.g. 2964609 VND -> '₫2,964,609'."""
    symbol = _SYMBOLS.get(currency)
    prefix = symbol if symbol else f"{currency} "
    if currency in _ZERO_DECIMAL:
        return f"{prefix}{minor:,}"
    return f"{prefix}{minor / 100:,.2f}"


def _line(c: Candidate) -> str:
    now = format_money(c.price_minor, c.currency)
    target = format_money(c.target_minor, c.currency)
    if c.price_minor == c.target_minor:
        gap = "right at your target"
    else:
        below = (c.target_minor - c.price_minor) / c.target_minor * 100
        gap = f"{below:.1f}% below your target"
    via = f" {c.via}" if c.via else ""
    return f"• *{wb.trim_name(c.name)}* — now {now}{via} ({gap} of {target})"


def build_message(alerts: tuple[Candidate, ...]) -> str:
    n = len(alerts)
    noun = "product has" if n == 1 else "products have"
    lines = [f"🎯 *Watchlist: {n} {noun} reached your buy target*", ""]
    lines.extend(_line(c) for c in alerts)
    return "\n".join(lines)


def fetch_candidates(conn: Connection[Any]) -> list[Candidate]:
    """Active, targeted entries joined to a current price.

    Three kinds: entries linked to an item (its newest market price), entries
    following a catalogue product (TCGplayer's daily market price) and entries
    tracked on SNKRDUNK (their own recent ask; see the module docstring).
    """
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
              w.id::text AS id,
              w.name,
              w.target_buy_price_cents AS target,
              w.currency,
              p.price_cents AS price,
              p.currency AS price_currency,
              (w.target_alerted_at IS NOT NULL) AS alerted,
              NULL::text AS via
            FROM watchlist_items w
            JOIN LATERAL (
              SELECT price_cents, currency
              FROM market_prices m
              WHERE m.item_id = w.item_id
              ORDER BY m.fetched_at DESC
              LIMIT 1
            ) p ON true
            WHERE w.hit_at IS NULL
              AND w.snkrdunk_id IS NULL
              AND w.catalog_product_id IS NULL
              AND w.item_id IS NOT NULL
              AND w.target_buy_price_cents IS NOT NULL

            UNION ALL

            SELECT
              w.id::text AS id,
              w.name,
              w.target_buy_price_cents AS target,
              w.currency,
              p.market_cents AS price,
              'USD' AS price_currency,
              (w.target_alerted_at IS NOT NULL) AS alerted,
              'TCGplayer market' AS via
            FROM watchlist_items w
            JOIN LATERAL (
              SELECT market_cents
              FROM catalog_prices c
              WHERE c.product_id = w.catalog_product_id AND c.market_cents > 0
                AND c.day >= date_trunc('day', now()) - make_interval(days => %s)
              ORDER BY c.day DESC
              LIMIT 1
            ) p ON true
            WHERE w.hit_at IS NULL
              AND w.snkrdunk_id IS NULL
              AND w.catalog_product_id IS NOT NULL
              AND w.target_buy_price_cents IS NOT NULL

            UNION ALL

            SELECT
              w.id::text AS id,
              w.name,
              w.target_buy_price_cents AS target,
              w.currency,
              w.ask_cents AS price,
              w.ask_currency AS price_currency,
              (w.target_alerted_at IS NOT NULL) AS alerted,
              'SNKRDUNK ask' AS via
            FROM watchlist_items w
            WHERE w.hit_at IS NULL
              AND w.snkrdunk_id IS NOT NULL
              AND w.target_buy_price_cents IS NOT NULL
              AND w.ask_cents IS NOT NULL
              AND w.ask_currency IS NOT NULL
              AND w.ask_at >= now() - make_interval(days => %s)
            ORDER BY name
            """,
            (CATALOG_MAX_AGE_DAYS, ASK_MAX_AGE_DAYS),
        )
        rows = cur.fetchall()
    return [
        Candidate(
            id=r["id"],
            name=r["name"],
            target_minor=int(r["target"]),
            currency=r["currency"],
            price_minor=int(r["price"]),
            price_currency=r["price_currency"],
            alerted=bool(r["alerted"]),
            via=r["via"],
        )
        for r in rows
    ]


def _set_alerted(conn: Connection[Any], ids: list[str], alerted: bool) -> None:
    if not ids:
        return
    with conn.cursor() as cur:
        cur.execute(
            """
            UPDATE watchlist_items
            SET target_alerted_at = CASE WHEN %s THEN now() ELSE NULL END
            WHERE id = ANY(%s::uuid[])
            """,
            (alerted, ids),
        )


def _post(webhook_url: str, text: str) -> bool:
    return post_text(webhook_url, text, who="watchlist-alerts")


def run(*, dry_run: bool = False, webhook_url: str | None = None) -> Result:
    """Check every targeted watchlist entry and alert on new crossings.

    `dry_run` prints what would be sent and changes nothing: no POST, no
    database writes.
    """
    url = webhook_url if webhook_url is not None else load_settings().alert_webhook_url

    with connection() as conn:
        candidates = fetch_candidates(conn)
        decision = decide(candidates)
        checked = len(candidates)

        for c in decision.skipped:
            log.info(
                "watchlist-alerts: skipping %r — target in %s but price in %s",
                c.name,
                c.currency,
                c.price_currency,
            )

        groups = wb.split_alerts(decision.to_alert, build_message)

        if dry_run:
            log.info("watchlist-alerts: dry run — nothing sent or written")
            print("\n\n".join(build_message(g) for g in groups) if groups else "(no new alerts)")
            if decision.to_rearm:
                print(f"(would re-arm {len(decision.to_rearm)} entr(y/ies))")
            return Result(
                checked=checked,
                alerted=len(decision.to_alert),
                rearmed=len(decision.to_rearm),
                skipped=len(decision.skipped),
                posted=False,
            )

        # Re-arming is plain bookkeeping and needs no webhook.
        _set_alerted(conn, [c.id for c in decision.to_rearm], False)

        delivered = 0
        if groups and not url:
            log.warning(
                "watchlist-alerts: %d entr(y/ies) reached target but "
                "ALERT_WEBHOOK_URL is not set — will retry next run",
                len(decision.to_alert),
            )
        elif groups:
            # One message per group; only delivered groups are marked, and the first
            # failure stops the run so the rest are retried next time.
            delivered = wb.deliver(
                groups,
                build_message,
                lambda text: _post(url, text),
                lambda g: _set_alerted(conn, [c.id for c in g], True),
            )
            if delivered:
                log.info("watchlist-alerts: alerted on %d entr(y/ies)", delivered)
        posted = delivered > 0

        return Result(
            checked=checked,
            alerted=delivered,
            rearmed=len(decision.to_rearm),
            skipped=len(decision.skipped),
            posted=posted,
        )
