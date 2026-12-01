"""Release assembly: quarantine rules, QA and policy constants (invented geometry only)."""

from __future__ import annotations

import json
from pathlib import Path

import geopandas as gpd
from islegrid_pipelines.ingest import PIPELINE_VERSION
from islegrid_pipelines.ingest.catalog import load_catalog
from islegrid_pipelines.release import (
    LAYERS,
    UNAVAILABLE,
    qa_layer,
    quarantine,
    quarantine_candidates,
)
from shapely.geometry import Point, Polygon

ROOT = Path(__file__).resolve().parents[2]


def test_release_layers_come_from_catalogued_sources_with_licences() -> None:
    catalog = load_catalog(ROOT / "pipelines/catalog/jamaica.toml")
    for spec in LAYERS:
        source = catalog.source(spec.source_key)
        assert source.license and source.attribution and source.limitations
        assert spec.layer in {layer.output for layer in source.layers}
        assert spec.data_kind == source.data_kind
    assert "attendance_crowds_foot_traffic" in UNAVAILABLE
    assert "spending_economic_activity" in UNAVAILABLE


def test_quarantine_moves_superseded_and_unsupported_outputs(tmp_path: Path) -> None:
    data = tmp_path / "data"
    venues = data / "processed/observed/jm/venues"
    (venues / "old").mkdir(parents=True)
    (venues / "new").mkdir()
    (venues / "LATEST").write_text("new\n")
    intel = data / "processed/estimated/jm/intelligence"
    (intel / "run0").mkdir(parents=True)
    (intel / "run0/analysis.json").write_text(json.dumps({"summary": {"venues": 0}}))
    (intel / "LATEST").write_text("run0\n")
    stale = data / "processed/observed/jm/jm-x"
    (stale / "abc-p2026.11.30").mkdir(parents=True)
    (stale / f"abc-p{PIPELINE_VERSION}").mkdir()
    raw = data / "raw/observed/jm/jm-x/abc"
    raw.mkdir(parents=True)

    items = quarantine_candidates(data)
    reasons = {p.relative_to(data).as_posix(): r for p, r in items}
    assert "superseded" in reasons["processed/observed/jm/venues/old"]
    assert "0 approved venues" in reasons["processed/estimated/jm/intelligence/run0"]
    assert "older pipeline" in reasons["processed/observed/jm/jm-x/abc-p2026.11.30"]
    assert not any(k.startswith("raw/") for k in reasons)  # raw evidence is never touched

    moved = quarantine(data, items, "T1")
    assert not (venues / "old").exists() and (data / "quarantine/T1/processed").exists()
    marker = data / "quarantine/T1/processed/observed/jm/venues/old/QUARANTINE.json"
    assert json.loads(marker.read_text())["reason"].startswith("superseded")
    assert raw.exists() and len(moved) == len(items)


def test_qa_layer_counts_invalid_duplicates_and_extent(tmp_path: Path) -> None:
    path = tmp_path / "t.gpkg"
    bowtie = Polygon([(-77.3, 18.0), (-77.2, 18.1), (-77.2, 18.0), (-77.3, 18.1)])
    frame = gpd.GeoDataFrame(
        {"feature_id": ["a", "a", "b"]},
        geometry=[Point(-77.0, 18.0), bowtie, Point(10, 10)],
        crs="EPSG:4326",
    )
    frame.to_file(path, layer="x", driver="GPKG")
    report = qa_layer(path, "x")
    assert report["features"] == 3
    assert report["invalid"] == 1 and report["duplicate_feature_ids"] == 1
    assert report["outside_jamaica_envelope"] == 1 and report["passed"] is False
