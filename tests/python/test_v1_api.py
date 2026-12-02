from fastapi.testclient import TestClient
from islegrid_api.config import Settings
from islegrid_api.main import create_app


def make_client(*, rate_limit: int = 60) -> TestClient:
    return TestClient(
        create_app(
            Settings(
                _env_file=None,
                environment="test",
                rate_limit_per_minute=rate_limit,
            )
        )
    )


def test_v1_health_and_countries_with_filters_and_caching() -> None:
    api = make_client()

    health = api.get("/v1/health")
    assert health.status_code == 200
    assert health.json()["api_version"] == "v1"
    assert "x-request-id" in health.headers

    res = api.get("/v1/countries", params={"country": "JAM"})
    assert res.status_code == 200
    body = res.json()
    assert body["meta"]["api_version"] == "v1"
    assert body["meta"]["crs"] == "EPSG:4326"
    assert body["meta"]["total"] == 1
    assert body["items"][0]["iso2"] == "JM"
    assert "etag" in res.headers
    assert "cache-control" in res.headers

    # Conditional ETag cache hit returns 304 Not Modified.
    cached = api.get(
        "/v1/countries",
        params={"country": "JAM"},
        headers={"If-None-Match": res.headers["etag"]},
    )
    assert cached.status_code == 304

    # GeoJSON format support.
    geo = api.get("/v1/countries", params={"country": "JM", "format": "geojson"})
    assert geo.status_code == 200
    g_body = geo.json()
    assert g_body["type"] == "FeatureCollection"
    assert len(g_body["features"]) == 1


def test_v1_bbox_validation_and_pagination() -> None:
    api = make_client()

    bad = api.get("/v1/countries", params={"bbox": "-78,19,-79,17"})
    assert bad.status_code == 400
    err = bad.json()["detail"]["error"]
    assert err["code"] == "invalid_bbox"
    assert err["status"] == 400

    page = api.get("/v1/countries", params={"limit": 3, "offset": 0})
    assert page.status_code == 200
    p_body = page.json()
    assert len(p_body["items"]) == 3
    assert p_body["meta"]["has_more"] is True


def test_v1_permission_boundaries_for_restricted_endpoints() -> None:
    api = make_client()

    # Public client cannot access /v1/events, /v1/gates, or /v1/analytics/foot-traffic.
    assert api.get("/v1/events").status_code == 401
    assert api.get("/v1/gates").status_code == 401
    assert api.get("/v1/analytics/foot-traffic").status_code == 401

    # Invalid API key is rejected with 401.
    invalid = api.get("/v1/events", headers={"X-API-Key": "wrong-key"})
    assert invalid.status_code == 401
    assert invalid.json()["detail"]["error"]["code"] == "invalid_api_key"

    # Developer key can read /v1/events, but is forbidden (403) from restricted gates & mobility.
    dev_headers = {"X-API-Key": "islegrid-dev-key"}
    assert api.get("/v1/events", headers=dev_headers).status_code == 200
    assert api.get("/v1/gates", headers=dev_headers).status_code == 403
    assert api.get("/v1/analytics/foot-traffic", headers=dev_headers).status_code == 403

    # Partner key (JamaicaHub) receives typed unavailable response (never synthetic counts)
    # with private, no-store cache headers until approved real feeds exist.
    partner_headers = {"X-API-Key": "islegrid-partner-key"}
    gates = api.get("/v1/gates", headers=partner_headers)
    assert gates.status_code == 200
    assert "no-store" in gates.headers.get("cache-control", "")
    g_body = gates.json()
    assert g_body["status"] == "unavailable"
    assert g_body["items"] == []
    assert g_body["meta"]["total"] == 0

    mobility = api.get("/v1/analytics/foot-traffic", headers=partner_headers)
    assert mobility.status_code == 200
    assert "no-store" in mobility.headers.get("cache-control", "")
    m_body = mobility.json()
    assert m_body["status"] == "unavailable"
    assert m_body["items"] == []
    assert m_body["meta"]["total"] == 0


def test_v1_venue_layout_and_rate_limiting() -> None:
    api = make_client(rate_limit=3)

    # Fictional / synthetic demo venue layouts are never served on public endpoints.
    layout = api.get("/v1/venues/SYN-JM-DEMO-001/layout")
    assert layout.status_code == 404
    assert layout.json()["detail"]["error"]["code"] == "venue_layout_not_available"

    missing = api.get("/v1/venues/NON-EXISTENT/layout")
    assert missing.status_code == 404
    assert missing.json()["detail"]["error"]["code"] == "venue_layout_not_available"

    # 3rd request passes, 4th exceeds rate limit -> 429.
    assert api.get("/v1/datasets").status_code == 200
    limited = api.get("/v1/datasets")
    assert limited.status_code == 429
    assert "retry-after" in limited.headers
    assert limited.json()["detail"]["error"]["code"] == "rate_limit_exceeded"


def test_v1_catalog_labels_match_sources() -> None:
    api = TestClient(create_app(Settings(_env_file=None, environment="test")))
    items = {d["dataset_id"]: d for d in api.get("/v1/datasets").json()["items"]}
    adm1 = items["jm-admin-boundaries-adm1"]
    assert "CC BY-SA 2.0" in adm1["license"] and "ODbL" in adm1["license"]
    entertainment = items["jm-entertainment-intelligence"]
    # Real (verified-venue) runs are estimated; only a served synthetic demo may say synthetic.
    assert entertainment["data_kind"] in {"estimated", "synthetic"}
    if entertainment["data_kind"] == "estimated":
        assert "demo" not in entertainment["source"].lower()
