"""The one place an alert is posted: which format, and what happens on failure."""

from __future__ import annotations

from unittest.mock import MagicMock, patch

import pytest

from poke_pipeline import webhook
from poke_pipeline.webhook import post_text, request_kwargs, webhook_format


class TestFormat:
    @pytest.mark.parametrize(
        "url",
        [
            "https://hooks.slack.com/services/T000/B000/XXXX",
            "https://discord.com/api/webhooks/1/abc",
            "http://localhost:9999/hook",
            "https://example.com/ntfy.sh",  # the name in the path means nothing
            "https://notntfy.sh/topic",  # not ntfy.sh, not a subdomain of it
            "",
        ],
    )
    def test_other_addresses_get_json(self, url: str) -> None:
        assert webhook_format(url, {}) == "json"

    @pytest.mark.parametrize(
        "url",
        ["https://ntfy.sh/my-secret-topic", "https://NTFY.sh/t", "https://eu.ntfy.sh/t"],
    )
    def test_ntfy_addresses_are_recognised(self, url: str) -> None:
        assert webhook_format(url, {}) == "ntfy"

    def test_the_environment_can_name_the_format_for_your_own_server(self) -> None:
        assert webhook_format("https://push.example.com/t", {"ALERT_WEBHOOK_FORMAT": "ntfy"}) == "ntfy"
        assert webhook_format("https://ntfy.sh/t", {"ALERT_WEBHOOK_FORMAT": " JSON "}) == "json"

    def test_a_mistyped_format_falls_back_to_guessing(self) -> None:
        assert webhook_format("https://ntfy.sh/t", {"ALERT_WEBHOOK_FORMAT": "ntfi"}) == "ntfy"
        assert webhook_format("https://hooks.slack.com/x", {"ALERT_WEBHOOK_FORMAT": "ntfi"}) == "json"

    def test_reads_the_real_environment_by_default(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("ALERT_WEBHOOK_FORMAT", "ntfy")
        assert webhook_format("https://push.example.com/t") == "ntfy"
        monkeypatch.delenv("ALERT_WEBHOOK_FORMAT")
        assert webhook_format("https://push.example.com/t") == "json"


class TestRequest:
    def test_json_carries_both_keys_slack_and_discord_read(self) -> None:
        assert request_kwargs("hello", "json") == {"json": {"text": "hello", "content": "hello"}}

    def test_ntfy_sends_the_text_as_the_body_with_a_title(self) -> None:
        kw = request_kwargs("₫3M reached · café", "ntfy")
        assert kw["content"] == "₫3M reached · café".encode()
        assert kw["headers"] == {"Title": "Poke Investor"}
        assert "json" not in kw

    def test_the_title_is_plain_ascii_so_it_is_a_valid_header(self) -> None:
        webhook.TITLE.encode("ascii")


def _client() -> MagicMock:
    client = MagicMock()
    client.__enter__.return_value = client
    return client


class TestPost:
    def test_posts_json_to_a_chat_webhook(self) -> None:
        client = _client()
        with patch.object(webhook.httpx, "Client", return_value=client):
            assert post_text("https://hooks.slack.com/x", "hi", who="t") is True
        client.post.assert_called_once_with(
            "https://hooks.slack.com/x", json={"text": "hi", "content": "hi"}
        )

    def test_posts_plain_text_to_ntfy(self) -> None:
        client = _client()
        with patch.object(webhook.httpx, "Client", return_value=client):
            assert post_text("https://ntfy.sh/topic", "hi", who="t") is True
        client.post.assert_called_once_with(
            "https://ntfy.sh/topic", content=b"hi", headers={"Title": "Poke Investor"}
        )

    def test_a_refusal_is_false_and_never_raises(self, caplog: pytest.LogCaptureFixture) -> None:
        client = _client()
        client.post.return_value.raise_for_status.side_effect = RuntimeError("HTTP 429")
        with patch.object(webhook.httpx, "Client", return_value=client):
            assert post_text("https://ntfy.sh/topic", "hi", who="sell-alerts") is False
        assert "sell-alerts: webhook POST failed" in caplog.text
        assert "429" in caplog.text

    def test_an_unreachable_endpoint_is_false_and_never_raises(self) -> None:
        with patch.object(webhook.httpx, "Client", side_effect=OSError("no route")):
            assert post_text("https://hooks.slack.com/x", "hi", who="t") is False


class TestSendTest:
    def test_says_what_is_missing_when_no_address_is_set(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.delenv("ALERT_WEBHOOK_URL", raising=False)
        ok, said = webhook.send_test()
        assert ok is False
        assert "ALERT_WEBHOOK_URL is not set" in said
        ok, said = webhook.send_test("   ")
        assert ok is False and "not set" in said

    def test_delivers_and_names_the_format(self) -> None:
        client = _client()
        with patch.object(webhook.httpx, "Client", return_value=client):
            ok, said = webhook.send_test("https://ntfy.sh/topic")
        assert ok is True and "ntfy" in said
        assert client.post.call_args.kwargs["content"] == webhook.TEST_MESSAGE.encode()

    def test_reads_the_address_from_the_environment(self, monkeypatch: pytest.MonkeyPatch) -> None:
        monkeypatch.setenv("ALERT_WEBHOOK_URL", "https://hooks.slack.com/x")
        client = _client()
        with patch.object(webhook.httpx, "Client", return_value=client):
            ok, said = webhook.send_test()
        assert ok is True and "json" in said

    def test_reports_a_failure_without_raising(self) -> None:
        client = _client()
        client.post.return_value.raise_for_status.side_effect = RuntimeError("HTTP 404")
        with patch.object(webhook.httpx, "Client", return_value=client):
            ok, said = webhook.send_test("https://hooks.slack.com/x")
        assert ok is False and "Not delivered" in said
