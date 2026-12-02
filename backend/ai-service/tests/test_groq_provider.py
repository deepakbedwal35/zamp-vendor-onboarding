"""Groq provider with a fake client: no network, no key."""

from types import SimpleNamespace

import groq
import httpx
import pytest

from app.prompts import load_prompt
from app.config import Settings, get_settings
from app.main import app
from app.providers import get_provider
from app.providers.base import AIUnavailable
from app.providers.groq_provider import GroqProvider
from app.schemas import DraftRequest, VendorNameRequest
from tests.conftest import TOKEN

GOOD_JUDGE = '{"verdict": "same_entity", "confidence": 0.9, "reasoning": "Pvt Ltd abbreviates Private Limited."}'
REQ = VendorNameRequest(
    name_a="Northwind Supplies Pvt Ltd",
    name_b="Northwind Supplies Private Limited",
    also_known_as=["Northwind Supplies"],
)


class FakeClient:
    """Replays a list of replies (strings) or exceptions, recording each call."""

    def __init__(self, *replies):
        self.replies, self.calls = list(replies), []
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._create))

    def _create(self, **kwargs):
        self.calls.append(kwargs)
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=reply))],
            usage=SimpleNamespace(prompt_tokens=100, completion_tokens=20),
        )


def provider(*replies, timeout=20.0):
    settings = Settings(_env_file=None, ai_provider="groq", ai_timeout_seconds=timeout)
    return GroqProvider(settings, client=FakeClient(*replies))


def test_valid_reply_uses_temperature_0_json_and_prompt_version():
    p = provider(GOOD_JUDGE)
    result, meta = p.judge(REQ)
    assert result.verdict == "same_entity"
    call = p.client.calls[0]
    assert call["temperature"] == 0
    assert call["response_format"] == {"type": "json_object"}
    assert call["model"] == "openai/gpt-oss-120b"
    assert 0 < call["timeout"] <= 20
    assert "<names>" in call["messages"][1]["content"]
    assert meta.prompt_version == load_prompt("judge_vendor_name").version and meta.input_tokens == 100 and meta.output_tokens == 20


def test_invalid_json_is_retried_once():
    p = provider("not json", GOOD_JUDGE)
    result, meta = p.judge(REQ)
    assert result.verdict == "same_entity"
    assert len(p.client.calls) == 2
    assert meta.input_tokens == 200


def test_schema_violation_counts_as_invalid_and_is_retried():
    p = provider('{"verdict": "same_entity", "confidence": 0.9, "reasoning": "x", "status": "APPROVED"}', GOOD_JUDGE)
    assert p.judge(REQ)[0].verdict == "same_entity"


def test_invalid_twice_raises_ai_unavailable():
    p = provider("nope", '{"verdict": "maybe"}')
    with pytest.raises(AIUnavailable, match="invalid output twice"):
        p.judge(REQ)
    assert len(p.client.calls) == 2


def test_timeout_raises_ai_unavailable():
    request = httpx.Request("POST", "https://example.invalid")
    p = provider(groq.APITimeoutError(request=request))
    with pytest.raises(AIUnavailable, match="timed out"):
        p.judge(REQ)


def test_the_extract_prompt_carries_the_document_text_and_nothing_else():
    """The model is sent the invoice and no business context.

    It is never told what the purchase order says, which vendors are approved, or
    what the tolerance is, so it cannot be talked into approving anything: it has
    nothing to approve against.
    """
    reply = '{"fields": {"total": {"value": "100.00", "confidence": 0.9}}, "line_items": []}'
    p = provider(reply)
    result, _ = p.extract("Total: 100.00")
    assert result.fields["total"].value == "100.00"

    user = p.client.calls[0]["messages"][1]["content"]
    assert "<document>\nTotal: 100.00\n</document>" in user
    for leaked in ("PO-", "purchase order balance", "tolerance", "approved vendor"):
        assert leaked not in user


def test_draft_prompt_lists_action_items():
    reply = '{"subject": "S", "body": "B", "covered_action_ids": ["a"]}'
    p = provider(reply)
    p.draft(DraftRequest(
        vendor_name="Northwind Supplies",
        invoice_number="INV-2026-0042",
        status="HOLD",
        action_items=[{"id": "a", "text": "Fix it"}],
    ))
    assert "- [a] Fix it" in p.client.calls[0]["messages"][1]["content"]


def test_route_returns_502_ai_unavailable_when_model_fails(client):
    failing = GroqProvider(Settings(_env_file=None, ai_provider="groq"), client=FakeClient("bad", "bad"))
    app.dependency_overrides[get_provider] = lambda: failing
    res = client.post("/judge/vendor-name", headers=TOKEN, json=REQ.model_dump())
    assert res.status_code == 502
    assert res.json()["error"]["code"] == "ai_unavailable"


def test_groq_mode_without_key_returns_502(client):
    app.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None, ai_provider="groq", groq_api_key="", ai_internal_token="test-token")
    res = client.post("/judge/vendor-name", headers=TOKEN, json=REQ.model_dump())
    assert res.status_code == 502
