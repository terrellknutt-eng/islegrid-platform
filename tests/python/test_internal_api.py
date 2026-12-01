from fastapi.testclient import TestClient
from islegrid_api.config import Settings
from islegrid_api.main import create_app


def make_client(**overrides: object) -> TestClient:
    defaults = {
        "environment": "test",
        "internal_auth_secret": "test-signing-secret-0123456789",  # gitleaks:allow
    }
    defaults.update(overrides)
    return TestClient(create_app(Settings(_env_file=None, **defaults)))


def auth_headers(api: TestClient, role: str) -> dict[str, str]:
    res = api.post("/internal/auth/dev-session", json={"role": role})
    assert res.status_code == 200
    token = res.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_internal_endpoints_reject_unauthenticated_and_tampered_tokens() -> None:
    api = make_client()
    assert api.get("/internal/venues").status_code == 401
    assert api.get("/internal/datasets").status_code == 401
    assert api.get("/internal/quality").status_code == 401
    assert (
        api.post(
            "/internal/releases/publish",
            json={"country_id": "JAM", "version": "1.0.0", "notes": "test"},
        ).status_code
        == 401
    )

    valid = auth_headers(api, "data_editor")["Authorization"]
    tampered = valid[:-4] + "AAAA"
    assert api.get("/internal/venues", headers={"Authorization": tampered}).status_code == 401


def test_dev_session_is_disabled_in_production() -> None:
    prod_api = make_client(
        environment="production",
        internal_auth_secret="prod-secret-value-not-default",
    )
    res = prod_api.post("/internal/auth/dev-session", json={"role": "administrator"})
    assert res.status_code == 403


def test_role_based_permissions_are_enforced_server_side() -> None:
    api = make_client()
    editor_headers = auth_headers(api, "data_editor")
    reviewer_headers = auth_headers(api, "reviewer")
    admin_headers = auth_headers(api, "administrator")

    # Editor can create a venue and adjust its pin
    created = api.post(
        "/internal/venues",
        headers=editor_headers,
        json={
            "name": "Negril Lighthouse Point (Fixture)",
            "country_id": "JAM",
            "region": "Westmoreland",
            "category": "Entertainment",
            "coordinates": [-78.368, 18.251],
            "source_url": "https://example.org/islegrid-fixture/negril-lighthouse",
            "evidence_notes": "Synthetic fixture created by editor test",
            "data_kind": "synthetic",
        },
    )
    assert created.status_code == 201
    venue_id = created.json()["id"]
    assert created.json()["verification_status"] == "pending"

    # Reviewer CANNOT create or edit venues or upload batches
    assert (
        api.post(
            "/internal/venues",
            headers=reviewer_headers,
            json={
                "name": "Unauthorized Venue",
                "country_id": "JAM",
                "region": "St. Ann",
                "category": "Entertainment",
                "coordinates": [-77.1, 18.4],
                "source_url": "https://example.org/test",
            },
        ).status_code
        == 403
    )
    assert (
        api.patch(
            f"/internal/venues/{venue_id}",
            headers=reviewer_headers,
            json={"coordinates": [-78.369, 18.252]},
        ).status_code
        == 403
    )

    # Editor CANNOT approve candidates, manage datasets, or publish releases
    assert (
        api.post(
            f"/internal/candidates/{venue_id}/review",
            headers=editor_headers,
            json={"action": "approve", "notes": "Editor self-approval attempt"},
        ).status_code
        == 403
    )
    assert (
        api.patch(
            "/internal/datasets/DS-TTO-BOUNDARIES",
            headers=editor_headers,
            json={"market_status": "active"},
        ).status_code
        == 403
    )
    assert (
        api.post(
            "/internal/releases/publish",
            headers=editor_headers,
            json={"country_id": "JAM", "version": "0.2.0-fixture", "notes": "Editor publish"},
        ).status_code
        == 403
    )

    # Reviewer CAN approve the candidate
    approved = api.post(
        f"/internal/candidates/{venue_id}/review",
        headers=reviewer_headers,
        json={"action": "approve", "notes": "Verified synthetic coordinates and source URL"},
    )
    assert approved.status_code == 200
    assert approved.json()["verification_status"] == "approved"
    assert approved.json()["reviewed_by"] == "reviewer@islegrid.internal"

    # Adjusting pin coordinates on an approved venue returns it to pending review
    pin_moved = api.patch(
        f"/internal/venues/{venue_id}",
        headers=editor_headers,
        json={"coordinates": [-78.3695, 18.2515]},
    )
    assert pin_moved.status_code == 200
    assert pin_moved.json()["verification_status"] == "pending"

    # Reviewer CANNOT publish; Administrator CAN manage datasets and publish
    assert (
        api.post(
            "/internal/releases/publish",
            headers=reviewer_headers,
            json={"country_id": "JAM", "version": "0.2.0-fixture", "notes": "Reviewer publish"},
        ).status_code
        == 403
    )
    ds_update = api.patch(
        "/internal/datasets/DS-BRB-BOUNDARIES",
        headers=admin_headers,
        json={"license": "Public domain (Natural Earth 1:10m)"},
    )
    assert ds_update.status_code == 200

    published = api.post(
        "/internal/releases/publish",
        headers=admin_headers,
        json={
            "country_id": "JAM",
            "version": "0.2.0-fixture",
            "notes": "Publish approved synthetic fixture batch",
        },
    )
    assert published.status_code == 201
    assert published.json()["approved_record_count"] >= 2


