"""Request/response schemas (docs/contracts.md §1). extra="forbid" everywhere: unknown keys are rejected."""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

DocType = Literal["tax_certificate", "bank_proof"]
EntityType = Literal["sole_proprietor", "partnership", "company"]
Verdict = Literal["same_entity", "different_entity", "individual_person", "unsure"]

FIELDS_BY_DOC_TYPE: dict[str, tuple[str, ...]] = {
    "tax_certificate": ("gstin", "legal_name", "trade_name", "state"),
    "bank_proof": ("account_holder", "account_number", "ifsc", "bank_name"),
}


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Meta(Strict):
    model: str
    prompt_version: int
    latency_ms: int
    input_tokens: int
    output_tokens: int


class FieldValue(Strict):
    value: str | None
    confidence: float = Field(ge=0, le=1)

    @model_validator(mode="after")
    def null_means_zero_confidence(self) -> "FieldValue":
        if self.value is None or not self.value.strip():
            self.value, self.confidence = None, 0.0
        return self


class TaxCertificateFields(Strict):
    gstin: FieldValue
    legal_name: FieldValue
    trade_name: FieldValue
    state: FieldValue


class BankProofFields(Strict):
    account_holder: FieldValue
    account_number: FieldValue
    ifsc: FieldValue
    bank_name: FieldValue


class TaxCertificateExtraction(Strict):
    """What the model must return for a GST certificate."""

    doc_type_detected: Literal["tax_certificate", "bank_proof", "other"]
    fields: TaxCertificateFields


class BankProofExtraction(Strict):
    """What the model must return for a bank proof."""

    doc_type_detected: Literal["tax_certificate", "bank_proof", "other"]
    fields: BankProofFields


EXTRACTION_MODEL = {"tax_certificate": TaxCertificateExtraction, "bank_proof": BankProofExtraction}


class HiddenText(Strict):
    found: bool
    reasons: list[Literal["white_text", "tiny_font", "off_page"]]
    snippets: list[str] = Field(max_length=3)


class ExtractResponse(Strict):
    doc_type_detected: Literal["tax_certificate", "bank_proof", "other"]
    is_scanned: bool
    hidden_text: HiddenText
    fields: dict[str, FieldValue]
    meta: Meta


class NameMatchRequest(Strict):
    name_a: str = Field(min_length=1, max_length=200)
    name_b: str = Field(min_length=1, max_length=200)
    entity_type: EntityType


class NameMatchResult(Strict):
    """What the model must return for a name judgment."""

    verdict: Verdict
    confidence: float = Field(ge=0, le=1)
    reasoning: str = Field(min_length=1, max_length=600)


class NameMatchResponse(NameMatchResult):
    meta: Meta


class ActionItem(Strict):
    id: str = Field(min_length=1, max_length=100)
    text: str = Field(min_length=1, max_length=500)


class DraftRequest(Strict):
    merchant_first_name: str = Field(min_length=1, max_length=60)
    status: Literal["PENDING", "REJECTED", "APPROVED"]
    action_items: list[ActionItem] = Field(min_length=1, max_length=20)


class DraftResult(Strict):
    """What the model must return for a message draft."""

    subject: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=3000)
    covered_action_ids: list[str]


class DraftResponse(DraftResult):
    meta: Meta
