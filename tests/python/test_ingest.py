"""Behavior tests for the ingestion pipeline, using synthetic fixtures only."""

from __future__ import annotations

import json
import os
import stat
from datetime import UTC, datetime
from pathlib import Path

import geopandas as gpd
import numpy as np
import pyogrio
import pytest
import rasterio
from ingest_support import (
    BOWTIE,
    SQUARE,
    FakeResponse,
    FakeSession,
    fixture_routes,
    grid_tiff,
    write_catalog,
)
from islegrid_pipelines.ingest.acquire import AcquisitionError, acquire, raw_root, verify_raw
from islegrid_pipelines.ingest.catalog import CatalogError, load_catalog, parse_catalog
from islegrid_pipelines.ingest.countries import (
    find_country,
    normalize_country,
    normalize_subdivision,
)
from islegrid_pipelines.ingest.postgis import LoadError, load_bundle, resolve_local_database_url
from islegrid_pipelines.ingest.process import process_source
from islegrid_pipelines.ingest.quality import QualityTracker
from islegrid_pipelines.ingest.vector import clean_chunk, snake_case
from shapely.geometry import MultiPolygon, Point, Polygon

ROOT = Path(__file__).resolve().parents[2]
NOW = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)


@pytest.fixture
def catalog(tmp_path):
    return write_catalog(tmp_path)


def acquire_all(catalog, data_dir: Path) -> None:
    session = FakeSession(fixture_routes())
    for source in catalog.sources:
        acquire(source, catalog, data_dir, session=session, now=NOW)


# Catalog -----------------------------------------------------------------------------------


def test_repository_jamaica_catalog_is_valid_and_pending_review() -> None:
    catalog = load_catalog(ROOT / "pipelines/catalog/jamaica.toml")
    assert catalog.country.iso2 == "JM"
    assert len(catalog.admin_codes) == 14
    formats = {source.format for source in catalog.sources}
    assert formats == {"geojson", "gpkg", "shapefile", "csv", "geotiff", "osm_pbf"}
    for source in catalog.sources:
        assert source.url.startswith("https://") and source.license and source.limitations
    assert catalog.source("jm-population-worldpop-2020").data_kind == "estimated"
    assert catalog.source("jm-population-worldpop-2020").observed_at is None
    assert all(bundle.approval.status == "pending" for bundle in catalog.loads)


@pytest.mark.parametrize(
    ("mutate", "message"),
    [
        (lambda s: s.pop("license"), "license"),
        (lambda s: s.update(url="http://example.test/x"), "https"),
        (lambda s: s.update(url="https://user:pw@example.test/x"), "credentials"),
        (lambda s: s.update(data_kind="observed-ish"), "data_kind"),
        (lambda s: s.update(limitations=[]), "limitation"),
        (lambda s: s.update(max_bytes=0), "max_bytes"),
    ],
)
def test_catalog_rejects_missing_or_unsafe_provenance(tmp_path, mutate, message) -> None:
    import tomllib

    write_catalog(tmp_path)
    data = tomllib.loads((tmp_path / "catalog.toml").read_text())
    mutate(data["sources"][0])
    with pytest.raises(CatalogError, match=message):
        parse_catalog(data, tmp_path / "catalog.toml")


def test_catalog_rejects_mixed_provenance_bundles_and_unreviewed_approval(tmp_path) -> None:
    import tomllib

    write_catalog(tmp_path)
    data = tomllib.loads((tmp_path / "catalog.toml").read_text())
    data["sources"][1]["data_kind"] = "observed"
    with pytest.raises(CatalogError, match="exactly one provenance class"):
        parse_catalog(data, tmp_path / "c.toml")
    data["sources"][1]["data_kind"] = "synthetic"
    data["loads"][0]["approval"] = {"status": "approved", "reviewer": "x"}
    with pytest.raises(CatalogError, match="confidence"):
        parse_catalog(data, tmp_path / "c.toml")


# Countries ---------------------------------------------------------------------------------


@pytest.mark.parametrize("value", ["JM", "jam", "388", 388, "Jamaica", " jamaica "])
def test_country_identifiers_normalize_to_iso(value) -> None:
    country = normalize_country(value)
    assert (country.iso2, country.iso3, country.numeric) == ("JM", "JAM", "388")


def test_unknown_countries_are_not_guessed() -> None:
    assert find_country("Jamaika") is None
    assert find_country("") is None
    with pytest.raises(ValueError):
        normalize_country("XX")


