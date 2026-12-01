"""Behavior tests for the entertainment intelligence engine (invented inputs only)."""

from __future__ import annotations

import json
from datetime import date
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import pytest
from islegrid_pipelines.intelligence.analysis import Inputs, run_analysis
from islegrid_pipelines.intelligence.events import EVENT_COLUMNS, read_events
from islegrid_pipelines.intelligence.pipeline import load_params, write_outputs
from shapely.geometry import LineString, Point, box

ROOT = Path(__file__).resolve().parents[2]
CONFIG = ROOT / "pipelines/intelligence/jamaica.toml"
M = 1 / 111_320  # ~1 m in degrees of latitude (near 18°N, longitude metres are ~5% shorter)


def at(x_m: float, y_m: float, base=(-77.30, 18.10)) -> Point:
    return Point(base[0] + x_m * M * 1.05, base[1] + y_m * M)


def event_rows(rows: list[dict]) -> list[dict]:
    base = {
        "name": "Invented event",
        "genres": "",
        "price_min": "",
        "price_max": "",
        "currency": "",
        "price_source_url": "",
        "listing_url": "https://example.invalid/e",
        "verification_status": "verified",
        "verified_by": "test",
        "last_verified_on": "2026-01-01",
        "ends_at": "",
        "notes": "",
    }
    return [{**base, **row} for row in rows]


def write_events(path: Path, rows: list[dict]) -> Path:
    pd.DataFrame(event_rows(rows), columns=EVENT_COLUMNS).to_csv(path, index=False)
    return path


@pytest.fixture
def inputs(tmp_path) -> Inputs:
    west = box(-77.40, 18.00, -77.25, 18.20)
    east = box(-77.25, 18.00, -77.10, 18.20)
    parishes = gpd.GeoDataFrame(
        {"name": ["West", "East"], "iso_3166_2": ["JM-01", "JM-02"]},
        geometry=[west, east],
        crs="EPSG:4326",
    )
    venues = gpd.GeoDataFrame(
        {
            "venue_id": ["A", "B", "C", "D"],
            "name": ["Alpha", "Bravo", "Charlie", "Delta"],
            "category": ["bar", "bar", "nightclub", "theatre"],
        },
        geometry=[at(0, 0), at(100, 0), at(0, 150), at(12_000, 0)],
        crs="EPSG:4326",
    )
    events, rejected, skipped = read_events(
        write_events(
            tmp_path / "e.csv",
            [
                {
                    "event_id": "E1",
                    "venue_ref": "A",
                    "starts_at": "2025-03-07T21:00:00-05:00",
                    "ends_at": "2025-03-08T01:00:00-05:00",
                    "genres": "dancehall;reggae",
                    "price_min": "2000",
                    "price_max": "3000",
                    "currency": "JMD",
                    "price_source_url": "https://example.invalid/p",
                },
                {
                    "event_id": "E2",
                    "venue_ref": "B",
                    "starts_at": "2025-03-07T22:00:00-05:00",
                    "genres": "dancehall",
                    "price_min": "1000",
                    "price_max": "1000",
                    "currency": "JMD",
                    "price_source_url": "https://example.invalid/p",
                },
                {
                    "event_id": "E3",
                    "venue_ref": "D",
                    "starts_at": "2025-07-12T20:00:00-05:00",
                    "genres": "jazz",
                    "price_min": "20",
                    "price_max": "40",
                    "currency": "USD",
                    "price_source_url": "https://example.invalid/p",
                },
                {
                    "event_id": "E4",
                    "venue_ref": "A",
                    "starts_at": "2025-07-12T20:00:00-05:00",
                    "genres": "reggae",
                },
                {
                    "event_id": "E5",
                    "venue_ref": "C",
                    "starts_at": "2025-03-08T20:00:00-05:00",
                    "verification_status": "unverified",
                },
            ],
        ),
        {"A", "B", "C", "D"},
        date(2026, 11, 30),
    )
    assert not rejected and skipped["not_verified"] == 1
    population = gpd.GeoDataFrame(
        {"population": [1000.0, 500.0, 250.0]},
        geometry=[at(0, 50), at(12_000, 100), at(40_000, 0, base=(-77.45, 18.10))],
        crs="EPSG:4326",
    )
    return Inputs(
        venues=venues,
        events=events,
        parishes=parishes,
        country=box(-77.40, 18.00, -77.10, 18.20),
        places=gpd.GeoDataFrame(
            {"name": ["Townsville"], "place": ["town"]}, geometry=[at(200, 200)], crs="EPSG:4326"
        ),
        roads=gpd.GeoDataFrame(
            {"highway": ["primary"]},
            geometry=[LineString([at(-1000, -40), at(20_000, -40)])],
            crs="EPSG:4326",
        ),
        population=population,
    )


def params():
    return load_params(CONFIG)[0]


def test_repository_config_uses_jamaica_metric_grid() -> None:
    p, config = load_params(CONFIG)
    assert p.projected_crs == "EPSG:3448" and p.timezone == "America/Jamaica"
    assert set(p.seasons) == {"dry", "rainy"}
    assert sorted(m for months in p.seasons.values() for m in months) == list(range(1, 13))


