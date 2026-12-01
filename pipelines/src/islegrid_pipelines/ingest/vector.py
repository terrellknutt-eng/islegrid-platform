"""Chunked vector/tabular reading and deterministic feature cleaning."""

from __future__ import annotations

import hashlib
import json
import math
import re
import uuid
from collections.abc import Iterator
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import pyogrio
import shapely
from shapely.geometry import MultiLineString, MultiPolygon

from .catalog import Catalog, LayerSpec, Source
from .countries import normalize_subdivision
from .quality import QualityTracker

DEFAULT_CHUNK = 25_000
WGS84 = "EPSG:4326"
FEATURE_NAMESPACE = uuid.UUID("6f0d7a8e-4a4b-5b8e-9c1d-1517e0a1c0de")
PRECISION = 1e-7  # degrees, roughly 1 cm; used only for duplicate keys
QA_COLUMNS = (
    "qa_outside_country_bbox",
    "qa_degenerate",
    "qa_duplicate_geometry",
    "qa_duplicate_source_id",
    "qa_possible_swapped_coordinates",
)


def snake_case(name: str) -> str:
    name = re.sub(r"(?<=[a-z0-9])(?=[A-Z])", "_", name.strip())
    return re.sub(r"[^0-9a-zA-Z]+", "_", name).strip("_").lower()


def dataset_path(path: Path, source: Source) -> str:
    """GDAL path; archives are read in place through /vsizip/ without extracting."""
    if path.suffix.lower() == ".zip":
        member = f"/{source.archive_member}" if source.archive_member else ""
        return f"/vsizip/{path}{member}"
    return str(path)


def iter_vector(
    path: str, spec: LayerSpec, source: Source, chunk_size: int
) -> Iterator[gpd.GeoDataFrame]:
    """Yield bounded chunks. Random-access drivers page by FID; streaming drivers read once."""
    options = {"layer": spec.layer, "where": spec.where}
    if source.format == "osm_pbf":
        # GDAL's OSM driver is sequential; pre-filter with `where` and read the layer once.
        # It spills node indexes to temporary files instead of RAM beyond this size (MB).
        previous = pyogrio.get_gdal_config_option("OSM_MAX_TMPFILE_SIZE")
        pyogrio.set_gdal_config_options({"OSM_MAX_TMPFILE_SIZE": "256"})
        try:
            frame = pyogrio.read_dataframe(path, **options)
        finally:
            pyogrio.set_gdal_config_options({"OSM_MAX_TMPFILE_SIZE": previous})
        yield frame
        return
    if source.format == "geojson":
        # The GeoJSON driver parses the whole document; keep such inputs small.
        yield pyogrio.read_dataframe(path, **options)
        return
    offset = 0
    while True:
        frame = pyogrio.read_dataframe(
            path, **options, skip_features=offset, max_features=chunk_size
        )
        if frame.empty:
            return
        yield frame
        offset += len(frame)
        if len(frame) < chunk_size:
            return


def iter_csv(
    path: Path, spec: LayerSpec, catalog: Catalog, tracker: QualityTracker, chunk_size: int
) -> Iterator[gpd.GeoDataFrame]:
    """Stream a CSV, filter rows, and build points without guessing missing coordinates."""
    lon_col, lat_col = spec.longitude_field, spec.latitude_field
    reader = pd.read_csv(
        path, dtype=str, keep_default_na=False, chunksize=chunk_size, encoding="utf-8"
    )
    min_lon, min_lat, max_lon, max_lat = catalog.bbox
    for chunk in reader:
        if spec.filter_field:
            chunk = chunk[chunk[spec.filter_field].str.strip() == spec.filter_value]
        if chunk.empty:
            continue
        tracker.input_features += len(chunk)
        lon = pd.to_numeric(chunk[lon_col].str.strip(), errors="coerce")
        lat = pd.to_numeric(chunk[lat_col].str.strip(), errors="coerce")
        bad = lon.isna() | lat.isna() | ~np.isfinite(lon) | ~np.isfinite(lat)
        tracker.add("coordinate_unparseable", int(bad.sum()))
        out_of_range = ~bad & ((lon.abs() > 180) | (lat.abs() > 90))
        tracker.add("coordinate_out_of_range", int(out_of_range.sum()))
        null_island = ~bad & (lon == 0) & (lat == 0)
        tracker.add("coordinate_null_island", int(null_island.sum()))
        keep = ~(bad | out_of_range | null_island)
        in_box = lon.between(min_lon, max_lon) & lat.between(min_lat, max_lat)
        swapped_in_box = lat.between(min_lon, max_lon) & lon.between(min_lat, max_lat)
        swapped = keep & ~in_box & swapped_in_box
        tracker.add("possible_swapped_coordinates", int(swapped.sum()))
        chunk = chunk.assign(qa_possible_swapped_coordinates=swapped)[keep]
        geometry = gpd.points_from_xy(lon[keep], lat[keep], crs=WGS84)
        yield gpd.GeoDataFrame(chunk.drop(columns=[lon_col, lat_col]), geometry=geometry)


