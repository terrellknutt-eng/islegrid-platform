from unittest.mock import patch

import psycopg
from fastapi.testclient import TestClient
from islegrid_api.config import Settings
from islegrid_api.main import create_app


def client(**overrides: object) -> TestClient:
    return TestClient(create_app(Settings(_env_file=None, **overrides)))


def test_liveness_is_independent_of_database() -> None:
    response = client().get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "service": "islegrid-api"}


def test_readiness_requires_database() -> None:
    assert client(database_url=None).get("/ready").status_code == 503


def test_readiness_does_not_leak_database_secrets() -> None:
    with patch("islegrid_api.main.psycopg.connect", side_effect=psycopg.OperationalError("secret")):
        response = client(database_url="postgresql://secret").get("/ready")
    assert response.status_code == 503
    assert "secret" not in response.text


def test_cors_only_allows_configured_origins() -> None:
    api = client()
    allowed = api.get("/health", headers={"Origin": "http://127.0.0.1:3000"})
    denied = api.get("/health", headers={"Origin": "https://untrusted.example"})
    assert allowed.headers["access-control-allow-origin"] == "http://127.0.0.1:3000"
    assert "access-control-allow-origin" not in denied.headers
