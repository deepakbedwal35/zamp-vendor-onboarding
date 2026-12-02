import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import app

SAMPLES = Path(__file__).resolve().parents[3] / "samples"
TOKEN = {"X-Internal-Token": "test-token"}

SCENARIOS = {s["key"]: s for s in json.loads((SAMPLES / "scenarios.json").read_text())}


def sample_pdf(key: str) -> bytes:
    """One of the generated synthetic invoices, read as real bytes."""
    return (SAMPLES / "pdfs" / f"{key}.pdf").read_bytes()


@pytest.fixture
def client():
    app.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None, ai_provider="mock", ai_internal_token="test-token"
    )
    yield TestClient(app)
    app.dependency_overrides.clear()
