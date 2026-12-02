"""Groq → Gemini fallback with fake clients: no network, no keys."""

import logging

import groq
import httpx
import pytest

from app.config import Settings, get_settings
from app.main import app
from app.providers import get_provider
from app.providers.fallback import FallbackProvider
from app.providers.gemini_provider import GeminiProvider
from app.providers.groq_provider import GroqProvider
from tests.conftest import TOKEN
from tests.test_gemini_provider import GOOD_JUDGE, REQ, FakeGemini
from tests.test_groq_provider import FakeClient

REQUEST = httpx.Request("POST", "https://example.invalid")
RATE_LIMIT = groq.RateLimitError("rate limited", response=httpx.Response(429, request=REQUEST), body=None)
SETTINGS = Settings(_env_file=None, ai_provider="groq", ai_fallback_provider="gemini")


def chain(groq_replies, gemini_replies):
    return FallbackProvider(GroqProvider(SETTINGS, client=FakeClient(*groq_replies)),
                            GeminiProvider(SETTINGS, client=FakeGemini(*gemini_replies)))


def post_judge(client, provider):
    app.dependency_overrides[get_provider] = lambda: provider
    return client.post("/judge/vendor-name", headers=TOKEN, json=REQ.model_dump())


def test_rate_limit_falls_back_to_gemini(client, caplog):
    provider = chain([RATE_LIMIT], [GOOD_JUDGE])
    with caplog.at_level(logging.WARNING, logger="ai.fallback"):
        res = post_judge(client, provider)
    assert res.status_code == 200
    assert res.json()["verdict"] == "same_entity"
    assert res.json()["meta"]["model"] == "gemini-3.5-flash-lite"
    assert "fallback: groq -> gemini (rate_limited)" in caplog.text
    assert "Lakshmi" not in caplog.text  # names never logged
    assert 0 < provider.secondary.timeout <= SETTINGS.ai_timeout_seconds


@pytest.mark.parametrize("failure", [
    ["bad", "bad"],  # invalid JSON twice
    [groq.InternalServerError("down", response=httpx.Response(503, request=REQUEST), body=None)],
    [groq.APIConnectionError(request=REQUEST)],
])
def test_other_fast_failures_fall_back(client, failure):
    assert post_judge(client, chain(failure, [GOOD_JUDGE])).status_code == 200


def test_timeout_does_not_fall_back(client):
    provider = chain([groq.APITimeoutError(request=REQUEST)], [GOOD_JUDGE])
    res = post_judge(client, provider)
    assert res.status_code == 502
    assert res.json()["error"]["code"] == "ai_unavailable"
    assert provider.secondary.client.calls == []


def test_both_fail_returns_502_standard_shape(client):
    res = post_judge(client, chain([RATE_LIMIT], ["bad", "bad"]))
    assert res.status_code == 502
    assert res.json() == {"error": {"code": "ai_unavailable", "message": "Both AI providers failed"}}


def test_fallback_without_gemini_key_uses_groq_only(caplog):
    settings = Settings(_env_file=None, ai_provider="groq", ai_fallback_provider="gemini",
                        groq_api_key="fake", gemini_api_key="")
    with caplog.at_level(logging.WARNING):
        provider = get_provider(settings)
    assert isinstance(provider, GroqProvider)
    assert "running without fallback" in caplog.text


def test_fallback_with_both_keys_builds_chain():
    settings = Settings(_env_file=None, ai_provider="groq", ai_fallback_provider="gemini",
                        groq_api_key="fake", gemini_api_key="fake")
    provider = get_provider(settings)
    assert isinstance(provider, FallbackProvider) and provider.name == "groq+gemini"


def test_gemini_alone_works():
    provider = get_provider(Settings(_env_file=None, ai_provider="gemini", gemini_api_key="fake"))
    assert isinstance(provider, GeminiProvider)


@pytest.mark.parametrize(("gemini_key", "expected"), [("fake", "gemini"), ("", None)])
def test_health_shows_fallback(client, gemini_key, expected):
    app.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None, ai_provider="groq", ai_fallback_provider="gemini", gemini_api_key=gemini_key)
    body = client.get("/health").json()
    assert body == {"ok": True, "service": "ai", "provider": "groq", "fallback": expected}
    assert "fake" not in str(body)


def test_empty_env_values_use_defaults(monkeypatch):
    monkeypatch.setenv("GEMINI_TEXT_MODEL", "")
    monkeypatch.setenv("AI_FALLBACK_PROVIDER", "")
    settings = Settings(_env_file=None)
    assert settings.gemini_text_model == "gemini-3.5-flash-lite"
    assert settings.ai_fallback_provider == ""