def _standardize_columns(frame: gpd.GeoDataFrame, spec: LayerSpec) -> gpd.GeoDataFrame:
    renames = {}
    for column in frame.columns:
        if column == frame.geometry.name or column.startswith("qa_"):
            continue
        if column == spec.id_field:
            renames[column] = "source_feature_id"
        else:
            renames[column] = spec.field_map.get(column, snake_case(column))
    targets = list(renames.values())
    if len(targets) != len(set(targets)):
        raise ValueError(f"Column names collide after standardization: {sorted(targets)}")
    frame = frame.rename(columns=renames)
    if spec.keep_fields:
        wanted = set(spec.field_map.values()) | set(spec.keep_fields) | {"source_feature_id"}
        drop = [c for c in frame.columns if c in renames.values() and c not in wanted]
        frame = frame.drop(columns=drop)
    for column in frame.columns:
        if column != frame.geometry.name and frame[column].dtype == object:
            values = frame[column].map(lambda v: v.strip() if isinstance(v, str) else v)
            frame[column] = values.map(lambda v: None if isinstance(v, str) and not v else v)
    return frame


def _numeric(frame: gpd.GeoDataFrame, spec: LayerSpec, tracker: QualityTracker):
    for column in spec.numeric_fields:
        if column not in frame.columns:
            raise ValueError(f"{spec.output}: numeric field {column!r} not found")
        parsed = pd.to_numeric(frame[column], errors="coerce")
        unparseable = frame[column].notna() & parsed.isna()
        for value in frame.loc[unparseable, column].head(3):
            tracker.sample("field_unparseable", f"{column}={value}")
        tracker.add("field_unparseable", int(unparseable.sum()))
        frame[column] = parsed
    return frame


def _coerce(geom, kind: str):
    """Return a geometry of the declared kind (multi for line/polygon) or None."""
    if geom is None or geom.is_empty:
        return None
    if kind == "point":
        if geom.geom_type == "Point":
            return geom
        if geom.geom_type == "MultiPoint" and len(geom.geoms) == 1:
            return geom.geoms[0]
        return None
    wanted = {"line": ("LineString", MultiLineString), "polygon": ("Polygon", MultiPolygon)}
    single, multi = wanted[kind]
    # make_valid can return collections (e.g. polygon + stray line); keep declared parts only.
    parts = [
        g
        for part in shapely.get_parts(geom)
        for g in shapely.get_parts(part)
        if g.geom_type == single and not g.is_empty
    ]
    return multi(parts) if parts else None


def _digest(*parts: bytes | str) -> bytes:
    hasher = hashlib.blake2b(digest_size=16)
    for part in parts:
        hasher.update(part.encode() if isinstance(part, str) else part)
        hasher.update(b"\x00")
    return hasher.digest()


