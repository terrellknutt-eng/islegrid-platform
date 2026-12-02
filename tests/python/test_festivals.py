"""Festival module tests on an invented street grid (no real festival data)."""

from __future__ import annotations

from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import pytest
import rasterio
from islegrid_pipelines.festivals import core
from rasterio.transform import from_origin
from shapely.geometry import LineString, Point

ROOT = Path(__file__).resolve().parents[2]
CRS = "EPSG:3448"
M = 1 / 111_320


def at(x: float, y: float) -> Point:
    return Point(-76.80 + x * M * 1.05, 18.00 + y * M)


@pytest.fixture
def roads() -> gpd.GeoDataFrame:
    # "Main Street" runs west-east; "A Avenue" and "B Avenue" cross it at x=200 and x=600.
    # "Loop Road" makes the only road path from (0,0) to (0,400) go via x=800 (detour).
    lines = {
        "Main Street": [at(0, 0), at(800, 0)],
        "A Avenue": [at(200, -100), at(200, 100)],
        "B Avenue": [at(600, -100), at(600, 100)],
        "Loop Road": [at(800, 0), at(800, 400), at(0, 400)],
    }
    return gpd.GeoDataFrame(
        {"name": list(lines), "highway": "residential"},
        geometry=[LineString(c) for c in lines.values()],
        crs="EPSG:4326",
    )


def test_repository_festival_config_and_records_are_sourced() -> None:
    folder = ROOT / "pipelines/festivals/jamaica_carnival_2026"
    fest = core.load_festival(folder / "festival.toml")
    assert fest.crs == "EPSG:3448" and fest.params["buffers_m"] == [100, 250, 500]
    events = core.read_events(folder / "events.csv")
    assert events["source_url"].str.startswith("https://").all()
    closures = core.read_sourced(folder / "closures.csv", ("closure_id", "street_name"))
    assert len(closures) == 17  # JCF advisory segments (2026-12-02 update)
    routes = core.read_sourced(folder / "routes.csv", ("route_id",))
    assert routes.empty  # no verified turn-by-turn route was published


def test_records_without_sources_or_currency_are_rejected(tmp_path) -> None:
    header = (
        "event_id,name,event_type,starts_at,ends_at,venue_name,longitude,latitude,"
        "location_source,price_min,price_max,currency,price_source_url,source_url,notes\n"
    )
    path = tmp_path / "e.csv"
    path.write_text(
        header + "E1,x,fete,2026-04-10T20:00:00-05:00,,,,,,5000,,,,https://example.invalid/e,\n"
    )
    with pytest.raises(core.RecordError, match="currency"):
        core.read_events(path)
    path.write_text(header + "E1,x,fete,2026-04-10T20:00:00,,,,,,,,,,https://example.invalid/e,\n")
    with pytest.raises(core.RecordError, match="UTC offset"):
        core.read_events(path)
    path.write_text(header + "E1,x,fete,2026-04-10T20:00:00-05:00,,,,,,,,,,,\n")
    with pytest.raises(core.RecordError, match="source_url"):
        core.read_events(path)


def test_closure_clipped_between_cross_streets(roads) -> None:
    closures = pd.DataFrame(
        [
            {
                "closure_id": "C1",
                "street_name": "Main Street",
                "from_street": "A Avenue",
                "to_street": "B Avenue",
                "source_url": "https://example.invalid/c",
            }
        ]
    )
    corridor = core.closure_corridors(closures, roads, CRS).iloc[0]
    assert corridor["matched"] == "between_cross_streets"
    assert corridor["length_m"] == pytest.approx(400, rel=0.03)


def test_network_distance_is_reported_separately_and_never_shorter(roads) -> None:
    network = core.RoadNetwork(roads, CRS, snap_max_m=50)
    origin = gpd.GeoSeries([at(0, 0)], crs="EPSG:4326")
    target = gpd.GeoSeries([at(0, 400)], crs="EPSG:4326")
    straight = core.nearest_euclidean(origin, target, CRS)[0]
    by_road = network.nearest_distance(origin, target, cutoff=5000)[0]
    assert straight == pytest.approx(400, rel=0.03)
    assert by_road == pytest.approx(800 + 400 + 800, rel=0.03)  # around the loop
    far = gpd.GeoSeries([at(0, 2000)], crs="EPSG:4326")
    assert np.isnan(network.nearest_distance(far, target, cutoff=5000)[0])  # not snapped


