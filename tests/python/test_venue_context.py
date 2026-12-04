"""Tests for EPSG:3448 venue zone context calculations and /v1/venues/{id}/context."""

from __future__ import annotations

import geopandas as gpd
import pandas as pd
import pytest
from fastapi.testclient import TestClient
from islegrid_api.config import Settings
from islegrid_api.main import create_app
from islegrid_pipelines.venues.context import (
    MEASUREMENT_CRS,
    NOISE_NOTE,
    PARKING_ESTIMATE_METHOD,
    compute_venue_context,
    parse_hstore_tags,
)
from shapely.geometry import Point, box

# Anchor point in EPSG:3448 (JAD2001 / Jamaica Metric Grid) near Kingston for exact metric geometry.
ORIGIN_X = 770_000.0
ORIGIN_Y = 650_000.0


def _to_wgs84(gdf_metric: gpd.GeoDataFrame) -> gpd.GeoDataFrame:
    return gdf_metric.set_crs(MEASUREMENT_CRS, allow_override=True).to_crs("EPSG:4326")


def test_parse_hstore_tags() -> None:
    tags = parse_hstore_tags('"amenity"=>"parking","capacity"=>"45","name"=>"Main\\"Lot"')
    assert tags["amenity"] == "parking"
    assert tags["capacity"] == "45"
    assert tags["name"] == 'Main"Lot'
    assert parse_hstore_tags(None) == {}


def test_noise_screening_radii_and_flags() -> None:
    venues = _to_wgs84(
        gpd.GeoDataFrame(
            {"venue_id": ["v_close", "v_mid", "v_far"]},
            geometry=[
                Point(ORIGIN_X, ORIGIN_Y),
                Point(ORIGIN_X + 5_000.0, ORIGIN_Y),
                Point(ORIGIN_X + 10_000.0, ORIGIN_Y),
            ],
        )
    )
    sensitive = _to_wgs84(
        gpd.GeoDataFrame(
            {
                "name": ["Test Clinic", "Test School", "Mid Residential", "Far Church"],
                "kind": ["clinic", "school", "residential", "place_of_worship"],
            },
            geometry=[
                Point(ORIGIN_X + 80.0, ORIGIN_Y),  # 80 m from v_close
                Point(ORIGIN_X + 400.0, ORIGIN_Y),  # 400 m from v_close
                Point(ORIGIN_X + 5_000.0 + 350.0, ORIGIN_Y),  # 350 m from v_mid (>250, <=500)
                Point(ORIGIN_X + 10_000.0 + 700.0, ORIGIN_Y),  # 700 m from v_far (>500)
            ],
        )
    )
    empty_parking = gpd.GeoDataFrame(columns=["name", "capacity", "geometry"], crs="EPSG:4326")
    empty_transit = gpd.GeoDataFrame(columns=["name", "kind", "geometry"], crs="EPSG:4326")

    out = compute_venue_context(venues, sensitive, empty_parking, empty_transit).set_index(
        "venue_id"
    )

    assert out.loc["v_close", "noise_flag"] == "review"
    assert out.loc["v_close", "noise_label"] == NOISE_NOTE
    assert int(out.loc["v_close", "noise_within_100m"]) == 1
    assert int(out.loc["v_close", "noise_within_250m"]) == 1
    assert int(out.loc["v_close", "noise_within_500m"]) == 2
    assert out.loc["v_close", "nearest_sensitive_name"] == "Test Clinic"
    assert out.loc["v_close", "nearest_sensitive_distance_m"] == pytest.approx(80.0, abs=0.5)

    # Sensitive place between 250 m and 500 m -> flag stays "clear" while 500 m count records 1.
    assert out.loc["v_mid", "noise_flag"] == "clear"
    assert int(out.loc["v_mid", "noise_within_250m"]) == 0
    assert int(out.loc["v_mid", "noise_within_500m"]) == 1
    assert out.loc["v_mid", "nearest_sensitive_name"] == "Mid Residential"
    assert out.loc["v_mid", "nearest_sensitive_distance_m"] == pytest.approx(350.0, abs=0.5)

    # Sensitive place beyond 500 m -> clear and nearest fields stay null.
    assert out.loc["v_far", "noise_flag"] == "clear"
    assert int(out.loc["v_far", "noise_within_500m"]) == 0
    assert pd.isna(out.loc["v_far", "nearest_sensitive_name"])
    assert pd.isna(out.loc["v_far", "nearest_sensitive_distance_m"])