def test_subdivisions_accept_reviewed_codes_and_exact_names_only() -> None:
    codes = {"JM-01": "Kingston", "JM-02": "Saint Andrew"}
    assert normalize_subdivision("jm-01", codes) == ("JM-01", "source_code")
    assert normalize_subdivision("JM-99", codes, "Kingston") == (None, "source_code_unrecognized")
    assert normalize_subdivision(None, codes, "St. Andrew") == ("JM-02", "exact_name_match")
    assert normalize_subdivision("", codes, "Andrew") == (None, "unmatched")


# Acquisition -------------------------------------------------------------------------------


def test_acquire_keeps_read_only_raw_copy_and_complete_manifest(tmp_path, catalog) -> None:
    source = catalog.source("syn-country")
    session = FakeSession(fixture_routes())
    manifest, new = acquire(source, catalog, tmp_path, session=session, now=NOW)
    assert new
    directory = raw_root(tmp_path, source, catalog) / manifest.sha256[:16]
    raw = directory / "country.geojson"
    assert raw.read_bytes() == fixture_routes()[source.url].body
    assert not raw.stat().st_mode & stat.S_IWUSR
    stored = json.loads((directory / "manifest.json").read_text())
    for field in ("download_url", "license", "sha256", "acquired_at", "coverage", "limitations"):
        assert stored[field]
    assert stored["data_kind"] == "synthetic"
    assert stored["acquired_at"] == NOW.isoformat()
    assert verify_raw(manifest, directory) == raw

    again, new = acquire(source, catalog, tmp_path, session=session)
    assert not new and again == manifest and len(session.requested) == 1
    again, new = acquire(source, catalog, tmp_path, session=session, refresh=True)
    assert not new and again.sha256 == manifest.sha256 and len(session.requested) == 2
    assert not list(directory.parent.glob(".download-*"))


def test_acquire_detects_tampering(tmp_path, catalog) -> None:
    source = catalog.source("syn-country")
    manifest, _ = acquire(source, catalog, tmp_path, session=FakeSession(fixture_routes()))
    directory = raw_root(tmp_path, source, catalog) / manifest.sha256[:16]
    raw = directory / manifest.raw_file
    raw.chmod(0o600)
    raw.write_bytes(b"{}")
    with pytest.raises(AcquisitionError, match="changed"):
        verify_raw(manifest, directory)


def test_acquire_refuses_https_downgrade_and_oversized_or_mismatched_downloads(
    tmp_path, catalog
) -> None:
    source = catalog.source("syn-country")
    redirect = FakeResponse(source.url, status=307, location="http://example.test/x")
    with pytest.raises(AcquisitionError, match="non-HTTPS"):
        acquire(source, catalog, tmp_path, session=FakeSession({source.url: redirect}))

    big = FakeResponse(source.url, b"x" * (source.max_bytes + 1))
    big.headers = {}  # no declared length: the streaming limit must still apply
    with pytest.raises(AcquisitionError, match="max_bytes"):
        acquire(source, catalog, tmp_path, session=FakeSession({source.url: big}))

    from dataclasses import replace

    pinned = replace(source, expected_md5="0" * 32)
    with pytest.raises(AcquisitionError, match="MD5"):
        acquire(pinned, catalog, tmp_path, session=FakeSession(fixture_routes()))
    assert not list(raw_root(tmp_path, source, catalog).rglob("*.geojson"))


# Vector cleaning ---------------------------------------------------------------------------


def test_snake_case() -> None:
    assert snake_case("shapeName") == "shape_name"
    assert snake_case(" Elevation (ft) ") == "elevation_ft"