def test_event_validation_rejects_unsupported_claims(tmp_path) -> None:
    path = write_events(
        tmp_path / "bad.csv",
        [
            {"event_id": "N1", "venue_ref": "A", "starts_at": "2025-03-07T21:00:00"},  # no offset
            {
                "event_id": "N2",
                "venue_ref": "A",
                "starts_at": "2025-03-07T21:00:00-05:00",
                "price_min": "100",
            },  # price without currency or source
            {
                "event_id": "N3",
                "venue_ref": "A",
                "starts_at": "2025-03-07T21:00:00-05:00",
                "listing_url": "http://insecure.example/",
            },
            {"event_id": "N4", "venue_ref": "Z", "starts_at": "2025-03-07T21:00:00-05:00"},
        ],
    )
    events, rejected, skipped = read_events(path, {"A"}, date(2026, 11, 30))
    reasons = {r.event_id: " ".join(r.reasons) for r in rejected}
    assert "UTC offset" in reasons["N1"]
    assert "currency" in reasons["N2"] and "price_source_url" in reasons["N2"]
    assert "listing_url" in reasons["N3"]
    assert events.empty and skipped["venue_not_verified"] == 1


def test_engine_metrics_on_invented_inputs(inputs) -> None:
    r = run_analysis(inputs, params())
    v = r.venues.set_index("venue_id")
    # Assignment
    assert v.loc["A", "parish"] == "West" and v.loc["D", "parish"] == "East"
    assert v.loc["A", "community"] == "Townsville" and pd.isna(v.loc["D", "community"])
    # DBSCAN (eps 300 m, min 3): A, B, C cluster; D is noise
    assert v.loc[["A", "B", "C"], "dbscan_cluster"].nunique() == 1
    assert v.loc["A", "dbscan_cluster"] >= 0 and v.loc["D", "dbscan_cluster"] == -1
    assert len(r.clusters) == 1 and r.clusters.iloc[0]["venues"] == 3
    # Road proximity: road runs ~40 m south of A
    assert 30 < v.loc["A", "nearest_road_m"] < 50 and v.loc["A", "nearest_road_class"] == "primary"
    # Utilization counts verified listings only (E5 unverified is excluded)
    assert v.loc["A", "event_listings"] == 2 and v.loc["C", "event_listings"] == 0
    # Competition: E1 and E2 overlap within 2 km; E3 (12 km away) does not compete with E4
    comp = r.competition.set_index("event_id")["competing_listings"]
    assert comp["E1"] == 1 and comp["E2"] == 1 and comp["E3"] == 0 and comp["E4"] == 0
    # Temporal: E1/E2 Friday in March (dry), E3/E4 Saturday in July (rainy)
    weekday = r.temporal["weekday"].set_index("weekday")["event_listings"]
    assert weekday["Friday"] == 2 and weekday["Saturday"] == 2
    season = r.temporal["season"].set_index("season")["event_listings"]
    assert season["dry"] == 2 and season["rainy"] == 2
    # Prices are grouped per currency, never converted
    prices = r.price_by_parish.set_index(["parish", "currency"])
    assert prices.loc[("West", "JMD"), "median_price_min"] == 1500
    assert prices.loc[("East", "USD"), "priced_listings"] == 1
    # Catchment allocation conserves the estimated population
    total = inputs.population["population"].sum()
    assert v["population_nearest_allocation"].sum() == pytest.approx(total)
    assert v.loc["A", "population_within_5km"] == 1000
    access = r.summary["accessibility"]
    assert access["share_within_5km"] <= access["share_within_10km"] <= access["share_within_20km"]
    # H3 counts every venue exactly once
    assert r.h3_cells["venues"].sum() == 4
    # Genre clustering groups venues by listing genre profile
    assert set(r.genre_clusters["genre_cluster"]) and "top_genres" in r.venues
    # Parish density uses projected area (km²)
    west = r.parishes.set_index("name").loc["West"]
    assert west["venues"] == 3 and 200 < west["area_km2"] < 400


def test_kde_integrates_to_venue_count(inputs) -> None:
    r = run_analysis(inputs, params())
    p = params()
    cell_km2 = (p.kde_cell_m / 1000) ** 2
    integral = np.nansum(r.kde["array"][0]) * cell_km2
    assert integral == pytest.approx(4, rel=0.1)  # kernels near the edge lose a little mass
    events_integral = np.nansum(r.kde["array"][1]) * cell_km2
    assert events_integral == pytest.approx(4, rel=0.1)  # 4 verified listings


def test_outputs_are_labeled_and_qgis_ready(inputs, tmp_path) -> None:
    r = run_analysis(inputs, params())
    metadata = {
        "data_kind": "synthetic",
        "synthetic_note": "test",
        "engine_version": "t",
        "generated_at": "t",
        "parameters": {"projected_crs": "EPSG:3448", "h3_resolution": 8},
    }
    write_outputs(r, tmp_path, metadata)
    for name in (
        "venues.geojson",
        "parishes.geojson",
        "h3_cells.geojson",
        "venues.csv",
        "entertainment_intelligence.gpkg",
        "kernel_density.tif",
        "analysis.json",
        "event_frequency_weekday.csv",
        "ticket_price_by_parish.csv",
        "README.md",
    ):
        assert (tmp_path / name).exists(), name
    geojson = json.loads((tmp_path / "venues.geojson").read_text())
    assert {f["properties"]["data_kind"] for f in geojson["features"]} == {"synthetic"}
    readme = (tmp_path / "README.md").read_text()
    assert "SYNTHETIC" in readme and "not evidence of a crowd" in readme
    assert "attendance" not in " ".join(pd.read_csv(tmp_path / "venues.csv").columns)


def test_empty_inputs_do_not_fail(inputs) -> None:
    inputs.venues = inputs.venues.iloc[0:0]
    inputs.events = inputs.events.iloc[0:0]
    r = run_analysis(inputs, params())
    assert r.summary["venues"] == 0 and r.summary["event_listings"] == 0
