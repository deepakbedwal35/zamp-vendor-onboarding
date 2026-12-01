import json
import time
from collections.abc import Callable
from typing import Protocol

from pydantic import BaseModel, ValidationError

from app.prompts import Prompt, load_prompt
from app.schemas import (
    EXTRACTION_MODEL,
    FIELDS_BY_DOC_TYPE,
    DraftRequest,
    DraftResult,
    Meta,
    NameMatchRequest,
    NameMatchResult,
)

MAX_ATTEMPTS = 2  # first try + 1 retry on invalid JSON


class AIUnavailable(Exception):
    """The model call failed, timed out, or returned invalid output twice. Maps to 502 ai_unavailable.

    reason is one of: timeout, rate_limited, server_error, connection, invalid_json, no_key, error.
    """

    def __init__(self, message: str, reason: str = "error"):
        super().__init__(message)
        self.reason = reason

    @property
    def timed_out(self) -> bool:
        return self.reason == "timeout"


# send(prompt, user, remaining_seconds) -> (reply text, input tokens, output tokens)
Sender = Callable[[Prompt, str, float], tuple[str, int, int]]


def call_with_retry(send: Sender, model: str, timeout: float, prompt: Prompt, user: str,
                    schema: type[BaseModel]) -> tuple[BaseModel, Meta]:
    """Shared by every live provider: time budget, one retry on invalid JSON, schema validation."""
    start = time.monotonic()
    in_tokens = out_tokens = 0
    for _ in range(MAX_ATTEMPTS):
        remaining = timeout - (time.monotonic() - start)
        if remaining <= 0:
            raise AIUnavailable("The AI model timed out.", "timeout")
        text, used_in, used_out = send(prompt, user, remaining)
        in_tokens += used_in
        out_tokens += used_out
        try:
            result = schema.model_validate(json.loads(text or ""))
        except (json.JSONDecodeError, ValidationError):
            continue  # retry once with the same prompt
        meta = Meta(model=model, prompt_version=prompt.version,
                    latency_ms=int((time.monotonic() - start) * 1000),
                    input_tokens=in_tokens, output_tokens=out_tokens)
        return result, meta
    raise AIUnavailable("The AI model returned invalid output twice.", "invalid_json")


class LiveProvider:
    """A real model behind the same prompts and schemas. Subclasses set name/model/timeout and implement _send."""

    name: str
    model: str
    timeout: float  # seconds; FallbackProvider lowers it to the time left for the secondary

    def _send(self, prompt: Prompt, user: str, remaining: float) -> tuple[str, int, int]:
        raise NotImplementedError

    def _call(self, prompt: Prompt, user: str, schema: type[BaseModel]) -> tuple[BaseModel, Meta]:
        return call_with_retry(self._send, self.model, self.timeout, prompt, user, schema)

    def extract(self, text: str, doc_type: str):
        prompt = load_prompt("extract")
        user = prompt.render_user(expected_doc_type=doc_type,
                                  field_list=", ".join(FIELDS_BY_DOC_TYPE[doc_type]), document_text=text)
        return self._call(prompt, user, EXTRACTION_MODEL[doc_type])

    def judge(self, req: NameMatchRequest) -> tuple[NameMatchResult, Meta]:
        prompt = load_prompt("judge_name")
        user = prompt.render_user(entity_type=req.entity_type, name_a=req.name_a, name_b=req.name_b)
        return self._call(prompt, user, NameMatchResult)

    def draft(self, req: DraftRequest) -> tuple[DraftResult, Meta]:
        prompt = load_prompt("draft_message")
        lines = "\n".join(f"- [{item.id}] {item.text}" for item in req.action_items)
        user = prompt.render_user(status=req.status, merchant_first_name=req.merchant_first_name,
                                  action_items_as_lines=lines)
        return self._call(prompt, user, DraftResult)


class Provider(Protocol):
    name: str

    def extract(self, text: str, doc_type: str):  # -> (TaxCertificateExtraction | BankProofExtraction, Meta)
        ...

    def judge(self, req: NameMatchRequest) -> tuple[NameMatchResult, Meta]: ...

    def draft(self, req: DraftRequest) -> tuple[DraftResult, Meta]: ...