def test_parking_capacity_vs_estimate_and_no_parking_unavailable() -> None:
    venues = _to_wgs84(
        gpd.GeoDataFrame(
            {"venue_id": ["v_area_only", "v_tagged", "v_none"]},
            geometry=[
                Point(ORIGIN_X, ORIGIN_Y),
                Point(ORIGIN_X + 5_000.0, ORIGIN_Y),
                Point(ORIGIN_X + 10_000.0, ORIGIN_Y),
            ],
        )
    )
    # 26 m x 20 m = 520 m² polygon -> floor(520 / 25) = 20 estimated spaces.
    parking = _to_wgs84(
        gpd.GeoDataFrame(
            {
                "name": ["Area Lot", "Tagged Lot", "Distant Lot"],
                "capacity": [None, 45, 100],
            },
            geometry=[
                box(ORIGIN_X + 100.0, ORIGIN_Y, ORIGIN_X + 126.0, ORIGIN_Y + 20.0),
                box(ORIGIN_X + 5_050.0, ORIGIN_Y, ORIGIN_X + 5_076.0, ORIGIN_Y + 20.0),
                box(ORIGIN_X + 10_800.0, ORIGIN_Y, ORIGIN_X + 10_826.0, ORIGIN_Y + 20.0),
            ],
        )
    )
    transit = _to_wgs84(
        gpd.GeoDataFrame(
            {"name": ["Stop 1", "Taxi Stand"], "kind": ["bus_stop", "taxi"]},
            geometry=[
                Point(ORIGIN_X + 120.0, ORIGIN_Y),
                Point(ORIGIN_X + 300.0, ORIGIN_Y),
            ],
        )
    )
    empty_sens = gpd.GeoDataFrame(columns=["name", "kind", "geometry"], crs="EPSG:4326")

    out = compute_venue_context(venues, empty_sens, parking, transit).set_index("venue_id")

    # Polygon without capacity tag: capacity stays NA (never 0), estimated_spaces = floor(area/25).
    assert out.loc["v_area_only", "parking_status"] == "available"
    assert pd.isna(out.loc["v_area_only", "parking_osm_capacity"])
    assert int(out.loc["v_area_only", "parking_estimated_spaces"]) == 20
    assert out.loc["v_area_only", "parking_data_kind"] == "estimated"
    assert out.loc["v_area_only", "parking_method"] == PARKING_ESTIMATE_METHOD
    assert out.loc["v_area_only", "transit_status"] == "available"
    assert int(out.loc["v_area_only", "transit_count_500m"]) == 2
    assert out.loc["v_area_only", "transit_nearest_distance_m"] == pytest.approx(120.0, abs=0.5)
    assert out.loc["v_area_only", "foot_traffic_status"] == "unavailable"

    # Polygon with explicit OSM capacity tag: observed capacity preserved.
    assert out.loc["v_tagged", "parking_status"] == "available"
    assert int(out.loc["v_tagged", "parking_osm_capacity"]) == 45
    assert out.loc["v_tagged", "parking_data_kind"] == "observed"
    assert out.loc["v_tagged", "parking_method"] == "osm_capacity_tag"

    # No parking or transit within 500 m -> unavailable + null/NA (never 0).
    assert out.loc["v_none", "parking_status"] == "unavailable"
    assert pd.isna(out.loc["v_none", "parking_count_500m"])
    assert pd.isna(out.loc["v_none", "parking_total_area_m2"])
    assert pd.isna(out.loc["v_none", "parking_osm_capacity"])
    assert pd.isna(out.loc["v_none", "parking_estimated_spaces"])
    assert out.loc["v_none", "transit_status"] == "unavailable"
    assert pd.isna(out.loc["v_none", "transit_count_500m"])
    assert out.loc["v_none", "foot_traffic_status"] == "unavailable"


def test_v1_venue_context_endpoint_and_list_summary() -> None:
    api = TestClient(
        create_app(Settings(_env_file=None, environment="test", rate_limit_per_minute=120))
    )

    venues_res = api.get("/v1/venues", params={"limit": 50})
    assert venues_res.status_code == 200
    items = venues_res.json()["items"]
    assert len(items) > 0

    first = items[0]
    summary = first.get("context_summary")
    assert summary is not None
    assert summary["noise_flag"] in {"review", "clear"}
    assert summary["noise_note"] == NOISE_NOTE
    assert summary["foot_traffic_status"] == "unavailable"

    ctx_res = api.get(f"/v1/venues/{first['venue_id']}/context")
    assert ctx_res.status_code == 200
    body = ctx_res.json()
    assert body["meta"]["api_version"] == "v1"
    item = body["item"]
    assert item["venue_id"] == first["venue_id"]
    assert item["measurement_crs"] == "EPSG:3448"
    expected_label = "Noise screening (distance to sensitive places), not measured sound"
    assert item["noise"]["label"] == expected_label
    assert item["noise"]["note"] == NOISE_NOTE
    assert item["foot_traffic"]["status"] == "unavailable"

    # Check a venue without mapped parking within 500 m returns unavailable/nulls, never 0.
    unavail_venue = next(
        (
            v
            for v in items
            if (v.get("context_summary") or {}).get("parking_status") == "unavailable"
        ),
        None,
    )
    assert unavail_venue is not None
    unavail_ctx = api.get(f"/v1/venues/{unavail_venue['venue_id']}/context").json()["item"]
    assert unavail_ctx["parking"]["status"] == "unavailable"
    assert unavail_ctx["parking"]["count_500m"] is None
    assert unavail_ctx["parking"]["capacity"] is None
    assert unavail_ctx["parking"]["estimated_spaces"] is None
    assert unavail_ctx["parking"]["label"] == "Unavailable"

    missing = api.get("/v1/venues/NON-EXISTENT-VENUE-ID/context")
    assert missing.status_code == 404
    assert missing.json()["detail"]["error"]["code"] == "venue_not_found"
