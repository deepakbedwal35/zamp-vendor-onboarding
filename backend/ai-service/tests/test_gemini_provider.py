"""Gemini provider with a fake client: no network, no key."""

from types import SimpleNamespace

import pytest
from google.genai import errors

from app.prompts import load_prompt
from app.config import Settings
from app.providers.base import AIUnavailable
from app.providers.gemini_provider import GeminiProvider
from app.schemas import VendorNameRequest

GOOD_JUDGE = '{"verdict": "same_entity", "confidence": 0.9, "reasoning": "Pvt Ltd abbreviates Private Limited."}'
REQ = VendorNameRequest(
    name_a="Northwind Supplies Pvt Ltd",
    name_b="Northwind Supplies Private Limited",
    also_known_as=["Northwind Supplies"],
)


class FakeGemini:
    """Replays replies (strings) or exceptions for client.models.generate_content."""

    def __init__(self, *replies):
        self.replies, self.calls = list(replies), []
        self.models = SimpleNamespace(generate_content=self._generate)

    def _generate(self, **kwargs):
        self.calls.append(kwargs)
        reply = self.replies.pop(0)
        if isinstance(reply, Exception):
            raise reply
        return SimpleNamespace(text=reply, usage_metadata=SimpleNamespace(prompt_token_count=50,
                                                                          candidates_token_count=10))


def gemini(*replies, timeout=20.0):
    return GeminiProvider(Settings(_env_file=None, ai_timeout_seconds=timeout), client=FakeGemini(*replies))


def test_valid_reply_uses_temperature_0_json_and_reports_gemini_model():
    p = gemini(GOOD_JUDGE)
    result, meta = p.judge(REQ)
    assert result.verdict == "same_entity"
    call = p.client.calls[0]
    assert call["model"] == "gemini-3.5-flash-lite"
    assert call["config"].temperature == 0
    assert call["config"].response_mime_type == "application/json"
    assert "UNTRUSTED" in call["config"].system_instruction
    assert 0 < call["config"].http_options.timeout <= 20_000
    assert "<names>" in call["contents"]
    assert (meta.model, meta.prompt_version, meta.input_tokens, meta.output_tokens) == ("gemini-3.5-flash-lite", load_prompt("judge_vendor_name").version, 50, 10)


def test_invalid_json_then_valid_succeeds_after_one_retry():
    p = gemini("not json", GOOD_JUDGE)
    assert p.judge(REQ)[0].verdict == "same_entity"
    assert len(p.client.calls) == 2


def test_invalid_twice_raises_ai_unavailable():
    p = gemini("nope", '{"verdict": "maybe"}')
    with pytest.raises(AIUnavailable) as exc:
        p.judge(REQ)
    assert exc.value.reason == "invalid_json"


@pytest.mark.parametrize(("error", "reason"), [
    (errors.ClientError(429, {"error": {"message": "quota"}}), "rate_limited"),
    (errors.ServerError(503, {"error": {"message": "down"}}), "server_error"),
    (TimeoutError(), "timeout"),
    (ConnectionError(), "connection"),
])
def test_sdk_errors_become_ai_unavailable(error, reason):
    with pytest.raises(AIUnavailable) as exc:
        gemini(error).judge(REQ)
    assert exc.value.reason == reason


def test_missing_key_raises_ai_unavailable():
    with pytest.raises(AIUnavailable):
        GeminiProvider(Settings(_env_file=None, gemini_api_key=""))
