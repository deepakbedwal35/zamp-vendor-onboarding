"""Request/response schemas for the AI service.

extra="forbid" everywhere: a model that invents a key is rejected rather than having
the extra key quietly ignored. Every value the model returns is a *string*; parsing
amounts, dates and currencies is the rules engine's job, in code, so a malformed value
becomes "not read" instead of a number nobody checked.
"""

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

Verdict = Literal["same_entity", "different_entity", "unsure"]
Status = Literal["APPROVED", "HOLD", "REJECTED"]
HiddenReason = Literal["white_text", "tiny_font", "off_page", "rendered_invisible"]

#: The invoice header fields the model is asked to read. Order is the order they are
#: listed in the prompt, so a change here changes the prompt and must bump its version.
INVOICE_FIELDS: tuple[str, ...] = (
    "invoiceNumber",
    "invoiceDate",
    "dueDate",
    "vendorName",
    "vendorTaxId",
    "poReference",
    "currency",
    "subtotal",
    "tax",
    "total",
    "bankAccountLast4",
)

MAX_LINE_ITEMS = 200


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Meta(Strict):
    model: str
    prompt_version: int
    latency_ms: int
    input_tokens: int
    output_tokens: int


class Provenance(Strict):
    """Where on the document a value was read from, so a reviewer can check it."""

    page: int | None = Field(default=None, ge=1, le=100)
    snippet: str | None = Field(default=None, max_length=300)
    source: Literal["text_layer", "ocr", "inferred"] | None = None


class FieldValue(Strict):
    value: str | None
    confidence: float = Field(ge=0, le=1)
    provenance: Provenance | None = None

    @model_validator(mode="after")
    def null_means_zero_confidence(self) -> "FieldValue":
        """A model that returns null with high confidence is contradicting itself."""
        if self.value is None or not self.value.strip():
            self.value, self.confidence = None, 0.0
        return self


class BoolValue(Strict):
    value: bool | None
    confidence: float = Field(ge=0, le=1)


class LineItemFields(Strict):
    """One row of the invoice's line-item table. Every field optional: real invoices
    bundle, omit quantities, and price per lot rather than per unit."""

    description: FieldValue | None = None
    quantity: FieldValue | None = None
    unitPrice: FieldValue | None = None
    amount: FieldValue | None = None
    taxRate: FieldValue | None = None
    taxInclusive: BoolValue | None = None


class InvoiceExtraction(Strict):
    """What the model must return for an invoice."""

    fields: dict[str, FieldValue]
    line_items: list[LineItemFields] = Field(default_factory=list, max_length=MAX_LINE_ITEMS)

    @model_validator(mode="after")
    def only_known_fields(self) -> "InvoiceExtraction":
        """Drop anything the prompt did not ask for, and fill in anything it did.

        Keeping the key set fixed means the rules downstream can rely on a field
        being present-and-null rather than having to tell absent from unread.
        """
        self.fields = {
            name: self.fields.get(name) or FieldValue(value=None, confidence=0.0)
            for name in INVOICE_FIELDS
        }
        return self


class HiddenText(Strict):
    found: bool
    reasons: list[HiddenReason]
    snippets: list[str] = Field(max_length=5)


class ExtractResponse(Strict):
    is_scanned: bool
    hidden_text: HiddenText
    fields: dict[str, FieldValue]
    line_items: list[LineItemFields]
    meta: Meta


class VendorNameRequest(Strict):
    name_a: str = Field(min_length=1, max_length=200)
    name_b: str = Field(min_length=1, max_length=200)
    also_known_as: list[str] = Field(default_factory=list, max_length=10)


class VendorNameResult(Strict):
    """What the model must return for a vendor-name judgment."""

    verdict: Verdict
    confidence: float = Field(ge=0, le=1)
    reasoning: str = Field(min_length=1, max_length=600)


class VendorNameResponse(VendorNameResult):
    meta: Meta


class ActionItem(Strict):
    id: str = Field(min_length=1, max_length=100)
    text: str = Field(min_length=1, max_length=500)


class DraftRequest(Strict):
    vendor_name: str = Field(min_length=1, max_length=200)
    invoice_number: str | None = Field(default=None, max_length=100)
    status: Status
    action_items: list[ActionItem] = Field(min_length=1, max_length=20)


class DraftResult(Strict):
    """What the model must return for a vendor message draft."""

    subject: str = Field(min_length=1, max_length=200)
    body: str = Field(min_length=1, max_length=3000)
    covered_action_ids: list[str]


class DraftResponse(DraftResult):
    meta: Meta
