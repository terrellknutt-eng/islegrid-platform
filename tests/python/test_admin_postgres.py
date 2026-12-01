"""Opt-in integration test against a disposable local database created by the runner."""

import os

import psycopg
import pytest
from fastapi.testclient import TestClient
from islegrid_api.config import Settings
from islegrid_api.main import create_app


def test_admin_persists_across_instances_and_keeps_private():
    url = os.environ.get("ISLEGRID_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Run scripts/test-admin-postgres.py for isolated PostGIS verification")
    settings = Settings(_env_file=None, environment="development", database_url=url)

    def client():
        return TestClient(create_app(settings))

    def headers(api, role):
        response = api.post("/internal/auth/dev-session", json={"role": role})
        assert response.status_code == 200
        return {"Authorization": "Bearer " + response.json()["access_token"]}

    first = client()
    assert first.get("/ready").status_code == 200
    editor = headers(first, "data_editor")
    assert first.get("/internal/venues", headers=editor).json() == []
    payload = {
        "name": "SYNTHETIC persistence test (not a real venue)",
        "country_id": "JAM",
        "region": "test",
        "category": "test",
        "coordinates": [-76.8, 18.0],
        "source_url": "https://example.invalid/test",
        "data_kind": "synthetic",
    }
    response = first.post(
        "/internal/uploads",
        headers=editor,
        json={
            "format": "csv",
            "country_id": "JAM",
            "data_kind": "synthetic",
            "default_source_url": payload["source_url"],
            "content": "name,longitude,latitude\nSYNTHETIC persistence test,-76.8,18.0",
        },
    )
    assert response.status_code == 201
    assert response.json()["imported_count"] == 1
    identity = response.json()["venues"][0]["id"]
    second = client()
    admin = headers(second, "administrator")
    reviewer = headers(second, "reviewer")
    assert second.get("/internal/venues", headers=admin).json()[0]["id"] == identity
    assert (
        second.patch(
            f"/internal/venues/{identity}", headers=reviewer, json={"name": "Not permitted"}
        ).status_code
        == 403
    )
    assert (
        second.post(
            f"/internal/candidates/{identity}/review",
            headers=reviewer,
            json={"action": "approve", "notes": "Synthetic test only"},
        ).status_code
        == 200
    )
    release = {"country_id": "JAM", "version": "test-v1", "notes": "Synthetic snapshot test"}
    assert second.post("/internal/releases/publish", headers=admin, json=release).status_code == 201
    assert second.post("/internal/releases/publish", headers=admin, json=release).status_code == 409
    assert (
        first.patch(
            f"/internal/venues/{identity}", headers=editor, json={"coordinates": [-76.81, 18.01]}
        ).status_code
        == 200
    )
    assert (
        second.get("/internal/venues", headers=admin).json()[0]["verification_status"] == "pending"
    )
    with psycopg.connect(url) as connection:
        point = connection.execute(
            "SELECT extensions.st_x(geom),extensions.st_y(geom) "
            "FROM islegrid_private.admin_venues WHERE id=%s",
            (identity,),
        ).fetchone()
        assert point == (-76.81, 18.01)
        snapshot = connection.execute(
            "SELECT snapshot FROM islegrid_private.admin_releases"
        ).fetchone()[0]
        assert snapshot[0]["coordinates"] == [-76.8, 18.0]
        assert (
            connection.execute("SELECT count(*) FROM islegrid_private.admin_audit").fetchone()[0]
            == 3
        )
        assert connection.execute(
            "SELECT has_table_privilege('islegrid_admin_backend', "
            "'islegrid_private.admin_venues', 'SELECT,INSERT,UPDATE')"
        ).fetchone()[0]
        assert not connection.execute(
            "SELECT has_table_privilege('islegrid_admin_backend', "
            "'islegrid_private.admin_releases', 'DELETE')"
        ).fetchone()[0]
        connection.execute("SET ROLE authenticated")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            with connection.transaction():
                connection.execute("SELECT * FROM islegrid_private.admin_venues")
        connection.execute("RESET ROLE")
        connection.execute("SET ROLE anon")
        with pytest.raises(psycopg.errors.InsufficientPrivilege):
            connection.execute("SELECT * FROM islegrid_private.admin_venues")


