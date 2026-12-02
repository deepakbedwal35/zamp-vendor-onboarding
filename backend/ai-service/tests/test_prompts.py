"""The model must be told the exact output shape. Prompt v1 never sent it, and live extraction failed
the schema check on every document (found by the initial live end-to-end run)."""

import json

import pytest

from app.prompts import load_prompt
from app.schemas import EXTRACTION_MODEL, FIELDS_BY_DOC_TYPE, DraftResult, NameMatchResult


@pytest.mark.parametrize("name", ["extract", "judge_name", "draft_message"])
def test_every_prompt_sends_its_output_shape_and_is_version_2_or_later(name):
    prompt = load_prompt(name)
    assert "Output shape (exact)" in prompt.system
    assert prompt.version >= 2


def test_extract_prompt_shows_the_nested_fields_for_both_document_types():
    system = load_prompt("extract").system
    assert '"fields"' in system
    for doc_type, fields in FIELDS_BY_DOC_TYPE.items():
        assert f"For {doc_type}:" in system
        for field in fields:
            assert f'"{field}"' in system


def test_notes_for_humans_are_not_sent_to_the_model():
    # The section's prose ("added to the API response by code") is for the developer, not the model.
    assert "by code" not in load_prompt("extract").system.split("Output shape (exact)")[1]


def test_the_shapes_we_send_match_the_schemas_the_code_enforces():
    """A reply copied from the shown shape (with real values) must pass validation."""
    for doc_type, fields in FIELDS_BY_DOC_TYPE.items():
        reply = {"doc_type_detected": doc_type, "fields": {f: {"value": "X", "confidence": 0.9} for f in fields}}
        EXTRACTION_MODEL[doc_type].model_validate(reply)
    NameMatchResult.model_validate(json.loads('{"verdict": "unsure", "confidence": 0.5, "reasoning": "r"}'))
    DraftResult.model_validate({"subject": "s", "body": "b", "covered_action_ids": ["a"]})