def test_routes_keep_straight_and_network_geometries(roads) -> None:
    network = core.RoadNetwork(roads, CRS, snap_max_m=50)
    routes = pd.DataFrame(
        [
            {
                "route_id": "R1",
                "band": "Test",
                "sequence": "1",
                "longitude": at(0, 0).x,
                "latitude": at(0, 0).y,
                "source_url": "https://example.invalid/r",
            },
            {
                "route_id": "R1",
                "band": "Test",
                "sequence": "2",
                "longitude": at(0, 400).x,
                "latitude": at(0, 400).y,
                "source_url": "https://example.invalid/r",
            },
        ]
    )
    frame = core.route_corridors(routes, network, CRS).set_index("geometry_type")
    assert frame.loc["straight_line", "length_m"] == pytest.approx(400, rel=0.03)
    assert frame.loc["road_network", "length_m"] == pytest.approx(2000, rel=0.03)


def test_buffers_count_infrastructure_and_population(roads, tmp_path) -> None:
    raster = tmp_path / "pop.tif"
    with rasterio.open(
        raster,
        "w",
        driver="GTiff",
        width=40,
        height=40,
        count=1,
        dtype="float32",
        crs="EPSG:4326",
        nodata=-1,
        transform=from_origin(-76.801, 18.006, 0.0003, 0.0003),
    ) as dst:
        dst.write(np.ones((1, 40, 40), dtype="float32"))
    corridor = gpd.GeoDataFrame(geometry=[LineString([at(0, 0), at(800, 0)])], crs="EPSG:4326")
    infra = gpd.GeoDataFrame(
        {
            "group": ["commercial", "commercial", "parking"],
            "subtype": ["amenity=bar", "amenity=bar", "amenity=parking"],
        },
        geometry=[at(100, 50), at(100, 300), at(400, 80)],
        crs="EPSG:4326",
    )
    table, zones = core.buffer_summary(corridor, infra, [100, 400], CRS, str(raster))
    rows = table.set_index("buffer_m")
    assert rows.loc[100, "commercial_total"] == 1 and rows.loc[400, "commercial_total"] == 2
    assert rows.loc[100, "parking_total"] == 1
    assert 0 < rows.loc[100, "population_estimate"] < rows.loc[400, "population_estimate"]
    assert len(zones) == 2


def test_scheduling_overlap_and_no_attendance_fields() -> None:
    ts = lambda s: pd.Timestamp(s)  # noqa: E731
    events = gpd.GeoDataFrame(
        {
            "event_id": ["A", "B", "C"],
            "venue_name": ["V", "V", "W"],
            "starts_at": [
                ts("2026-04-10T20:00-05:00"),
                ts("2026-04-10T22:00-05:00"),
                ts("2026-04-10T21:00-05:00"),
            ],
            "ends_at": [ts("2026-04-11T02:00-05:00"), ts("2026-04-11T04:00-05:00"), None],
        },
        geometry=[at(0, 0), at(0, 0), None],
        crs="EPSG:4326",
    )
    daily, overlap = core.temporal(events, "America/Jamaica")
    pairs = {(r.event_a, r.event_b): r.overlap for r in overlap.itertuples()}
    assert pairs[("A", "B")] is True
    assert pairs[("A", "C")] == "same_date_times_unknown"
    assert daily["events"].sum() == 3
    utilization = core.utilization(events)
    assert set(utilization.columns) == {"venue_name", "year", "listed_events"}
    assert core.h3_density(events, 9)["events"].sum() == 2  # unmapped events are not placed


def test_projection_shifts_dates_and_labels_estimates() -> None:
    from datetime import date

    import pandas as pd
    from islegrid_pipelines.festivals.projection import project, series_key

    base = pd.DataFrame(
        [
            {
                "event_id": "JC26-FETE",
                "starts_at": "2026-04-11T18:00:00-05:00",
                "ends_at": "",
                "price_min": "50",
                "currency": "USD",
            }
        ]
    )
    out = project(base, date(2026, 4, 12), date(2027, 4, 4))
    row = out.iloc[0]
    assert row["starts_at"].startswith("2027-04-03T18:00")
    assert row["status"] == "projected" and row["data_kind"] == "estimated"
    assert row["event_id"] == "PROJ-FETE" and row["based_on_event_id"] == "JC26-FETE"
    assert series_key("JC27-ROADMARCH") == "ROADMARCH"
