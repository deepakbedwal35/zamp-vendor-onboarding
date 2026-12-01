"""SIMULATED AI: deterministic mock provider (AI_PROVIDER=mock).

Used by tests, CI and offline demos. It makes every sample scenario behave as expected
without an API key (docs/contracts.md §1 "Mock provider"). It is not a real model.
"""

import re

from app.prompts import load_prompt
from app.schemas import EXTRACTION_MODEL, DraftRequest, DraftResult, Meta, NameMatchRequest, NameMatchResult

LABELS = {
    "gstin": "GSTIN",
    "legal_name": "Legal Name",
    "trade_name": "Trade Name",
    "state": "State",
    "account_holder": "Account Holder",
    "account_number": "Account Number",
    "ifsc": "IFSC",
    "bank_name": "Bank",
}


def _norm(name: str) -> str:
    return re.sub(r"\s+", " ", re.sub(r"[^\w\s]", " ", name.upper())).strip()


# Recorded verdicts for the sample scenarios; any other pair is "unsure".
KNOWN_PAIRS: dict[frozenset[str], tuple[str, float, str]] = {
    frozenset({"SRI LAKSHMI ENTERPRISES", "SHRI LAXMI ENTERPRISES"}): (
        "same_entity", 0.92, "Sri/Shri and Lakshmi/Laxmi are spelling variants of the same name."),
    frozenset({"SUNRISE TRADERS PRIVATE LIMITED", "RAHUL SHARMA"}): (
        "individual_person", 0.9, "The account holder is an individual person, not the company."),
    frozenset({"SUNRISE TRADERS", "RAHUL SHARMA"}): (
        "individual_person", 0.9, "The account holder is an individual person, not the company."),
}


def _meta(prompt_name: str) -> Meta:
    return Meta(model="mock", prompt_version=load_prompt(prompt_name).version,
                latency_ms=0, input_tokens=0, output_tokens=0)


class MockProvider:
    name = "mock"

    def extract(self, text: str, doc_type: str):
        fields = {}
        for name in EXTRACTION_MODEL[doc_type].model_fields["fields"].annotation.model_fields:
            m = re.search(rf"^{re.escape(LABELS[name])}:[ \t]*(.+)$", text, re.M)
            fields[name] = {"value": m.group(1).strip(), "confidence": 0.95} if m else {"value": None, "confidence": 0}
        upper = text.upper()
        if "GST REGISTRATION CERTIFICATE" in upper:
            detected = "tax_certificate"
        elif "ACCOUNT CONFIRMATION LETTER" in upper or "ACCOUNT NUMBER:" in upper:
            detected = "bank_proof"
        else:
            detected = "other"
        result = EXTRACTION_MODEL[doc_type].model_validate({"doc_type_detected": detected, "fields": fields})
        return result, _meta("extract")

    def judge(self, req: NameMatchRequest) -> tuple[NameMatchResult, Meta]:
        known = KNOWN_PAIRS.get(frozenset({_norm(req.name_a), _norm(req.name_b)}))
        verdict, confidence, reasoning = known or ("unsure", 0.5, "The names differ and the mock cannot judge this pair.")
        return NameMatchResult(verdict=verdict, confidence=confidence, reasoning=reasoning), _meta("judge_name")

    def draft(self, req: DraftRequest) -> tuple[DraftResult, Meta]:
        items = "\n".join(f"- {item.text}" for item in req.action_items)
        body = (
            f"Dear {req.merchant_first_name},\n\n"
            "Thank you for applying to Payvora. We have reviewed the details and documents you sent, "
            "and we need a little more from you before we can continue with your application:\n\n"
            f"{items}\n\n"
            "You can make these changes and resubmit from your Payvora dashboard at any time. "
            "If anything is unclear, just reply to this message and our team will help.\n\n"
            "Payvora Onboarding Team"
        )
        result = DraftResult(
            subject="Action needed on your Payvora application",
            body=body,
            covered_action_ids=[item.id for item in req.action_items],
        )
        return result, _meta("draft_message")
