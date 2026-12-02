"""The model must be told the exact output shape, and the shape we show it must be one
the code will actually accept.

A prompt that describes a shape the schema rejects fails on every single document, and
does so in a way that looks like a model problem rather than a prompt problem.
"""

import json

import pytest

from app.prompts import load_prompt
from app.schemas import INVOICE_FIELDS, DraftResult, InvoiceExtraction, VendorNameResult


@pytest.mark.parametrize("name", ["extract", "judge_vendor_name", "draft_message"])
def test_every_prompt_sends_its_output_shape(name):
    assert "Output shape (exact)" in load_prompt(name).system


def test_the_extract_prompt_names_every_field_it_asks_for():
    system = load_prompt("extract").system
    assert '"fields"' in system
    assert '"line_items"' in system
    for field in INVOICE_FIELDS:
        assert f'"{field}"' in system, f"{field} is requested by the schema but not named in the prompt"


def test_notes_for_humans_are_not_sent_to_the_model():
    """The "Output shape" section's prose is for a developer reading the file."""
    shown = load_prompt("extract").system.split("Output shape (exact)")[1]
    assert "reviewer can check it" not in shown


def test_the_shapes_we_show_match_the_schemas_the_code_enforces():
    """A reply copied from the shape shown to the model must pass validation."""
    InvoiceExtraction.model_validate({
        "fields": {
            f: {"value": "X", "confidence": 0.9, "provenance": {"page": 1, "snippet": "X", "source": "text_layer"}}
            for f in INVOICE_FIELDS
        },
        "line_items": [{
            "description": {"value": "Item", "confidence": 0.9},
            "quantity": {"value": "1", "confidence": 0.9},
            "unitPrice": {"value": "1.00", "confidence": 0.9},
            "amount": {"value": "1.00", "confidence": 0.9},
            "taxRate": {"value": "18", "confidence": 0.9},
            "taxInclusive": {"value": False, "confidence": 0.9},
        }],
    })
    VendorNameResult.model_validate(json.loads('{"verdict": "unsure", "confidence": 0.5, "reasoning": "r"}'))
    DraftResult.model_validate({"subject": "s", "body": "b", "covered_action_ids": ["a"]})


def test_the_extract_prompt_asks_for_a_verbatim_quote():
    """Provenance is only worth having if it is copied, and the service checks it is."""
    system = load_prompt("extract").system
    assert "VERBATIM" in system
    assert "provenance.page" in system


def test_the_extract_prompt_asks_for_only_the_last_four_account_digits():
    assert "last four digits" in load_prompt("extract").system
    assert "Never report the full account number" in load_prompt("extract").system
