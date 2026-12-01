"""Primary → secondary fallback (for example Groq → Gemini) on fast failures.

Falls back on rate limits, server/connection errors and invalid JSON twice. A timeout does
not fall back: the time budget is already spent. The secondary only gets the time left, so
the whole chain stays within AI_TIMEOUT_SECONDS.
"""

import logging
import time

from app.providers.base import AIUnavailable, LiveProvider

log = logging.getLogger("ai.fallback")


class FallbackProvider:
    def __init__(self, primary: LiveProvider, secondary: LiveProvider):
        self.primary, self.secondary = primary, secondary
        self.name = f"{primary.name}+{secondary.name}"

    def _run(self, method: str, *args):
        start = time.monotonic()
        try:
            return getattr(self.primary, method)(*args)
        except AIUnavailable as exc:
            if exc.timed_out:
                raise
            remaining = self.primary.timeout - (time.monotonic() - start)
            if remaining <= 0:
                raise AIUnavailable("The AI model timed out.", "timeout") from exc
            # Reason only: never log document text or names.
            log.warning("fallback: %s -> %s (%s)", self.primary.name, self.secondary.name, exc.reason)
            self.secondary.timeout = remaining  # providers are built per request, so this is safe
            try:
                return getattr(self.secondary, method)(*args)
            except AIUnavailable as exc2:
                raise AIUnavailable("Both AI providers failed", exc2.reason) from exc2

    def extract(self, text, doc_type):
        return self._run("extract", text, doc_type)

    def judge(self, req):
        return self._run("judge", req)

    def draft(self, req):
        return self._run("draft", req)