def clean_chunk(
    frame: gpd.GeoDataFrame,
    spec: LayerSpec,
    source: Source,
    catalog: Catalog,
    raw_sha256: str,
    tracker: QualityTracker,
    counted_input: bool = False,
) -> gpd.GeoDataFrame:
    if not counted_input:
        tracker.input_features += len(frame)
    if frame.crs is None:
        tracker.add("crs_missing", len(frame))
        raise ValueError(f"{source.key}/{spec.output}: layer has no CRS; refusing to assume one")
    frame = _numeric(_standardize_columns(frame, spec), spec, tracker)
    geoms = frame.geometry
    missing = geoms.isna() | geoms.is_empty
    tracker.add("geometry_missing", int(missing.sum()))
    frame = frame[~missing]
    coords, index = shapely.get_coordinates(frame.geometry.values, return_index=True)
    bad_rows = np.unique(index[~np.isfinite(coords).all(axis=1)])
    coords_ok = np.ones(len(frame), dtype=bool)
    coords_ok[bad_rows] = False
    tracker.add("geometry_nonfinite", int((~coords_ok).sum()))
    frame = frame[coords_ok]
    if frame.crs.to_epsg() != 4326:
        tracker.metrics["reprojected_from"] = frame.crs.to_string()
        frame = frame.to_crs(WGS84)
    bounds = frame.geometry.bounds
    in_world = (
        (bounds.minx >= -180) & (bounds.maxx <= 180) & (bounds.miny >= -90) & (bounds.maxy <= 90)
    )
    tracker.add("geometry_out_of_wgs84", int((~in_world).sum()))
    frame = frame[in_world]

    invalid = ~frame.geometry.is_valid
    tracker.add("geometry_invalid_repaired", int(invalid.sum()))
    for reason in shapely.is_valid_reason(frame.geometry[invalid].values)[:5]:
        tracker.sample("geometry_invalid_repaired", str(reason))
    geometry = frame.geometry.values.copy()
    if invalid.any():
        geometry[invalid.values] = shapely.make_valid(geometry[invalid.values])
    coerced = [_coerce(g, spec.geometry) for g in geometry]
    wrong = np.array([g is None for g in coerced], dtype=bool)
    tracker.add("geometry_wrong_type", int(wrong.sum()))
    frame = gpd.GeoDataFrame(
        frame.drop(columns=frame.geometry.name)[~wrong],
        geometry=gpd.GeoSeries([g for g in coerced if g is not None], crs=WGS84).values,
        crs=WGS84,
    )

    min_lon, min_lat, max_lon, max_lat = catalog.bbox
    b = frame.geometry.bounds
    inside = (b.minx >= min_lon) & (b.maxx <= max_lon) & (b.miny >= min_lat) & (b.maxy <= max_lat)
    outside = ~inside
    tracker.add("outside_country_bbox", int(outside.sum()))
    frame["qa_outside_country_bbox"] = outside.values

    projected = frame.geometry.to_crs(catalog.projected_crs)
    if spec.geometry == "polygon":
        frame["area_m2"] = projected.area.round(2).values
        degenerate = frame["area_m2"] <= 0
    elif spec.geometry == "line":
        frame["length_m"] = projected.length.round(2).values
        degenerate = frame["length_m"] <= 0
    else:
        degenerate = pd.Series(False, index=frame.index)
    tracker.add("degenerate_geometry", int(degenerate.sum()))
    frame["qa_degenerate"] = degenerate.values

    if "iso_3166_2_source" in frame.columns or spec.admin_level is not None:
        codes, methods = [], []
        source_codes = frame.get("iso_3166_2_source", pd.Series(None, index=frame.index))
        names = frame.get("name", pd.Series(None, index=frame.index))
        for value, name in zip(source_codes, names, strict=True):
            code, method = normalize_subdivision(value, catalog.admin_codes, name)
            codes.append(code)
            methods.append(method)
            if method == "source_code_unrecognized":
                tracker.add("admin_code_unrecognized", sample=str(value))
            elif method == "unmatched":
                tracker.add("admin_code_unmatched", sample=str(name))
        frame["iso_3166_2"] = codes
        frame["iso_3166_2_method"] = methods
    if spec.admin_level is not None:
        frame["admin_level"] = spec.admin_level

    frame = _deduplicate(frame, spec, source, tracker)
    frame["country_iso2"] = catalog.country.iso2
    frame["country_iso3"] = catalog.country.iso3
    frame["data_kind"] = source.data_kind
    frame["source_key"] = source.key
    frame["source_sha256"] = raw_sha256
    frame["license"] = source.license
    frame["observed_at"] = source.observed_at.isoformat() if source.observed_at else None
    for column in QA_COLUMNS:
        if column not in frame.columns:
            frame[column] = False
    return frame


def _deduplicate(
    frame: gpd.GeoDataFrame, spec: LayerSpec, source: Source, tracker: QualityTracker
) -> gpd.GeoDataFrame:
    attribute_columns = sorted(
        c for c in frame.columns if c != frame.geometry.name and not c.startswith("qa_")
    )
    keep, ids, dup_geom, dup_id = [], [], [], []
    rounded = shapely.set_precision(frame.geometry.values, PRECISION, mode="pointwise")
    wkb = shapely.to_wkb(shapely.normalize(rounded))
    records = frame[attribute_columns].to_dict("records")
    for geom_bytes, record in zip(wkb, records, strict=True):
        attrs = json.dumps(record, sort_keys=True, default=_json_value)
        geom_key = _digest(geom_bytes)
        exact_key = _digest(geom_bytes, attrs)
        if exact_key in tracker.seen_exact:
            tracker.add("duplicate_exact_removed")
            keep.append(False)
            continue
        tracker.seen_exact.add(exact_key)
        is_dup_geom = geom_key in tracker.seen_geometry
        tracker.seen_geometry.add(geom_key)
        upstream = record.get("source_feature_id") if spec.id_field else None
        upstream = None if _missing(upstream) else str(upstream)
        if is_dup_geom:
            tracker.add("duplicate_geometry", sample=upstream or exact_key.hex())
        is_dup_id = upstream is not None and upstream in tracker.seen_ids
        if upstream is not None:
            tracker.seen_ids.add(upstream)
        if is_dup_id:
            tracker.add("duplicate_source_id", sample=upstream)
        # Stable IDs: the upstream identifier when unique, otherwise content-derived.
        name = f"{source.key}:{spec.output}:"
        name += upstream if upstream and not is_dup_id else f"{upstream}:{exact_key.hex()}"
        ids.append(str(uuid.uuid5(FEATURE_NAMESPACE, name)))
        dup_geom.append(is_dup_geom)
        dup_id.append(is_dup_id)
        keep.append(True)
    frame = frame[np.array(keep, dtype=bool)].copy()
    frame.insert(0, "feature_id", ids)
    frame["qa_duplicate_geometry"] = dup_geom
    frame["qa_duplicate_source_id"] = dup_id
    return frame


def _missing(value) -> bool:
    return value is None or (isinstance(value, float) and math.isnan(value))


def _json_value(value):
    if isinstance(value, np.generic):
        return value.item()
    return str(value)
