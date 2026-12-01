import json
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from islegrid_api.config import Settings
from islegrid_api.main import create_app


def _write_minimal_run(tmp_path: Path) -> tuple[Path, str]:
    run_id = "test-run-2026.11.30"
    run_dir = tmp_path / run_id
    run_dir.mkdir(parents=True)

    (run_dir / "analysis.json").write_text(
        json.dumps(
            {
                "data_kind": "synthetic",
                "synthetic_note": "Synthetic test fixture for CI.",
                "engine_version": "2026.11.30",
                "generated_at": "2026-11-30T00:00:00Z",
                "parameters": {"projected_crs": "EPSG:3448", "seasons": {"dry": [12, 1, 2, 3, 4]}},
                "units": {"areas": "km²", "density": "per 100 km²"},
                "caveats": ["Event metrics count verified listings only."],
                "accessibility": {
                    "population_weighted_mean_distance_km": 9.4,
                    "share_within_10km": 0.62,
                },
            }
        ),
        encoding="utf-8",
    )
    (run_dir / "parishes.geojson").write_text(
        json.dumps(
            {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "properties": {
                            "name": "Saint Ann",
                            "iso_3166_2": "JM-06",
                            "area_km2": 1248.1,
                            "venues": 1,
                            "event_listings": 2,
                            "population_estimate": 174831.0,
                            "venues_per_100km2": 0.08,
                            "venues_per_10k_people": 0.057,
                            "data_kind": "synthetic",
                        },
                        "geometry": {
                            "type": "Polygon",
                            "coordinates": [
                                [
                                    [-77.2, 18.3],
                                    [-77.0, 18.3],
                                    [-77.0, 18.5],
                                    [-77.2, 18.5],
                                    [-77.2, 18.3],
                                ]
                            ],
                        },
                    },
                    {
                        "type": "Feature",
                        "properties": {
                            "name": "Kingston",
                            "iso_3166_2": "JM-01",
                            "area_km2": 22.0,
                            "venues": 1,
                            "event_listings": 1,
                            "population_estimate": 90000.0,
                            "venues_per_100km2": 4.54,
                            "venues_per_10k_people": 0.11,
                            "data_kind": "synthetic",
                        },
                        "geometry": {
                            "type": "Polygon",
                            "coordinates": [
                                [
                                    [-76.85, 17.95],
                                    [-76.75, 17.95],
                                    [-76.75, 18.05],
                                    [-76.85, 18.05],
                                    [-76.85, 17.95],
                                ]
                            ],
                        },
                    },
                ],
            }
        ),
        encoding="utf-8",
    )
    (run_dir / "parishes.csv").write_text(
        "name,iso_3166_2,venues_per_100km2\nSaint Ann,JM-06,0.08\nKingston,JM-01,4.54\n",
        encoding="utf-8",
    )
    (run_dir / "h3_cells.geojson").write_text(
        json.dumps(
            {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "properties": {
                            "h3_cell": "8845b20cb1fffff",
                            "venues": 1,
                            "event_listings": 2,
                            "venues_per_km2": 1.6,
                            "median_price_min": 3500.0,
                            "price_currency": "JMD",
                            "data_kind": "synthetic",
                        },
                        "geometry": {
                            "type": "Polygon",
                            "coordinates": [
                                [
                                    [-77.12, 18.4],
                                    [-77.1, 18.4],
                                    [-77.1, 18.42],
                                    [-77.12, 18.42],
                                    [-77.12, 18.4],
                                ]
                            ],
                        },
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    (run_dir / "dbscan_clusters.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": []}), encoding="utf-8"
    )
    (run_dir / "venues.geojson").write_text(
        json.dumps(
            {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "properties": {
                            "venue_id": "SYN-V001",
                            "name": "Synthetic Venue Saint Ann",
                            "category": "music_venue",
                            "parish": "Saint Ann",
                            "community": "Ocho Rios",
                            "event_listings": 2,
                            "listing_days": 2,
                            "listing_day_share": 0.05,
                            "h3": "8845b20cb1fffff",
                            "genre_cluster": 0,
                            "top_genres": "reggae;dancehall",
                            "nearest_road_m": 25.0,
                            "nearest_road_class": "primary",
                            "population_within_10km": 42000.0,
                            "mean_competing_listings": 0.5,
                            "data_kind": "synthetic",
                        },
                        "geometry": {"type": "Point", "coordinates": [-77.11, 18.41]},
                    },
                    {
                        "type": "Feature",
                        "properties": {
                            "venue_id": "SYN-V002",
                            "name": "Synthetic Venue Kingston",
                            "category": "bar",
                            "parish": "Kingston",
                            "community": "Downtown",
                            "event_listings": 1,
                            "listing_days": 1,
                            "listing_day_share": 0.03,
                            "h3": "8845b28d11fffff",
                            "genre_cluster": 1,
                            "top_genres": "jazz;soca",
                            "nearest_road_m": 12.0,
                            "nearest_road_class": "secondary",
                            "population_within_10km": 88000.0,
                            "mean_competing_listings": 1.0,
                            "data_kind": "synthetic",
                        },
                        "geometry": {"type": "Point", "coordinates": [-76.79, 17.97]},
                    },
                ],
            }
        ),
        encoding="utf-8",
    )
    (run_dir / "accessibility_by_parish.csv").write_text(
        "parish,population_estimate,population_weighted_mean_distance_km,"
        "share_within_5km,share_within_10km,share_within_20km\n"
        "Saint Ann,174831.0,8.2,0.22,0.58,0.96\n"
        "Kingston,90000.0,2.1,0.95,1.0,1.0\n",
        encoding="utf-8",
    )
    (run_dir / "ticket_price_by_parish.csv").write_text(
        "parish,currency,priced_listings,median_price_min,min_price_min,max_price_max\n"
        "Saint Ann,JMD,2,3500.0,2000.0,5000.0\n",
        encoding="utf-8",
    )
    (run_dir / "genre_clusters.csv").write_text(
        "genre_cluster,venues,top_genres\n"
        "0,1,reggae (60%);dancehall (40%)\n"
        "1,1,jazz (50%);soca (50%)\n",
        encoding="utf-8",
    )
    (run_dir / "listing_saturation_by_day_h3.csv").write_text(
        "local_date,h3_cell,event_listings\n2025-04-12,8845b20cb1fffff,2\n",
        encoding="utf-8",
    )
    (run_dir / "event_competition.csv").write_text(
        "event_id,venue_ref,name,starts_at,competing_listings\n"
        "SYN-E1,SYN-V001,Test Event 1,2025-04-12T20:00:00-05:00,1\n"
        "SYN-E2,SYN-V002,Test Event 2,2025-09-10T21:00:00-05:00,0\n",
        encoding="utf-8",
    )
    (run_dir / "synthetic_events.csv").write_text(
        "event_id,venue_ref,name,starts_at,genres,price_min,currency\n"
        "SYN-E1,SYN-V001,Test Event 1,2025-04-12T20:00:00-05:00,reggae;dancehall,3500,JMD\n"
        "SYN-E2,SYN-V001,Test Event 2,2025-08-15T21:00:00-05:00,reggae,4000,JMD\n"
        "SYN-E3,SYN-V002,Test Event 3,2025-09-10T21:00:00-05:00,jazz,2500,JMD\n",
        encoding="utf-8",
    )
    return run_dir, run_id