def test_canonical_promotion_and_dataset_grants(monkeypatch):
    import io
    import json
    from pathlib import Path

    from islegrid_api import auth

    url = os.environ.get("ISLEGRID_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Use isolated database runner")
    dataset = "c20f3633-155d-54b3-abf6-4d41ed61f9e4"
    source = "62bb0b37-3985-5e87-8b99-e5322ea0b5f0"
    country = "fb31fd9a-00a8-5848-ad9a-02ecc95075b2"
    with psycopg.connect(url) as conn:
        conn.execute(Path("database/seeds/development.sql").read_text())
    identity = {
        "id": "synthetic-test-user",
        "email": "test@example.invalid",
        "app_metadata": {"islegrid_role": "administrator"},
    }
    monkeypatch.setattr(auth, "urlopen", lambda *a, **kw: io.StringIO(json.dumps(identity)))
    api = TestClient(
        create_app(
            Settings(
                _env_file=None,
                environment="development",
                database_url=url,
                internal_auth_mode="supabase",
                supabase_url="http://127.0.0.1:54321",
                supabase_publishable_key="test",
            )
        )
    )
    headers = {"Authorization": "Bearer synthetic-test-token"}
    candidate = {
        "dataset_id": dataset,
        "country_id": "ZZ",
        "name": "SYNTHETIC scoped candidate",
        "region": "test",
        "category": "test",
        "coordinates": [0.004, 0.004],
        "data_kind": "synthetic",
        "source_url": "https://example.invalid/islegrid/synthetic/v1",
    }
    created = api.post("/internal/venues", headers=headers, json=candidate)
    assert created.status_code == 201
    key = created.json()["id"]
    identity["app_metadata"] = {"islegrid_role": "data_editor", "islegrid_dataset_ids": []}
    assert api.get("/internal/venues", headers=headers).json() == []
    assert (
        api.patch(f"/internal/venues/{key}", headers=headers, json={"name": "Denied"}).status_code
        == 404
    )
    assert api.post("/internal/venues", headers=headers, json=candidate).status_code == 403
    identity["app_metadata"]["islegrid_dataset_ids"] = [dataset]
    assert len(api.get("/internal/venues", headers=headers).json()) == 1
    assert (
        api.post(
            f"/internal/candidates/{key}/review",
            headers=headers,
            json={"action": "approve", "notes": "test"},
        ).status_code
        == 403
    )
    identity["app_metadata"]["islegrid_role"] = "reviewer"
    assert (
        api.post(
            f"/internal/candidates/{key}/review",
            headers=headers,
            json={"action": "approve", "notes": "Synthetic review"},
        ).status_code
        == 200
    )
    identity["app_metadata"] = {"islegrid_role": "administrator"}
    assert (
        api.post(
            "/internal/releases/publish",
            headers=headers,
            json={"country_id": "ZZ", "version": "scope-v1", "notes": "Synthetic only"},
        ).status_code
        == 201
    )
    promotion = {
        "country_code": "ZZ",
        "version": "scope-v1",
        "dataset_id": dataset,
        "country_id": country,
        "source_id": source,
        "observed_at": "2026-01-01T00:00:00Z",
        "confidence": 0,
        "method": "Deterministic synthetic test",
    }
    assert (
        api.post(
            "/internal/releases/promote", headers=headers, json={**promotion, "source_id": country}
        ).status_code
        == 409
    )
    response = api.post("/internal/releases/promote", headers=headers, json=promotion)
    assert response.status_code == 201, response.text
    assert response.json()["promoted_count"] == 1
    assert (
        api.post("/internal/releases/promote", headers=headers, json=promotion).status_code == 409
    )
    assert api.delete(f"/internal/venues/{key}", headers=headers).status_code == 204
    assert key not in {v["id"] for v in api.get("/internal/venues", headers=headers).json()}
    assert (
        api.post(
            f"/internal/candidates/{key}/review",
            headers=headers,
            json={"action": "approve", "notes": "Must not restore archived record"},
        ).status_code
        == 404
    )
    with psycopg.connect(url) as conn:
        assert (
            conn.execute(
                "SELECT count(*) FROM public.venues WHERE name=%s", (candidate["name"],)
            ).fetchone()[0]
            == 1
        )
        assert (
            conn.execute(
                "SELECT access_level FROM public.datasets WHERE id=%s", (dataset,)
            ).fetchone()[0]
            == "internal"
        )
        conn.execute("SET ROLE anon")
        assert (
            conn.execute(
                "SELECT count(*) FROM public.venues WHERE dataset_id=%s", (dataset,)
            ).fetchone()[0]
            == 0
        )
