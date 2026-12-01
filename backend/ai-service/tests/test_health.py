import pytest
from fastapi.testclient import TestClient

from app.config import Settings, get_settings
from app.main import app


@pytest.fixture
def client():
    app.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None, ai_provider="mock", ai_internal_token="test-token"
    )
    yield TestClient(app)
    app.dependency_overrides.clear()


def test_health_is_public(client):
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json() == {"ok": True, "service": "ai", "provider": "mock", "fallback": None}


def test_protected_route_rejects_missing_token(client):
    assert client.get("/ping").status_code == 401


def test_protected_route_rejects_wrong_token(client):
    assert client.get("/ping", headers={"X-Internal-Token": "nope"}).status_code == 401


def test_protected_route_accepts_correct_token(client):
    res = client.get("/ping", headers={"X-Internal-Token": "test-token"})
    assert res.status_code == 200


def test_fails_closed_when_no_token_configured():
    app.dependency_overrides[get_settings] = lambda: Settings(_env_file=None, ai_internal_token="")
    try:
        res = TestClient(app).get("/ping", headers={"X-Internal-Token": ""})
        assert res.status_code == 401
    finally:
        app.dependency_overrides.clear()
