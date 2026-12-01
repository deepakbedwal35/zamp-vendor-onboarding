"""Live provider: Google Gemini via the official google-genai SDK (AI_PROVIDER=gemini, or as fallback).

Same prompts, schemas, temperature 0, JSON output, time budget and single retry as Groq
(see base.LiveProvider). Every SDK error becomes AIUnavailable.
"""

from google import genai
from google.genai import errors, types

from app.config import Settings
from app.prompts import Prompt
from app.providers.base import AIUnavailable, LiveProvider


class GeminiProvider(LiveProvider):
    name = "gemini"

    def __init__(self, settings: Settings, client=None):
        if client is None and not settings.gemini_api_key:
            raise AIUnavailable("GEMINI_API_KEY is not set.", "no_key")
        self.model = settings.gemini_text_model
        self.timeout = settings.ai_timeout_seconds
        self.client = client or genai.Client(api_key=settings.gemini_api_key)

    def _send(self, prompt: Prompt, user: str, remaining: float) -> tuple[str, int, int]:
        config = types.GenerateContentConfig(
            system_instruction=prompt.system,
            temperature=0,
            response_mime_type="application/json",
            http_options=types.HttpOptions(timeout=max(1, int(remaining * 1000))),  # milliseconds
        )
        try:
            resp = self.client.models.generate_content(model=self.model, contents=user, config=config)
        except errors.APIError as exc:
            reason = "rate_limited" if exc.code == 429 else "server_error" if (exc.code or 0) >= 500 else "error"
            raise AIUnavailable(f"The AI model call failed (HTTP {exc.code}).", reason) from exc
        except Exception as exc:  # the SDK's transport raises its own timeout/connection types
            if isinstance(exc, TimeoutError) or "timeout" in type(exc).__name__.lower():
                raise AIUnavailable("The AI model timed out.", "timeout") from exc
            raise AIUnavailable(f"Could not reach the AI model ({type(exc).__name__}).", "connection") from exc
        usage = resp.usage_metadata
        return (resp.text or "",
                (usage.prompt_token_count or 0) if usage else 0, (usage.candidates_token_count or 0) if usage else 0)
