import json
from pathlib import Path
from unittest.mock import patch

from fastapi.testclient import TestClient
from islegrid_api.config import Settings
from islegrid_api.main import create_app


def _write_synthetic_run(
    sim_root: Path,
    run_id: str = "seed42-abcdef1234",
    *,
    summary_kind: str = "SYNTHETIC",
    feature_kind: str = "SYNTHETIC",
) -> Path:
    run_dir = sim_root / "demo-festival" / run_id
    run_dir.mkdir(parents=True, exist_ok=True)

    (run_dir / "summary.json").write_text(
        json.dumps(
            {
                "banner": "SYNTHETIC SIMULATION. Not observed data; counts are not real people.",
                "data_kind": summary_kind,
                "synthetic": summary_kind == "SYNTHETIC",
                "scenario": {
                    "id": "demo-festival",
                    "name": "Synthetic demo festival",
                    "origin_lon": 0.01,
                    "origin_lat": 0.01,
                    "seed": 42,
                    "start": "2026-04-12T08:00:00-05:00",
                    "duration_min": 30,
                    "bin_min": 15,
                    "h3_resolution": 11,
                },
                "quality": {
                    "passed": True,
                    "checks": {"arrivals_ge_entries": True},
                    "totals": {
                        "arrivals": 100,
                        "entries": 95,
                        "exits": 60,
                        "refused_parking_people": 5,
                        "inside_or_queued_at_end": 35,
                    },
                },
                "generated_at": "2026-12-01T18:00:00+00:00",
                "parameters": {
                    "arrivals": {"schedule": [], "car_share": 0.35},
                    "gates": [{"id": "gate-a", "servers": 4, "service_rate_per_min": 6}],
                    "parking": [{"id": "lot-1", "capacity_cars": 300}],
                    "route": {"bands": [{"id": "band-1", "start_min": 0}]},
                },
            }
        ),
        encoding="utf-8",
    )
    (run_dir / "timeseries.json").write_text(
        json.dumps(
            {
                "banner": "SYNTHETIC SIMULATION",
                "data_kind": "SYNTHETIC",
                "synthetic": True,
                "bin_min": 15,
                "series": [
                    {
                        "bin": 0,
                        "bin_start": "2026-04-12T08:00:00-05:00",
                        "arrivals": 50,
                        "arrivals_by_car": 20,
                        "refused_parking": 0,
                        "gate-a_entries": 48,
                        "gate-a_exits": 10,
                        "gate-a_queue_max": 4,
                        "gate-a_mean_wait_min": 0.3,
                        "lot-1_occupied_cars_max": 12,
                        "data_kind": "SYNTHETIC",
                        "synthetic": True,
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    (run_dir / "path_flows.geojson").write_text(
        json.dumps(
            {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "geometry": {
                            "type": "LineString",
                            "coordinates": [[0.01, 0.01], [0.012, 0.01]],
                        },
                        "properties": {
                            "traversals_total": 50,
                            "traversals_peak_bin": 50,
                            "traversals_by_bin": [50],
                            "data_kind": feature_kind,
                            "synthetic": feature_kind == "SYNTHETIC",
                        },
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    (run_dir / "density_h3.geojson").write_text(
        json.dumps(
            {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "geometry": {
                            "type": "Polygon",
                            "coordinates": [
                                [
                                    [0.01, 0.01],
                                    [0.011, 0.01],
                                    [0.011, 0.011],
                                    [0.01, 0.011],
                                    [0.01, 0.01],
                                ]
                            ],
                        },
                        "properties": {
                            "h3_cell": "8b754a9364eafff",
                            "person_minutes_total": 45.0,
                            "mean_people_peak_bin": 3.0,
                            "person_minutes_by_bin": [45.0],
                            "data_kind": "SYNTHETIC",
                            "synthetic": True,
                        },
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    (run_dir / "gates.geojson").write_text(
        json.dumps(
            {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "geometry": {"type": "Point", "coordinates": [0.012, 0.0107]},
                        "properties": {
                            "gate": "gate-a",
                            "servers": 4,
                            "service_rate_per_min": 6,
                            "entries_total": 48,
                            "queue_max": 4,
                            "data_kind": "SYNTHETIC",
                            "synthetic": True,
                        },
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    (run_dir / "route_progression.geojson").write_text(
        json.dumps(
            {
                "type": "FeatureCollection",
                "features": [
                    {
                        "type": "Feature",
                        "geometry": {"type": "Point", "coordinates": [0.01, 0.008]},
                        "properties": {
                            "band": "band-1",
                            "bin": 0,
                            "head_m": 100.0,
                            "tail_m": 0.0,
                            "progress_pct": 10.0,
                            "status": "moving",
                            "bin_start": "2026-04-12T08:00:00-05:00",
                            "data_kind": "SYNTHETIC",
                            "synthetic": True,
                        },
                    }
                ],
            }
        ),
        encoding="utf-8",
    )
    (run_dir / "qc_report.html").write_text("<html><body>SYNTHETIC</body></html>", encoding="utf-8")
    return run_dir


def make_client() -> TestClient:
    return TestClient(create_app(Settings(_env_file=None, environment="test")))


def test_simulation_api_valid_run_and_download(tmp_path: Path) -> None:
    _write_synthetic_run(tmp_path)
    api = make_client()
    with patch("islegrid_api.simulation._simulations_root", return_value=tmp_path):
        runs = api.get("/simulation/runs")
        assert runs.status_code == 200
        body = runs.json()
        assert len(body) == 1
        assert body[0]["id"] == "seed42-abcdef1234"
        assert body[0]["qc_passed"] is True
        assert body[0]["data_kind"] == "SYNTHETIC"

        latest = api.get("/simulation/runs/latest")
        assert latest.status_code == 200
        l_body = latest.json()
        assert l_body["run_id"] == "seed42-abcdef1234"
        assert l_body["data_kind"] == "SYNTHETIC"
        assert l_body["synthetic"] is True
        assert set(l_body["layers"].keys()) == {
            "path_flows",
            "density_h3",
            "gates",
            "route_progression",
        }

        by_id = api.get("/simulation/runs/seed42-abcdef1234")
        assert by_id.status_code == 200
        assert by_id.json()["run_id"] == "seed42-abcdef1234"

        dl = api.get("/simulation/runs/seed42-abcdef1234/download/summary.json")
        assert dl.status_code == 200
        assert dl.json()["data_kind"] == "SYNTHETIC"


def test_simulation_api_returns_503_when_no_run_exists(tmp_path: Path) -> None:
    api = make_client()
    with patch("islegrid_api.simulation._simulations_root", return_value=tmp_path):
        res = api.get("/simulation/runs")
        assert res.status_code == 503
        assert "simulate:demo" in res.json()["detail"]
        assert api.get("/simulation/runs/latest").status_code == 503


def test_simulation_api_blocks_path_traversal(tmp_path: Path) -> None:
    _write_synthetic_run(tmp_path)
    api = make_client()
    with patch("islegrid_api.simulation._simulations_root", return_value=tmp_path):
        assert api.get("/simulation/runs/..%2F..%2Fetc").status_code in (400, 404)
        assert api.get("/simulation/runs/seed..bad").status_code == 400
        assert api.get("/simulation/runs/unknown-run").status_code == 404
        assert api.get("/simulation/runs/seed42-abcdef1234/download/../../.env").status_code in (
            400,
            404,
        )
        assert api.get("/simulation/runs/seed42-abcdef1234/download/secret.txt").status_code == 404


def test_simulation_api_refuses_non_synthetic_files(tmp_path: Path) -> None:
    # Non-synthetic summary.json
    _write_synthetic_run(tmp_path, "seed99-badsummary", summary_kind="observed")
    api = make_client()
    with patch("islegrid_api.simulation._simulations_root", return_value=tmp_path):
        assert api.get("/simulation/runs").status_code == 422

    # Non-synthetic GeoJSON feature
    clean_root = tmp_path / "second"
    _write_synthetic_run(clean_root, "seed99-badfeature", feature_kind="observed")
    with patch("islegrid_api.simulation._simulations_root", return_value=clean_root):
        assert api.get("/simulation/runs/latest").status_code == 422