def make_client() -> TestClient:
    return TestClient(create_app(Settings(_env_file=None, environment="test")))


def test_entertainment_intelligence_endpoint_and_filters(tmp_path: Path) -> None:
    run_dir, run_id = _write_minimal_run(tmp_path)
    api = make_client()
    with patch(
        "islegrid_api.intelligence.resolve_intelligence_run_dir",
        return_value=(run_dir, run_id),
    ):
        res = api.get("/intelligence/entertainment/jamaica")
        assert res.status_code == 200
        body = res.json()
        assert body["data_kind"] == "synthetic"
        assert body["summary"]["venues"] == 2
        assert body["summary"]["event_listings"] == 3
        assert len(body["metric_definitions"]) == 7

        scoped = api.get(
            "/intelligence/entertainment/jamaica",
            params={"parish": "Saint Ann", "date_from": "2025-01-01", "date_to": "2025-06-30"},
        )
        assert scoped.status_code == 200
        s_body = scoped.json()
        assert s_body["selected_parish"] == "Saint Ann"
        assert s_body["summary"]["venues"] == 1
        assert s_body["summary"]["event_listings"] == 1
        assert all(v["parish"] == "Saint Ann" for v in s_body["tables"]["venues"])

        ok = api.get("/intelligence/entertainment/jamaica/download/parishes.csv")
        assert ok.status_code == 200
        assert "venues_per_100km2" in ok.text
        assert api.get("/intelligence/entertainment/jamaica/download/secret.csv").status_code == 404