def test_clean_chunk_repairs_flags_and_deduplicates(catalog) -> None:
    source = catalog.source("syn-admin")
    spec = source.layers[0]
    frame = gpd.GeoDataFrame(
        {
            "shapeID": ["A1", "A2", "A3", "A4", "A5", "A6"],
            "shapeName": ["Kingston", "  St. Andrew ", "Kingston", "Far", "Empty", "Kingston"],
            "shapeISO": ["JM-01", "", "JM-01", None, "JM-02", "JM-01"],
        },
        geometry=[
            Polygon(SQUARE),
            Polygon(BOWTIE),
            Polygon(SQUARE),
            Polygon([(10, 10), (11, 10), (11, 11), (10, 10)]),
            None,
            Polygon(SQUARE),
        ],
        crs="EPSG:4326",
    )
    frame.loc[5, "shapeID"] = "A1"  # exact duplicate of the first row
    tracker = QualityTracker("subdivisions")
    cleaned = clean_chunk(frame, spec, source, catalog, "f" * 64, tracker)

    assert tracker.counts["geometry_missing"] == 1
    assert tracker.counts["geometry_invalid_repaired"] == 1
    assert tracker.counts["duplicate_exact_removed"] == 1
    assert tracker.counts["duplicate_geometry"] == 1
    assert tracker.counts["outside_country_bbox"] == 1
    assert tracker.counts["admin_code_unmatched"] == 1
    assert list(cleaned.source_feature_id) == ["A1", "A2", "A3", "A4"]
    assert cleaned.geometry.is_valid.all()
    assert all(isinstance(geom, MultiPolygon) for geom in cleaned.geometry)
    assert cleaned.crs.to_epsg() == 4326
    andrew = cleaned.set_index("source_feature_id").loc["A2"]
    assert andrew["name"] == "St. Andrew"
    assert (andrew.iso_3166_2, andrew.iso_3166_2_method) == ("JM-02", "exact_name_match")
    far = cleaned.set_index("source_feature_id").loc["A4"]
    assert far.iso_3166_2 is None and far.qa_outside_country_bbox
    assert cleaned.set_index("source_feature_id").loc["A3"].qa_duplicate_geometry
    assert set(cleaned.data_kind) == {"synthetic"}
    assert (cleaned.area_m2 > 0).all()

    again = clean_chunk(frame, spec, source, catalog, "f" * 64, QualityTracker("x"))
    assert list(again.feature_id) == list(cleaned.feature_id)  # stable IDs


def test_clean_chunk_requires_crs_and_reprojects_projected_input(catalog) -> None:
    source = catalog.source("syn-admin")
    frame = gpd.GeoDataFrame({"shapeID": ["A1"]}, geometry=[Polygon(SQUARE)])
    with pytest.raises(ValueError, match="no CRS"):
        clean_chunk(frame, source.layers[0], source, catalog, "f" * 64, QualityTracker("x"))
    projected = gpd.GeoDataFrame(
        {"shapeID": ["A1"], "shapeName": ["Kingston"]}, geometry=[Polygon(SQUARE)], crs=4326
    ).to_crs("EPSG:3448")
    tracker = QualityTracker("x")
    cleaned = clean_chunk(projected, source.layers[0], source, catalog, "f" * 64, tracker)
    assert cleaned.crs.to_epsg() == 4326
    assert tracker.metrics["reprojected_from"] == "EPSG:3448"
    assert np.allclose(cleaned.geometry.iloc[0].bounds, Polygon(SQUARE).bounds, atol=1e-6)


def test_points_of_wrong_type_are_dropped(catalog) -> None:
    source = catalog.source("syn-admin")
    frame = gpd.GeoDataFrame(
        {"shapeID": ["P"], "shapeName": ["Kingston"]}, geometry=[Point(-77.4, 18.0)], crs=4326
    )
    tracker = QualityTracker("x")
    assert clean_chunk(frame, source.layers[0], source, catalog, "f" * 64, tracker).empty
    assert tracker.counts["geometry_wrong_type"] == 1


# End-to-end processing ---------------------------------------------------------------------


def test_process_csv_streams_in_chunks_and_never_guesses_coordinates(tmp_path, catalog) -> None:
    acquire_all(catalog, tmp_path)
    directory, report, new = process_source(
        catalog.source("syn-points"), catalog, tmp_path, chunk_size=2, now=NOW
    )
    assert new
    layer = report["layers"][0]
    checks = {check["check_name"]: check["issue_count"] for check in layer["checks"]}
    assert layer["input_features"] == 7  # ZZ row filtered out
    assert checks["coordinate_unparseable"] == 1
    assert checks["coordinate_null_island"] == 1
    assert checks["possible_swapped_coordinates"] == 1
    assert checks["duplicate_exact_removed"] == 1
    assert checks["duplicate_geometry"] == 1
    assert checks["admin_code_unrecognized"] == 1
    assert checks["field_unparseable"] == 1
    assert layer["output_features"] == 4
    assert not report["passed"]

    points = pyogrio.read_dataframe(directory / "syn-points.gpkg").set_index("source_feature_id")
    assert points.loc["4", "qa_possible_swapped_coordinates"]
    assert points.loc["4", "geometry"].x == pytest.approx(18.05)  # flagged, not swapped
    assert np.isnan(points.loc["6", "height"]) and points.loc["6", "iso_3166_2"] is None
    assert points.loc["1", "height"] == 12
    assert set(points.data_kind) == {"synthetic"}
    assert (directory / "quality_report.md").read_text().startswith("# Quality report")
    lineage = json.loads((directory / "lineage.json").read_text())
    assert lineage["raw_manifest"]["sha256"] == report["raw_sha256"]

    _, _, new = process_source(catalog.source("syn-points"), catalog, tmp_path, chunk_size=2)
    assert not new  # versioned outputs are not rewritten


