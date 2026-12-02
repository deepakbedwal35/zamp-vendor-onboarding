"""SIMULATED AI: a deterministic mock provider (AI_PROVIDER=mock).

Used by tests, CI and offline demos, so the whole system runs with no API key and no
network. It reads the labelled lines of the synthetic invoices in `samples/` with plain
regular expressions. It is not a model and makes no attempt to be one: its value is
that every scenario behaves identically on every run, so a failure is always a real
change in the rules rather than a model having a different day.
"""

import re

from app.prompts import load_prompt
from app.schemas import (
    DraftRequest,
    DraftResult,
    InvoiceExtraction,
    Meta,
    VendorNameRequest,
    VendorNameResult,
)

#: Label printed on the synthetic invoices -> the field it supplies.
LABELS: dict[str, str] = {
    "invoiceNumber": "Invoice No",
    "invoiceDate": "Invoice Date",
    "dueDate": "Due Date",
    "vendorName": "Vendor",
    "vendorTaxId": "GSTIN",  # the label the synthetic invoices print for a tax id
    "poReference": "PO Reference",
    "currency": "Currency",
    "subtotal": "Subtotal",
    "tax": "Tax",
    "total": "Total",
    "bankAccountLast4": "Account ending",
}

#: A line-item row: description | qty | unit price | amount, pipe-separated.
LINE_ROW = re.compile(r"^ITEM\s*\|([^|]*)\|([^|]*)\|([^|]*)\|(.*)$", re.M)
PAGE_MARKER = re.compile(r"^=== page (\d+) ===$", re.M)


def _norm(name: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", name.upper())).strip()


#: Verdicts the mock knows. Any other pair is honestly "unsure", which sends the
#: invoice to a person rather than inventing an answer.
KNOWN_PAIRS: dict[frozenset[str], tuple[str, float, str]] = {
    frozenset({"NORTHWIND SUPPLIES PRIVATE LIMITED COMPANY", "NORTHWIND SUPPLIES PRIVATE LIMITED"}): (
        "same_entity", 0.93, "The names differ only by a trailing 'Company'."),
    frozenset({"NORTHWIND SUPPLIES PVT LTD", "NORTHWIND SUPPLIES PRIVATE LIMITED"}): (
        "same_entity", 0.95, "'Pvt Ltd' is the abbreviation of 'Private Limited'."),
    frozenset({"SOUTHWIND SUPPLIES PRIVATE LIMITED", "NORTHWIND SUPPLIES PRIVATE LIMITED"}): (
        "different_entity", 0.94, "The distinctive word differs: Southwind against Northwind."),
}


def _meta(prompt_name: str) -> Meta:
    return Meta(
        model="mock",
        prompt_version=load_prompt(prompt_name).version,
        latency_ms=0,
        input_tokens=0,
        output_tokens=0,
    )


def _page_of(text: str, index: int) -> int:
    """Which page a character offset falls on, from the page markers in the text."""
    page = 1
    for m in PAGE_MARKER.finditer(text):
        if m.start() > index:
            break
        page = int(m.group(1))
    return page


class MockProvider:
    name = "mock"

    def extract(self, text: str) -> tuple[InvoiceExtraction, Meta]:
        fields = {}
        for name, label in LABELS.items():
            m = re.search(rf"^{re.escape(label)}\s*:[ \t]*(.+)$", text, re.M)
            if not m:
                fields[name] = {"value": None, "confidence": 0}
                continue
            fields[name] = {
                "value": m.group(1).strip(),
                # Deliberately not 1.0: a reading is never certain, and the rules
                # treat anything under the trusted threshold as needing a person.
                "confidence": 0.95,
                "provenance": {
                    "page": _page_of(text, m.start()),
                    "snippet": m.group(0).strip(),
                    "source": "text_layer",
                },
            }

        line_items = []
        for row in LINE_ROW.finditer(text):
            description, quantity, unit_price, amount = (c.strip() for c in row.groups())
            line_items.append({
                "description": {"value": description or None, "confidence": 0.95 if description else 0},
                "quantity": {"value": quantity or None, "confidence": 0.95 if quantity else 0},
                "unitPrice": {"value": unit_price or None, "confidence": 0.95 if unit_price else 0},
                "amount": {"value": amount or None, "confidence": 0.95 if amount else 0},
            })

        result = InvoiceExtraction.model_validate({"fields": fields, "line_items": line_items})
        return result, _meta("extract")

    def judge(self, req: VendorNameRequest) -> tuple[VendorNameResult, Meta]:
        known = KNOWN_PAIRS.get(frozenset({_norm(req.name_a), _norm(req.name_b)}))
        verdict, confidence, reasoning = known or (
            "unsure", 0.5, "The names differ and the mock provider cannot judge this pair.",
        )
        return VendorNameResult(verdict=verdict, confidence=confidence, reasoning=reasoning), _meta("judge_vendor_name")

    def draft(self, req: DraftRequest) -> tuple[DraftResult, Meta]:
        items = "\n".join(f"- {item.text}" for item in req.action_items)
        reference = f" {req.invoice_number}" if req.invoice_number else ""
        opening = {
            "HOLD": "is on hold while we clear up the following",
            "REJECTED": "cannot be processed as it stands, for the following reasons",
            "APPROVED": "has passed our checks. For future invoices, please note the following",
        }[req.status]
        body = (
            f"Dear {req.vendor_name},\n\n"
            f"Thank you for sending invoice{reference}. It {opening}:\n\n"
            f"{items}\n\n"
            "Once we have this, the invoice will continue through our normal payment process. "
            "If anything here is unclear, reply to this message and our accounts payable team "
            "will help you sort it out.\n\n"
            "Accounts Payable"
        )
        result = DraftResult(
            subject=f"About invoice{reference}" if reference else "About your recent invoice",
            body=body,
            covered_action_ids=[item.id for item in req.action_items],
        )
        return result, _meta("draft_message")
