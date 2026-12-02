import json
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from islegrid_api.config import Settings
from islegrid_api.main import create_app


def _write_festival_fixture(tmp_path: Path) -> dict[str, tuple[Path, str]]:
    run_id = "20261201T053226Z"
    run_dir = tmp_path / "jamaica-carnival-2026" / run_id
    run_dir.mkdir(parents=True)

    (run_dir / "analysis.json").write_text(
        json.dumps(
            {
                "festival": {
                    "id": "jamaica-carnival-2026",
                    "name": "Jamaica Carnival 2026",
                    "country_iso3": "JAM",
                    "timezone": "America/Jamaica",
                    "projected_crs": "EPSG:3448",
                    "study_bbox": [-76.86, 17.95, -76.7, 18.07],
                },
                "parameters": {"buffers_m": [100, 250, 500], "venue_catchment_m": [500, 1000]},
                "generated_at": run_id,
                "data_kind": "estimated",
                "corridor_kind": "official_closures",
                "counts": {
                    "events": 3,
                    "mapped_events": 2,
                    "closures": 6,
                    "verified_routes": 0,
                    "infrastructure": {"commercial": 729, "parking": 211},
                },
                "status": {
                    "routes": "not_available: no sourced input file",
                    "ticket_price_geography": "not_available: no sourced input file",
                    "attendance_crowds_spending": "never estimated",
                },
                "corridor_buffer_summary": [
                    {
                        "buffer_m": 100,
                        "area_km2": 2.415,
                        "commercial_total": 79,
                        "parking_total": 16,
                        "accommodation_total": 16,
                        "transport_total": 33,
                        "population_estimate": 11631.0,
                    }
                ],
                "units": {"distances": "metres", "areas": "km2"},
                "caveats": ["No attendance, crowd counts, spending or revenue are estimated."],
            }
        ),
        encoding="utf-8",
    )
    (run_dir / "events_all.csv").write_text(
        "event_id,name,event_type,starts_at,ends_at,venue_name,longitude,latitude,"
        "location_source,price_min,price_max,currency,price_source_url,source_url,notes\n"
        "JC26-ROADMARCH,Road March,road_march,2026-04-12 08:00:00-05:00,,National Arena,"
        "-76.774838,18.00183,OSM,,,,,,https://example.org/jcf,Sourced closure\n"
        "JC26-WATERWORL,Water Worl,fete,2026-07-26 00:00:00-05:00,,New Mas Camp,"
        "-76.772139,18.002978,OSM,,,,,,https://example.org/obs,Post-season\n",
        encoding="utf-8",
    )
    (run_dir / "events_per_day.csv").write_text(
        "local_date,events\n2026-04-12,1\n2026-07-26,1\n", encoding="utf-8"
    )
    (run_dir / "scheduling_overlap.csv").write_text(
        "event_a,event_b,local_date,overlap\n", encoding="utf-8"
    )
    (run_dir / "ticket_prices.csv").write_text("event_id,name\n", encoding="utf-8")
    (run_dir / "sponsor_activation_catchments.csv").write_text(
        "venue_name,radius_m,commercial_establishments,population_estimate\n"
        "National Arena,500,8,3821.0\n",
        encoding="utf-8",
    )
    (run_dir / "venue_accessibility.csv").write_text(
        "venue_name,location_source,nearest_parking_euclidean_m,nearest_parking_network_m,"
        "parking_within_2000m_euclidean,nearest_transport_euclidean_m,nearest_transport_network_m,"
        "transport_within_2000m_euclidean,nearest_accommodation_euclidean_m,"
        "nearest_accommodation_network_m,accommodation_within_2000m_euclidean,"
        "nearest_corridor_euclidean_m\n"
        "National Arena,OSM,149.3,356.8,69,392.9,523.7,75,626.8,802.8,21,121.1\n",
        encoding="utf-8",
    )
    (run_dir / "venue_utilization.csv").write_text(
        "venue_name,year,listed_events\nNational Arena,2026,1\n", encoding="utf-8"
    )
    empty_fc = json.dumps({"type": "FeatureCollection", "features": []})
    for name in (
        "closure_corridors.geojson",
        "routes.geojson",
        "corridor_buffers.geojson",
        "venue_catchments.geojson",
        "events.geojson",
        "infrastructure.geojson",
        "event_density_h3.geojson",
    ):
        (run_dir / name).write_text(empty_fc, encoding="utf-8")

    return {"jamaica-carnival-2026": (run_dir, run_id)}


def test_festival_intelligence_api_and_season_filters(tmp_path: Path) -> None:
    found = _write_festival_fixture(tmp_path)
    api = TestClient(create_app(Settings(_env_file=None, environment="test")))
    with patch("islegrid_api.festivals._discover_festival_dirs", return_value=found):
        listed = api.get("/intelligence/festivals")
        assert listed.status_code == 200
        assert listed.json()[0]["id"] == "jamaica-carnival-2026"

        full = api.get("/intelligence/festivals/jamaica-carnival-2026")
        assert full.status_code == 200
        body = full.json()
        assert body["data_kind"] == "estimated"
        assert body["status"]["routes"].startswith("not_available")
        assert body["status"]["ticket_price_geography"].startswith("not_available")
        assert len(body["events"]) == 2
        assert len(body["venue_accessibility"]) == 1
        assert body["venue_accessibility"][0]["nearest_parking_euclidean_m"] == 149.3
        assert body["venue_accessibility"][0]["nearest_parking_network_m"] == 356.8

        april = api.get(
            "/intelligence/festivals/jamaica-carnival-2026",
            params={"year": 2026, "season": "carnival_week"},
        )
        assert april.status_code == 200
        assert len(april.json()["events"]) == 1
        assert april.json()["events"][0]["event_id"] == "JC26-ROADMARCH"

        dl = api.get("/intelligence/festivals/jamaica-carnival-2026/download/events_all.csv")
        assert dl.status_code == 200
        assert "JC26-ROADMARCH" in dl.text
        assert (
            api.get("/intelligence/festivals/jamaica-carnival-2026/download/bad.csv").status_code
            == 404
        )


def test_projection_endpoint_serves_labeled_estimate(tmp_path) -> None:
    import json
    from unittest.mock import patch

    from fastapi.testclient import TestClient
    from islegrid_api.config import Settings
    from islegrid_api.main import create_app

    run = tmp_path / "processed/estimated/jm/festivals/fest-2027-projection/20270101T000000Z"
    run.mkdir(parents=True)
    (run.parent / "LATEST").write_text(run.name)
    (run / "projection.json").write_text(
        json.dumps({"data_kind": "estimated", "status": "projection", "projected_events": 1})
    )
    (run / "projected_events.csv").write_text("event_id,status\nPROJ-A,projected\n")
    api = TestClient(create_app(Settings(_env_file=None, environment="test")))
    with patch("islegrid_api.festivals.resolve_data_root", return_value=tmp_path):
        body = api.get("/intelligence/festivals/fest-2027/projection").json()
        assert body["data_kind"] == "estimated" and body["status"] == "projection"
        assert body["projected_events"][0]["status"] == "projected"
        assert api.get("/intelligence/festivals/nope/projection").status_code == 404
