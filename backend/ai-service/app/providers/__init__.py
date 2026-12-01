import logging

from fastapi import Depends

from app.config import Settings, get_settings
from app.providers.base import AIUnavailable, Provider
from app.providers.mock import MockProvider

log = logging.getLogger("ai.providers")
KEY_SETTING = {"groq": "groq_api_key", "gemini": "gemini_api_key"}


def _build(name: str, settings: Settings) -> Provider:
    if name == "groq":
        from app.providers.groq_provider import GroqProvider

        return GroqProvider(settings)
    from app.providers.gemini_provider import GeminiProvider

    return GeminiProvider(settings)


def fallback_name(settings: Settings) -> str | None:
    """The fallback provider that will actually be used, or None (not set, same as primary, mock, or no key)."""
    name = settings.ai_fallback_provider
    if not name or name == settings.ai_provider or settings.ai_provider == "mock":
        return None
    if not getattr(settings, KEY_SETTING[name]):
        log.warning("AI_FALLBACK_PROVIDER=%s but its API key is missing; running without fallback", name)
        return None
    return name


def get_provider(settings: Settings = Depends(get_settings)) -> Provider:
    if settings.ai_provider == "mock":
        return MockProvider()
    primary = _build(settings.ai_provider, settings)
    secondary = fallback_name(settings)
    if secondary is None:
        return primary
    from app.providers.fallback import FallbackProvider

    return FallbackProvider(primary, _build(secondary, settings))


__all__ = ["AIUnavailable", "Provider", "fallback_name", "get_provider"]