def test_resolve_skips_incomplete_processed_run_and_falls_back_to_synthetic(
    tmp_path: Path, monkeypatch
) -> None:
    # The synthetic fallback is opt-in only (development previews).
    monkeypatch.setenv("ISLEGRID_ALLOW_SYNTHETIC_DEMO", "1")
    monkeypatch.setenv("ISLEGRID_ENVIRONMENT", "development")
    from islegrid_api.intelligence import build_entertainment_payload, resolve_intelligence_run_dir

    # Create an incomplete 0-venue processed run (missing h3_cells.geojson & venues.geojson).
    processed_base = tmp_path / "data" / "processed" / "estimated" / "jm" / "intelligence"
    incomplete_dir = processed_base / "empty-run"
    incomplete_dir.mkdir(parents=True)
    (incomplete_dir / "analysis.json").write_text(
        json.dumps({"data_kind": "estimated", "summary": {"venues": 0}}), encoding="utf-8"
    )
    (incomplete_dir / "parishes.geojson").write_text(
        json.dumps({"type": "FeatureCollection", "features": []}), encoding="utf-8"
    )
    (processed_base / "LATEST").write_text("empty-run\n", encoding="utf-8")

    # Create a complete synthetic demo run with nested summary.accessibility.
    synthetic_base = tmp_path / "data" / "synthetic" / "jm" / "intelligence"
    syn_dir, syn_id = _write_minimal_run(synthetic_base)
    analysis = json.loads((syn_dir / "analysis.json").read_text(encoding="utf-8"))
    acc = analysis.pop("accessibility")
    analysis["summary"] = {"accessibility": acc}
    (syn_dir / "analysis.json").write_text(json.dumps(analysis), encoding="utf-8")
    (synthetic_base / "LATEST").write_text(f"{syn_id}\n", encoding="utf-8")

    resolved_dir, resolved_id = resolve_intelligence_run_dir(repo_root=tmp_path)
    assert resolved_dir == syn_dir
    assert resolved_id == syn_id

    payload = build_entertainment_payload(run_dir=resolved_dir, run_id=resolved_id)
    assert payload.summary["population_weighted_mean_distance_km"] == 9.4
    assert payload.summary["share_within_10km_pct"] == 62.0


def test_synthetic_fallback_is_off_by_default_and_never_in_production(
    tmp_path: Path, monkeypatch
) -> None:
    import pytest
    from fastapi import HTTPException
    from islegrid_api.intelligence import resolve_intelligence_run_dir

    synthetic_base = tmp_path / "data" / "synthetic" / "jm" / "intelligence"
    _, syn_id = _write_minimal_run(synthetic_base)
    (synthetic_base / "LATEST").write_text(f"{syn_id}\n", encoding="utf-8")

    monkeypatch.delenv("ISLEGRID_ALLOW_SYNTHETIC_DEMO", raising=False)
    with pytest.raises(HTTPException) as default_error:
        resolve_intelligence_run_dir(repo_root=tmp_path)
    assert default_error.value.status_code == 503

    monkeypatch.setenv("ISLEGRID_ALLOW_SYNTHETIC_DEMO", "1")
    monkeypatch.setenv("ISLEGRID_ENVIRONMENT", "production")
    with pytest.raises(HTTPException) as production_error:
        resolve_intelligence_run_dir(repo_root=tmp_path)
    assert production_error.value.status_code == 503