def test_csv_and_geojson_uploads_detect_duplicates_and_update_quality_report() -> None:
    api = make_client()
    editor_headers = auth_headers(api, "data_editor")

    csv_payload = (
        "name,region,category,longitude,latitude,source_url,evidence_notes\n"
        "Kingston Harbour Stage Duplicate,Kingston & St. Andrew,Entertainment,"
        "-76.7921,17.9690,https://example.org/dup,Near VEN-JM-001\n"
        "Bad Row,St. Ann,Mobility,999,18.4,https://example.org/bad,Invalid lon\n"
    )
    csv_res = api.post(
        "/internal/uploads",
        headers=editor_headers,
        json={
            "format": "csv",
            "country_id": "JAM",
            "default_source_url": "https://example.org/default",
            "data_kind": "synthetic",
            "content": csv_payload,
        },
    )
    assert csv_res.status_code == 201
    body = csv_res.json()
    assert body["imported_count"] == 1
    assert body["flagged_duplicates"] == 1
    assert len(body["rejected_rows"]) == 1

    geojson_payload = (
        '{"type":"FeatureCollection","features":['
        '{"type":"Feature","geometry":{"type":"Point","coordinates":[-77.507,18.042]},'
        '"properties":{"name":"Mandeville Civic Square (Fixture)",'
        '"region":"Manchester","category":"Civic"}}'
        "]}"
    )
    gj_res = api.post(
        "/internal/uploads",
        headers=editor_headers,
        json={
            "format": "geojson",
            "country_id": "JAM",
            "default_source_url": "https://example.org/geojson-fixture",
            "data_kind": "synthetic",
            "content": geojson_payload,
        },
    )
    assert gj_res.status_code == 201
    assert gj_res.json()["imported_count"] == 1

    duplicates = api.get("/internal/duplicates", headers=editor_headers)
    assert duplicates.status_code == 200
    assert len(duplicates.json()) >= 1

    quality = api.get("/internal/quality", headers=editor_headers)
    assert quality.status_code == 200
    report = quality.json()
    assert report["total_records"] >= 7
    assert report["missing_source_url_count"] == 0
    assert len(report["checks"]) == 4


def test_upload_rejects_invalid_sources_and_malformed_collection():
    api = make_client()
    editor = auth_headers(api, "data_editor")
    payload = {
        "format": "csv",
        "country_id": "JAM",
        "data_kind": "synthetic",
        "default_source_url": "https://example.invalid/synthetic",
        "content": "name,longitude,latitude,source_url\nSynthetic test,-76.8,18,javascript:bad",
    }
    result = api.post("/internal/uploads", headers=editor, json=payload)
    assert result.status_code == 201
    assert result.json()["imported_count"] == 0
    assert result.json()["rejected_rows"]
    payload.update(format="geojson", content='{"features": []}')
    assert api.post("/internal/uploads", headers=editor, json=payload).status_code == 400


def test_supabase_roles_are_server_owned(monkeypatch):
    import io
    import json

    from islegrid_api import auth

    identity = {
        "id": "test-identity",
        "email": "test@example.invalid",
        "user_metadata": {"islegrid_role": "administrator"},
        "app_metadata": {},
    }
    monkeypatch.setattr(auth, "urlopen", lambda *args, **kwargs: io.StringIO(json.dumps(identity)))
    api = make_client(
        internal_auth_mode="supabase",
        supabase_url="http://127.0.0.1:54321",
        supabase_publishable_key="test-public-key",
    )
    headers = {"Authorization": "Bearer test-token"}
    assert api.post("/internal/auth/dev-session", json={"role": "administrator"}).status_code == 403
    assert api.get("/internal/auth/me", headers=headers).status_code == 403
    identity["app_metadata"] = {"islegrid_role": "reviewer"}
    assert api.get("/internal/auth/me", headers=headers).json()["role"] == "reviewer"
    assert (
        api.post(
            "/internal/releases/publish",
            headers=headers,
            json={"country_id": "JAM", "version": "test", "notes": "test"},
        ).status_code
        == 403
    )
