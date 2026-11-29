"""The failure message for a failed Argo run, and when it is (not) sent."""

from __future__ import annotations

import json

import pytest

from poke_pipeline import run_failure as rf

FAILURES = json.dumps(
    [
        {
            "displayName": "poke-pipeline-catalog-sync-179-run",
            "message": "main: Error (exit code 1)",
            "templateName": "run",
            "phase": "Failed",
        }
    ]
)


def test_message_names_the_run_the_reason_and_how_to_read_the_log() -> None:
    text = rf.build_message("poke-pipeline-catalog-sync-179", "Failed", FAILURES, "argo")
    assert text.splitlines() == [
        "Pipeline job failed: poke-pipeline-catalog-sync-179",
        "• poke-pipeline-catalog-sync-179-run: main: Error (exit code 1)",
        "Logs: argo -n argo logs poke-pipeline-catalog-sync-179",
    ]


def test_uses_the_namespace_in_the_log_hint() -> None:
    assert "argo -n pokes logs w1" in rf.build_message("w1", "Error", "[]", "pokes")


@pytest.mark.parametrize("raw", ["", "not json", "{}", "null", "[1, 2]", '"x"'])
def test_unusable_failure_details_still_give_a_message(raw: str) -> None:
    text = rf.build_message("w1", "Failed", raw)
    assert text.splitlines() == ["Pipeline job failed: w1", "Logs: argo -n argo logs w1"]


def test_shows_the_first_few_failures_and_counts_the_rest() -> None:
    many = json.dumps([{"displayName": f"s{i}", "message": f"boom {i}"} for i in range(5)])
    lines = rf.build_message("w1", "Failed", many).splitlines()
    assert lines[1:4] == ["• s0: boom 0", "• s1: boom 1", "• s2: boom 2"]
    assert lines[4] == "• …and 2 more"


def test_a_long_reason_is_cut_and_the_message_fits_a_chat_webhook() -> None:
    huge = json.dumps([{"displayName": "s", "message": "x" * 5000}] * 3)
    text = rf.build_message("w" * 500, "Failed", huge)
    assert len(text) <= rf.MAX_MESSAGE_CHARS
    assert "…" in text


def test_sends_the_message_to_the_url() -> None:
    sent: list[tuple[str, str]] = []

    def post(url: str, text: str) -> bool:
        sent.append((url, text))
        return True

    ok = rf.notify("w1", "Failed", FAILURES, webhook_url=" https://hook.example/x ", post=post)
    assert ok is True
    assert sent[0][0] == "https://hook.example/x"
    assert sent[0][1].startswith("Pipeline job failed: w1")


@pytest.mark.parametrize("url", ["", "   ", None])
def test_does_nothing_without_a_webhook(url: str | None, monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.delenv("ALERT_WEBHOOK_URL", raising=False)

    def post(url: str, text: str) -> bool:  # pragma: no cover - must not be called
        raise AssertionError("posted without a webhook")

    assert rf.notify("w1", "Failed", webhook_url=url, post=post) is False


def test_reads_the_webhook_from_the_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv("ALERT_WEBHOOK_URL", "https://hook.example/env")
    seen: list[str] = []
    rf.notify("w1", "Failed", post=lambda url, text: seen.append(url) or True)
    assert seen == ["https://hook.example/env"]


def test_a_refused_message_is_reported_not_raised() -> None:
    assert rf.notify("w1", "Failed", webhook_url="https://h/x", post=lambda u, t: False) is False


# Exactly as Argo passed it to the pod in a real failed run: the list is a JSON
# string inside a JSON string, and the failed step appears for the run and its retry.
ARGO_REAL = (
    '"[{\\"displayName\\":\\"wf-1\\",\\"message\\":\\"main: Error (exit code 2)\\",'
    '\\"templateName\\":\\"run\\",\\"phase\\":\\"Failed\\"},'
    '{\\"displayName\\":\\"wf-1(0)\\",\\"message\\":\\"main: Error (exit code 2)\\",'
    '\\"templateName\\":\\"run\\",\\"phase\\":\\"Failed\\"}]"'
)


def test_reads_the_double_encoded_failures_argo_really_sends() -> None:
    text = rf.build_message("wf-1", "Failed", ARGO_REAL)
    assert text.splitlines() == [
        "Pipeline job failed: wf-1",
        "• wf-1: main: Error (exit code 2)",
        "Logs: argo -n argo logs wf-1",
    ]


def test_the_same_failure_for_a_retry_is_shown_once() -> None:
    twice = json.dumps(
        [
            {"displayName": "a", "message": "same reason"},
            {"displayName": "a(0)", "message": "same reason"},
            {"displayName": "b", "message": "other reason"},
        ]
    )
    lines = rf.build_message("w1", "Failed", twice).splitlines()
    assert lines[1:3] == ["• a: same reason", "• b: other reason"]


def test_a_wrapper_steps_child_failed_line_is_dropped_when_there_is_a_real_reason() -> None:
    raw = json.dumps(
        [
            {"displayName": "run(0)", "message": "main: Error (exit code 2)"},
            {"displayName": "wf", "message": "child 'wf-123' failed"},
        ]
    )
    assert rf.build_message("wf", "Failed", raw).splitlines()[1:-1] == [
        "• run(0): main: Error (exit code 2)"
    ]


def test_the_wrapper_line_is_kept_when_it_is_all_there_is() -> None:
    raw = json.dumps([{"displayName": "wf", "message": "child 'wf-123' failed"}])
    assert rf.build_message("wf", "Failed", raw).splitlines()[1] == "• wf: child 'wf-123' failed"
