from typing import Literal

from fastapi import Depends, FastAPI, File, Form, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import Settings, get_settings
from app.detectors.pdf_text import InvalidPdf, read_pdf
from app.providers import AIUnavailable, Provider, fallback_name, get_provider
from app.schemas import (
    FIELDS_BY_DOC_TYPE,
    DraftRequest,
    DraftResponse,
    ExtractResponse,
    FieldValue,
    HiddenText,
    Meta,
    NameMatchRequest,
    NameMatchResponse,
)
from app.security import require_internal_token

MAX_UPLOAD_BYTES = 5 * 1024 * 1024

app = FastAPI(title="OnboardCheck AI service", version="0.1.0")
protected = [Depends(require_internal_token)]


# ---- Errors: always {"error": {"code", "message"}} (docs/contracts.md §1) ----

class ApiError(Exception):
    def __init__(self, status: int, code: str, message: str):
        self.status, self.code, self.message = status, code, message


def _error(status: int, code: str, message: str) -> JSONResponse:
    return JSONResponse(status_code=status, content={"error": {"code": code, "message": message}})


@app.exception_handler(ApiError)
def _api_error(_: Request, exc: ApiError):
    return _error(exc.status, exc.code, exc.message)


@app.exception_handler(AIUnavailable)
def _ai_unavailable(_: Request, exc: AIUnavailable):
    return _error(502, "ai_unavailable", str(exc) or "The AI model is unavailable.")


@app.exception_handler(RequestValidationError)
def _validation(_: Request, exc: RequestValidationError):
    fields = ", ".join(".".join(str(p) for p in e["loc"][1:]) or "body" for e in exc.errors())
    return _error(422, "invalid_input", f"Invalid request: {fields}")


@app.exception_handler(StarletteHTTPException)
def _http(_: Request, exc: StarletteHTTPException):
    codes = {401: "unauthorized", 404: "not_found", 405: "method_not_allowed"}
    return _error(exc.status_code, codes.get(exc.status_code, "error"), str(exc.detail))


# ---- Routes ----

@app.get("/health")
def health(settings: Settings = Depends(get_settings)) -> dict:
    return {"ok": True, "service": "ai", "provider": settings.ai_provider, "fallback": fallback_name(settings)}


@app.get("/ping", dependencies=protected)
def ping() -> dict:
    """Authenticated no-op, used to check the API ↔ AI service wiring."""
    return {"ok": True}


@app.post("/extract", dependencies=protected, response_model=ExtractResponse)
async def extract(
    file: UploadFile = File(...),
    expected_doc_type: Literal["tax_certificate", "bank_proof"] = Form(...),
    provider: Provider = Depends(get_provider),
) -> ExtractResponse:
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise ApiError(413, "file_too_large", "The file is larger than 5 MB.")
    if not data.startswith(b"%PDF"):
        raise ApiError(422, "invalid_input", "The file is not a PDF.")
    try:
        pdf = read_pdf(data)
    except InvalidPdf as exc:
        raise ApiError(422, "invalid_input", str(exc)) from exc

    hidden = HiddenText(found=bool(pdf.hidden_reasons), reasons=pdf.hidden_reasons, snippets=pdf.hidden_snippets)
    if pdf.is_scanned:
        # P0: no text to read, so no model call. Every field is null; the API's confidence check sends it to review.
        nulls = {f: FieldValue(value=None, confidence=0) for f in FIELDS_BY_DOC_TYPE[expected_doc_type]}
        meta = Meta(model="none", prompt_version=0, latency_ms=0, input_tokens=0, output_tokens=0)
        return ExtractResponse(doc_type_detected=expected_doc_type, is_scanned=True, hidden_text=hidden,
                               fields=nulls, meta=meta)

    # The model only ever sees the visible text, never the hidden spans or the form values.
    result, meta = await run_in_threadpool(provider.extract, pdf.visible_text, expected_doc_type)
    return ExtractResponse(
        doc_type_detected=result.doc_type_detected,
        is_scanned=False,
        hidden_text=hidden,
        fields=dict(result.fields),
        meta=meta,
    )


@app.post("/judge/name-match", dependencies=protected, response_model=NameMatchResponse)
def judge_name_match(req: NameMatchRequest, provider: Provider = Depends(get_provider)) -> NameMatchResponse:
    result, meta = provider.judge(req)
    return NameMatchResponse(**result.model_dump(), meta=meta)


@app.post("/draft-message", dependencies=protected, response_model=DraftResponse)
def draft_message(req: DraftRequest, provider: Provider = Depends(get_provider)) -> DraftResponse:
    result, meta = provider.draft(req)
    return DraftResponse(**result.model_dump(), meta=meta)