def test_process_raster_masks_invalid_cells_without_changing_valid_values(
    tmp_path, catalog
) -> None:
    acquire_all(catalog, tmp_path)
    directory, report, _ = process_source(catalog.source("syn-grid"), catalog, tmp_path)
    layer = report["layers"][0]
    checks = {check["check_name"]: check["issue_count"] for check in layer["checks"]}
    assert checks["raster_below_valid_min"] == 1 and checks["raster_nonfinite"] == 1
    assert layer["metrics"]["valid_cells"] == 13
    assert layer["metrics"]["valid_sum"] == pytest.approx(114)
    with rasterio.open(directory / "syn-grid.tif") as cleaned:
        assert cleaned.crs.to_epsg() == 4326
        assert cleaned.nodata == -99999
        assert cleaned.tags()["data_kind"] == "synthetic"
        values = cleaned.read(1)
    assert values[0, 1] == -99999 and values[1, 1] == -99999 and values[3, 3] == 15


def test_process_raster_without_crs_is_rejected(tmp_path, catalog) -> None:
    source = catalog.source("syn-grid")
    routes = {source.url: FakeResponse(source.url, grid_tiff(crs=None))}
    acquire(source, catalog, tmp_path, session=FakeSession(routes))
    with pytest.raises(ValueError, match="no CRS"):
        process_source(source, catalog, tmp_path)
    assert not list((tmp_path / "processed").rglob("*.tif"))  # no partial output left


# PostGIS -----------------------------------------------------------------------------------


def test_loader_refuses_unapproved_bundles_and_remote_databases(tmp_path, catalog) -> None:
    with pytest.raises(LoadError, match="not approved"):
        load_bundle(catalog, catalog.load("syn-boundaries"), tmp_path, connection=None)
    with pytest.raises(LoadError, match="non-loopback"):
        resolve_local_database_url("postgresql://user@db.example.com:5432/postgres")


def _local_database_url() -> str | None:
    url = os.environ.get("ISLEGRID_TEST_DATABASE_URL")
    try:
        return resolve_local_database_url(url)
    except Exception:
        return None


def test_loader_writes_approved_bundle_idempotently_to_local_postgis(tmp_path) -> None:
    psycopg = pytest.importorskip("psycopg")
    url = _local_database_url()
    if url is None:
        pytest.skip("local Supabase is not running")
    catalog = write_catalog(tmp_path, approved=True)
    acquire_all(catalog, tmp_path)
    for key in ("syn-country", "syn-admin"):
        process_source(catalog.source(key), catalog, tmp_path)
    bundle = catalog.load("syn-boundaries")
    try:
        connection = psycopg.connect(url, connect_timeout=3)
    except psycopg.OperationalError:
        pytest.skip("local Supabase is not reachable")
    with connection, connection.transaction(force_rollback=True):
        first = load_bundle(catalog, bundle, tmp_path, connection)
        assert first.inserted["countries"] == 1
        assert first.inserted["administrative_boundaries"] == 2
        assert first.inserted["data_quality_reports"] > 0
        rows = connection.execute(
            """select b.boundary_code, b.data_kind::text, b.confidence::float,
                      extensions.st_geometrytype(b.geom), extensions.st_srid(b.geom),
                      extensions.st_isvalid(b.geom), c.code
               from public.administrative_boundaries b
               join public.countries c on c.id = b.country_id and c.dataset_id = b.dataset_id
               where b.dataset_id = %s order by b.boundary_code""",
            (first.dataset_id,),
        ).fetchall()
        assert rows == [
            ("JM-01", "synthetic", 0.5, "ST_MultiPolygon", 4326, True, "JM"),
            ("JM-02", "synthetic", 0.5, "ST_MultiPolygon", 4326, True, "JM"),
        ]
        second = load_bundle(catalog, bundle, tmp_path, connection)
        assert second.already_loaded and second.dataset_id == first.dataset_id
