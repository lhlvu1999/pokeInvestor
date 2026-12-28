"""Tests for the crypto price-target alerts.

The rule and message are pure. `run` is tested with the database and HTTP client
stubbed, to pin down *when state is written*: an alert is recorded as sent only after
the webhook accepted it, or a failed POST would swallow the alert forever.
"""

from __future__ import annotations

from contextlib import contextmanager
from typing import Any
from unittest.mock import MagicMock, patch

from poke_pipeline import crypto_alerts as ca
from poke_pipeline.crypto_alerts import Candidate, build_message, decide, format_usd


def cand(
    *,
    id: str = "w1",
    symbol: str = "BTC",
    name: str = "Bitcoin",
    direction: str = "below",
    target: float = 60_000,
    price: float = 59_000,
    alerted: bool = False,
) -> Candidate:
    return Candidate(
        id=id,
        symbol=symbol,
        name=name,
        direction=direction,
        target_usd=target,
        price_usd=price,
        alerted=alerted,
    )


# ── decide ──────────────────────────────────────────────────────────────


def test_below_alerts_at_or_under_target() -> None:
    assert len(decide([cand(price=59_000)]).to_alert) == 1
    assert len(decide([cand(price=60_000)]).to_alert) == 1


def test_below_is_silent_above_target() -> None:
    d = decide([cand(price=60_001)])
    assert d.to_alert == () and d.to_rearm == ()


def test_above_alerts_at_or_over_target() -> None:
    assert len(decide([cand(direction="above", target=70_000, price=70_000)]).to_alert) == 1
    assert decide([cand(direction="above", target=70_000, price=69_999)]).to_alert == ()


def test_no_repeat_alert_while_it_stays_on_the_target_side() -> None:
    d = decide([cand(price=50_000, alerted=True)])
    assert d.to_alert == () and d.to_rearm == ()


def test_rearms_when_the_price_leaves_the_target_side() -> None:
    d = decide([cand(price=65_000, alerted=True)])
    assert [c.id for c in d.to_rearm] == ["w1"] and d.to_alert == ()
    d = decide([cand(direction="above", target=70_000, price=65_000, alerted=True)])
    assert [c.id for c in d.to_rearm] == ["w1"]


def test_ignores_a_watch_with_an_unknown_direction() -> None:
    d = decide([cand(direction="sideways", alerted=True)])
    assert d.to_alert == () and d.to_rearm == ()


# ── formatting ──────────────────────────────────────────────────────────


def test_format_usd_scales_digits_to_the_price() -> None:
    assert format_usd(64210.5) == "$64,210.50"
    assert format_usd(0.4821) == "$0.4821"
    assert format_usd(0.00001234) == "$0.00001234"
    assert format_usd(1) == "$1.00"
    assert format_usd(0.5) == "$0.50"


def test_message_names_the_coin_price_and_target() -> None:
    msg = build_message((cand(),))
    assert "1 coin has" in msg
    assert "*Bitcoin* (BTC) — now $59,000.00, at or below your target of $60,000.00" in msg


def test_message_says_above_for_an_upside_target() -> None:
    msg = build_message((cand(direction="above", target=70_000, price=71_000),))
    assert "at or above your target of $70,000.00" in msg


def test_message_pluralises() -> None:
    assert "2 coins have" in build_message((cand(id="a"), cand(id="b", symbol="ETH", name="Ethereum")))


# ── fetch_candidates ────────────────────────────────────────────────────


def _conn_returning(rows: list[dict[str, Any]]) -> MagicMock:
    conn = MagicMock()
    cur = conn.cursor.return_value.__enter__.return_value
    cur.fetchall.return_value = rows
    return conn


def test_fetch_maps_rows() -> None:
    conn = _conn_returning(
        [
            {
                "id": "w1",
                "symbol": "BTC",
                "name": "Bitcoin",
                "direction": "below",
                "target": 60000.0,
                "price": 59000.5,
                "alerted": True,
            }
        ]
    )
    (c,) = ca.fetch_candidates(conn)
    assert c == cand(price=59000.5, alerted=True)


def test_fetch_only_trusts_a_recent_price() -> None:
    conn = _conn_returning([])
    ca.fetch_candidates(conn)
    cur = conn.cursor.return_value.__enter__.return_value
    sql, params = cur.execute.call_args.args
    assert params == (ca.PRICE_MAX_AGE_HOURS,)
    assert "a.price_at >= now() - make_interval(hours => %s)" in sql
    assert "a.price_usd IS NOT NULL" in sql


# ── run ─────────────────────────────────────────────────────────────────


def _run(candidates: list[Candidate], **kwargs: Any) -> tuple[ca.Result, MagicMock]:
    conn = MagicMock()

    @contextmanager
    def fake_connection() -> Any:
        yield conn

    set_alerted = MagicMock()
    with (
        patch.object(ca, "connection", fake_connection),
        patch.object(ca, "fetch_candidates", return_value=candidates),
        patch.object(ca, "_set_alerted", set_alerted),
    ):
        return ca.run(**kwargs), set_alerted


def test_run_posts_then_marks_alerted() -> None:
    with patch.object(ca, "_post", return_value=True) as post:
        result, set_alerted = _run([cand()], webhook_url="http://hook")
    post.assert_called_once()
    assert post.call_args.args[0] == "http://hook"
    set_alerted.assert_any_call(set_alerted.call_args.args[0], ["w1"], True)
    assert (result.alerted, result.posted) == (1, True)


def test_run_does_not_mark_alerted_when_the_webhook_refuses() -> None:
    with patch.object(ca, "_post", return_value=False):
        result, set_alerted = _run([cand()], webhook_url="http://hook")
    assert result.alerted == 0 and result.posted is False
    assert not any(call.args[2] is True for call in set_alerted.call_args_list)


def test_run_without_a_webhook_sends_nothing_and_marks_nothing() -> None:
    with patch.object(ca, "_post") as post:
        result, set_alerted = _run([cand()], webhook_url="")
    post.assert_not_called()
    assert result.alerted == 0
    assert not any(call.args[2] is True for call in set_alerted.call_args_list)


def test_run_rearms_without_needing_a_webhook() -> None:
    result, set_alerted = _run([cand(price=65_000, alerted=True)], webhook_url="")
    set_alerted.assert_called_once_with(set_alerted.call_args.args[0], ["w1"], False)
    assert result.rearmed == 1


def test_dry_run_sends_and_writes_nothing() -> None:
    with patch.object(ca, "_post") as post:
        result, set_alerted = _run(
            [cand(), cand(id="w2", price=65_000, alerted=True)], dry_run=True, webhook_url="http://hook"
        )
    post.assert_not_called()
    set_alerted.assert_not_called()
    assert (result.alerted, result.rearmed, result.posted) == (1, 1, False)
