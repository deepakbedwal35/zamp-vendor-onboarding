from fastapi import Depends, FastAPI, File, Request, UploadFile
from fastapi.exceptions import RequestValidationError
from fastapi.concurrency import run_in_threadpool
from fastapi.responses import JSONResponse
from starlette.exceptions import HTTPException as StarletteHTTPException

from app.config import Settings, get_settings
from app.detectors.pdf_text import InvalidPdf, read_pdf, snippet_is_real
from app.providers import AIUnavailable, Provider, fallback_name, get_provider
from app.schemas import (
    INVOICE_FIELDS,
    DraftRequest,
    DraftResponse,
    ExtractResponse,
    FieldValue,
    HiddenText,
    InvoiceExtraction,
    Meta,
    VendorNameRequest,
    VendorNameResponse,
)
from app.security import require_internal_token

MAX_UPLOAD_BYTES = 10 * 1024 * 1024

app = FastAPI(title="InvoiceCheck AI service", version="1.0.0")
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


def _verify_citations(result: InvoiceExtraction, source_text: str) -> InvoiceExtraction:
    """Drop any provenance snippet the model did not actually copy from the document.

    The model is asked to quote the line a value came from so a reviewer can check it.
    A quote it invented looks exactly like evidence while being worth less than none,
    so each one is checked against the real text here, in code. The value itself is
    kept — a good reading with a bad citation is still a reading — but its confidence
    is capped, because a model that fabricated the quote may have fabricated the value.
    """
    for field in result.fields.values():
        if field.provenance is None or field.value is None:
            continue
        if not snippet_is_real(field.provenance.snippet, source_text):
            field.provenance.snippet = None
            field.confidence = min(field.confidence, 0.5)
    return result


@app.post("/extract", dependencies=protected, response_model=ExtractResponse)
async def extract(
    file: UploadFile = File(...),
    provider: Provider = Depends(get_provider),
) -> ExtractResponse:
    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise ApiError(413, "file_too_large", "The file is larger than 10 MB.")
    if not data.startswith(b"%PDF"):
        raise ApiError(422, "invalid_input", "The file is not a PDF.")
    try:
        pdf = read_pdf(data)
    except InvalidPdf as exc:
        raise ApiError(422, "invalid_input", str(exc)) from exc

    hidden = HiddenText(
        found=bool(pdf.hidden_reasons),
        reasons=pdf.hidden_reasons,
        snippets=pdf.hidden_snippets,
    )

    if pdf.is_scanned:
        # No text layer, so there is nothing for a text model to read. Rather than
        # send an image to a model that cannot see it, every field comes back unread
        # and the rules record the document as a scan needing a person. Real OCR
        # would be wired in here; this is the honest placeholder, not a pretence.
        nulls = {name: FieldValue(value=None, confidence=0) for name in INVOICE_FIELDS}
        meta = Meta(model="none", prompt_version=0, latency_ms=0, input_tokens=0, output_tokens=0)
        return ExtractResponse(
            is_scanned=True, hidden_text=hidden, fields=nulls, line_items=[], meta=meta,
        )

    # The model is given the visible text only: the hidden spans have already been
    # stripped by code, so the text aimed at the model never reaches it.
    result, meta = await run_in_threadpool(provider.extract, pdf.visible_text)
    result = _verify_citations(result, pdf.visible_text)
    return ExtractResponse(
        is_scanned=False,
        hidden_text=hidden,
        fields=result.fields,
        line_items=result.line_items,
        meta=meta,
    )


@app.post("/judge/vendor-name", dependencies=protected, response_model=VendorNameResponse)
def judge_vendor_name(req: VendorNameRequest, provider: Provider = Depends(get_provider)) -> VendorNameResponse:
    result, meta = provider.judge(req)
    return VendorNameResponse(**result.model_dump(), meta=meta)


@app.post("/draft-message", dependencies=protected, response_model=DraftResponse)
def draft_message(req: DraftRequest, provider: Provider = Depends(get_provider)) -> DraftResponse:
    result, meta = provider.draft(req)
    return DraftResponse(**result.model_dump(), meta=meta)
