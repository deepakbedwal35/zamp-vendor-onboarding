"""Live provider: Groq chat completions (AI_PROVIDER=groq).

Temperature 0, JSON output, a total time budget of AI_TIMEOUT_SECONDS per task, and one
retry when the reply is not valid JSON for the task's schema (see base.call_with_retry).
Anything else becomes AIUnavailable (502 ai_unavailable).
"""

import groq

from app.config import Settings
from app.prompts import Prompt
from app.providers.base import AIUnavailable, LiveProvider


class GroqProvider(LiveProvider):
    name = "groq"

    def __init__(self, settings: Settings, client=None):
        if client is None and not settings.groq_api_key:
            raise AIUnavailable("GROQ_API_KEY is not set.", "no_key")
        self.model = settings.groq_text_model
        self.timeout = settings.ai_timeout_seconds
        # max_retries=0: we control retries ourselves so the time budget holds.
        self.client = client or groq.Groq(api_key=settings.groq_api_key, max_retries=0)

    def _send(self, prompt: Prompt, user: str, remaining: float) -> tuple[str, int, int]:
        try:
            resp = self.client.chat.completions.create(
                model=self.model,
                messages=[{"role": "system", "content": prompt.system}, {"role": "user", "content": user}],
                temperature=0,
                response_format={"type": "json_object"},
                timeout=remaining,
            )
        except groq.APITimeoutError as exc:
            raise AIUnavailable("The AI model timed out.", "timeout") from exc
        except groq.RateLimitError as exc:
            raise AIUnavailable("The AI model is rate limited.", "rate_limited") from exc
        except groq.APIConnectionError as exc:
            raise AIUnavailable("Could not reach the AI model.", "connection") from exc
        except groq.APIError as exc:
            status = getattr(exc, "status_code", 0) or 0
            raise AIUnavailable(f"The AI model call failed ({type(exc).__name__}).",
                                "server_error" if status >= 500 else "error") from exc
        usage = resp.usage
        return (resp.choices[0].message.content or "",
                (usage.prompt_tokens or 0) if usage else 0, (usage.completion_tokens or 0) if usage else 0)
