"""Tell the alert webhook when a scheduled Argo run fails.

Argo only shows a failed run if someone opens its UI. The exit handler in
``deploy/argo`` runs ``poke-pipeline notify-failure`` after every run that did not
succeed, and this posts one short message to ``ALERT_WEBHOOK_URL`` (the same webhook,
and the same ``text`` / ``content`` payload, the other alerts use).

It never fails the run: with no webhook set it does nothing, and a webhook that
refuses the message is logged and ignored.
"""

from __future__ import annotations

import json
import logging
import os
from collections.abc import Callable

import httpx

from poke_pipeline.webhook_batches import MAX_MESSAGE_CHARS, trim_name

log = logging.getLogger(__name__)

MAX_FAILURES_SHOWN = 3
MAX_DETAIL_CHARS = 300


def _is_wrapper_message(message: str) -> bool:
    return message.startswith("child '") and message.endswith("failed")


def _failure_lines(failures_json: str) -> list[str]:
    """One line per distinct failure, from Argo's ``{{workflow.failures}}``.

    Argo hands that over as a JSON list that is itself JSON-encoded into a string, so
    it is decoded twice when needed. It also reports a failed step once for the run
    and once for each retry, so failures with the same message are shown once.
    Anything that isn't a list (empty, malformed) gives no lines: the message then
    just names the run.
    """
    try:
        failures = json.loads(failures_json)
        if isinstance(failures, str):
            failures = json.loads(failures)
    except (TypeError, ValueError):
        return []
    if not isinstance(failures, list):
        return []
    seen: set[str] = set()
    distinct: list[tuple[str, str]] = []
    for f in failures:
        if not isinstance(f, dict):
            continue
        step = str(f.get("displayName") or f.get("templateName") or "step")
        message = " ".join(str(f.get("message") or "").split())
        if len(message) > MAX_DETAIL_CHARS:
            message = message[: MAX_DETAIL_CHARS - 1] + "…"
        if message and message in seen:
            continue
        seen.add(message)
        distinct.append((step, message))
    # A wrapper step just says "child '<id>' failed" about the real failure: drop
    # those whenever there is a real reason to show instead.
    distinct = [d for d in distinct if not _is_wrapper_message(d[1])] or distinct
    lines = [f"• {step}: {msg}" if msg else f"• {step}" for step, msg in distinct[:MAX_FAILURES_SHOWN]]
    extra = len(distinct) - MAX_FAILURES_SHOWN
    if extra > 0:
        lines.append(f"• …and {extra} more")
    return lines


def build_message(
    workflow: str,
    status: str,
    failures_json: str = "[]",
    namespace: str = "argo",
) -> str:
    """The alert text: which run, how it ended, why, and the command to read its log."""
    name = trim_name(workflow)
    lines = [f"Pipeline job {status.lower()}: {name}", *_failure_lines(failures_json)]
    lines.append(f"Logs: argo -n {namespace} logs {name}")
    text = "\n".join(lines)
    return text if len(text) <= MAX_MESSAGE_CHARS else text[: MAX_MESSAGE_CHARS - 1] + "…"


def _post(webhook_url: str, text: str) -> bool:
    try:
        with httpx.Client(timeout=10.0) as client:
            r = client.post(webhook_url, json={"text": text, "content": text})
            r.raise_for_status()
        return True
    except Exception as e:
        log.warning("notify-failure: webhook POST failed: %s", e)
        return False


def notify(
    workflow: str,
    status: str,
    failures_json: str = "[]",
    namespace: str = "argo",
    webhook_url: str | None = None,
    post: Callable[[str, str], bool] = _post,
) -> bool:
    """Post the failure to the webhook. True when a message was delivered.

    ``webhook_url`` defaults to ``ALERT_WEBHOOK_URL`` from the environment; blank
    counts as unset.
    """
    url = (webhook_url if webhook_url is not None else os.environ.get("ALERT_WEBHOOK_URL")) or ""
    if not url.strip():
        log.info("notify-failure: ALERT_WEBHOOK_URL is not set; nothing sent")
        return False
    return post(url.strip(), build_message(workflow, status, failures_json, namespace))
