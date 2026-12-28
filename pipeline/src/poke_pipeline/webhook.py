"""Post one alert message to ``ALERT_WEBHOOK_URL``.

Every alert (sell targets, price floors, watchlist, usual-low, the weekly summary, a
failed run, a creator mentioning something you hold) ends in the same call, so the
choices about *how* to post live here once instead of in six copies.

Two formats:

- ``json`` (the default): ``{"text": ..., "content": ...}``. ``text`` is what Slack's
  incoming webhooks read and ``content`` is what Discord's do, so one body works for both,
  and for any generic endpoint that takes JSON.
- ``ntfy``: the message as the plain request body, with a title header. This is what
  [ntfy](https://ntfy.sh) takes, a free service (or one you host yourself) that pushes the
  message to its phone app: no account, just a topic name. It is chosen automatically when
  the address is on ntfy.sh, or by setting ``ALERT_WEBHOOK_FORMAT=ntfy`` for your own server.

A post never raises: it returns whether the message was delivered, and the callers keep
an alert "unsent" (so it is retried) until it was.
"""

from __future__ import annotations

import logging
import os
from collections.abc import Mapping
from typing import Any
from urllib.parse import urlparse

import httpx

log = logging.getLogger(__name__)

TITLE = "Poke Investor"
TIMEOUT_S = 10.0
FORMATS = ("json", "ntfy")


def webhook_format(url: str, env: Mapping[str, str] | None = None) -> str:
    """``"ntfy"`` or ``"json"`` for this address.

    ``ALERT_WEBHOOK_FORMAT`` wins when it names one; anything else (including a typo) falls
    back to guessing from the address, so a mistake can never turn alerts off.
    """
    e = os.environ if env is None else env
    forced = (e.get("ALERT_WEBHOOK_FORMAT") or "").strip().lower()
    if forced in FORMATS:
        return forced
    host = (urlparse(url).hostname or "").lower()
    return "ntfy" if host == "ntfy.sh" or host.endswith(".ntfy.sh") else "json"


def request_kwargs(text: str, fmt: str) -> dict[str, Any]:
    """The keyword arguments for ``httpx.Client.post`` that carry ``text`` in ``fmt``."""
    if fmt == "ntfy":
        return {"content": text.encode("utf-8"), "headers": {"Title": TITLE}}
    return {"json": {"text": text, "content": text}}


def post_text(webhook_url: str, text: str, *, who: str) -> bool:
    """Send ``text``. True when the endpoint accepted it; False (and a log line naming
    ``who``) when it did not. Never raises."""
    try:
        kwargs = request_kwargs(text, webhook_format(webhook_url))
        with httpx.Client(timeout=TIMEOUT_S) as client:
            r = client.post(webhook_url, **kwargs)
            r.raise_for_status()
        return True
    except Exception as e:
        log.warning("%s: webhook POST failed: %s", who, e)
        return False


TEST_MESSAGE = (
    "Test message from Poke Investor. If you can read this, your alerts "
    "(sell targets, price floors, watchlist, the weekly summary) will reach you here."
)


def send_test(webhook_url: str | None = None) -> tuple[bool, str]:
    """Post a test message. Returns ``(delivered, what happened)`` in plain words.

    ``webhook_url`` defaults to ``ALERT_WEBHOOK_URL`` from the environment. Used by
    ``poke-pipeline test-webhook`` to check a new setup without waiting for a real alert.
    """
    url = (webhook_url if webhook_url is not None else os.environ.get("ALERT_WEBHOOK_URL")) or ""
    url = url.strip()
    if not url:
        return False, "ALERT_WEBHOOK_URL is not set (put it in .env, or set it where the pipeline runs)."
    fmt = webhook_format(url)
    if post_text(url, TEST_MESSAGE, who="test-webhook"):
        return True, f"Delivered as {fmt}. Check your phone or channel."
    return False, f"Not delivered ({fmt} format). The reason is in the log line above."
