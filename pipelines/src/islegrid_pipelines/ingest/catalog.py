"""Typed, validated source catalogs (TOML). Catalogs hold metadata only, never data."""

from __future__ import annotations

import re
import tomllib
from dataclasses import dataclass, field
from datetime import date, datetime
from pathlib import Path
from typing import Literal

from .countries import Country, normalize_country

DataKind = Literal["observed", "estimated", "synthetic"]
SourceFormat = Literal["geojson", "gpkg", "shapefile", "csv", "geotiff", "osm_pbf"]
GeometryKind = Literal["point", "line", "polygon"]

DATA_KINDS = {"observed", "estimated", "synthetic"}
FORMATS = {"geojson", "gpkg", "shapefile", "csv", "geotiff", "osm_pbf"}
GEOMETRY_KINDS = {"point", "line", "polygon"}
TARGET_TABLES = {"countries", "administrative_boundaries"}
SENSITIVITIES = {"public", "partner_confidential"}
KEY_PATTERN = re.compile(r"^[a-z0-9][a-z0-9-]{1,62}$")
HEX = re.compile(r"^[0-9a-f]+$")


class CatalogError(ValueError):
    """A catalog entry is missing required provenance or is internally inconsistent."""


@dataclass(frozen=True)
class LayerSpec:
    """One output layer read from a source (a source may yield several, e.g. OSM)."""

    output: str
    geometry: GeometryKind
    layer: str | None = None
    where: str | None = None
    field_map: dict[str, str] = field(default_factory=dict)
    keep_fields: tuple[str, ...] = ()
    numeric_fields: tuple[str, ...] = ()
    id_field: str | None = None
    admin_level: int | None = None
    target_table: str | None = None
    # CSV-only options.
    longitude_field: str | None = None
    latitude_field: str | None = None
    filter_field: str | None = None
    filter_value: str | None = None


@dataclass(frozen=True)
class Source:
    key: str
    title: str
    format: SourceFormat
    data_kind: DataKind
    url: str
    landing_page: str
    license: str
    license_url: str
    attribution: str
    coverage: str
    reference_period: str
    observed_at: datetime | None
    limitations: tuple[str, ...]
    method: str
    max_bytes: int
    layers: tuple[LayerSpec, ...]
    enabled: bool = True
    expected_md5: str | None = None
    expected_sha256: str | None = None
    archive_member: str | None = None
    raster_band: int = 1
    raster_units: str | None = None
    raster_valid_min: float | None = None
    raster_resampling: str | None = None


@dataclass(frozen=True)
class Approval:
    status: Literal["pending", "approved"]
    reviewer: str | None = None
    reviewed_on: date | None = None
    confidence: float | None = None
    rationale: str | None = None


@dataclass(frozen=True)
class LoadBundle:
    """Sources loaded together as one database dataset (required by composite FKs)."""

    key: str
    name: str
    sources: tuple[str, ...]
    sensitivity: str
    approval: Approval


@dataclass(frozen=True)
class Catalog:
    path: Path
    country: Country
    projected_crs: str
    bbox: tuple[float, float, float, float]
    admin_codes: dict[str, str]
    sources: tuple[Source, ...]
    loads: tuple[LoadBundle, ...]

    def source(self, key: str) -> Source:
        for source in self.sources:
            if source.key == key:
                return source
        raise CatalogError(f"Unknown source {key!r}")

    def load(self, key: str) -> LoadBundle:
        for bundle in self.loads:
            if bundle.key == key:
                return bundle
        raise CatalogError(f"Unknown load bundle {key!r}")


def _text(entry: dict, name: str, where: str) -> str:
    value = entry.get(name)
    if not isinstance(value, str) or not value.strip():
        raise CatalogError(f"{where}: {name!r} is required")
    return value.strip()


def _https(value: str, where: str) -> str:
    if not value.startswith("https://"):
        raise CatalogError(f"{where}: URLs must use https")
    if "@" in value.split("/")[2] or "token=" in value.lower() or "signature=" in value.lower():
        raise CatalogError(f"{where}: URLs must not embed credentials or signatures")
    return value


def _layer(entry: dict, where: str) -> LayerSpec:
    geometry = _text(entry, "geometry", where)
    if geometry not in GEOMETRY_KINDS:
        raise CatalogError(f"{where}: geometry must be one of {sorted(GEOMETRY_KINDS)}")
    target = entry.get("target_table")
    if target is not None and target not in TARGET_TABLES:
        raise CatalogError(f"{where}: unsupported target_table {target!r}")
    if target and geometry != "polygon":
        raise CatalogError(f"{where}: {target} requires polygon geometry")
    admin_level = entry.get("admin_level")
    if target == "administrative_boundaries" and not isinstance(admin_level, int):
        raise CatalogError(f"{where}: administrative_boundaries requires admin_level")
    output = _text(entry, "output", where)
    if not KEY_PATTERN.match(output.replace("_", "-")):
        raise CatalogError(f"{where}: invalid output name {output!r}")
    return LayerSpec(
        output=output,
        geometry=geometry,  # type: ignore[arg-type]
        layer=entry.get("layer"),
        where=entry.get("where"),
        field_map=dict(entry.get("field_map", {})),
        keep_fields=tuple(entry.get("keep_fields", ())),
        numeric_fields=tuple(entry.get("numeric_fields", ())),
        id_field=entry.get("id_field"),
        admin_level=admin_level,
        target_table=target,
        longitude_field=entry.get("longitude_field"),
        latitude_field=entry.get("latitude_field"),
        filter_field=entry.get("filter_field"),
        filter_value=entry.get("filter_value"),
    )


def _source(entry: dict) -> Source:
    key = _text(entry, "key", "source")
    where = f"source {key!r}"
    if not KEY_PATTERN.match(key):
        raise CatalogError(f"{where}: key must be lowercase kebab-case")
    data_kind = _text(entry, "data_kind", where)
    if data_kind not in DATA_KINDS:
        raise CatalogError(f"{where}: data_kind must be exactly one of {sorted(DATA_KINDS)}")
    fmt = _text(entry, "format", where)
    if fmt not in FORMATS:
        raise CatalogError(f"{where}: unsupported format {fmt!r}")
    method = _text(entry, "method", where)
    observed_at = entry.get("observed_at")
    if observed_at is not None and not isinstance(observed_at, datetime):
        raise CatalogError(f"{where}: observed_at must be a TOML datetime with offset")
    if observed_at is not None and observed_at.tzinfo is None:
        raise CatalogError(f"{where}: observed_at must include a UTC offset")
    limitations = tuple(entry.get("limitations", ()))
    if not limitations:
        raise CatalogError(f"{where}: document at least one limitation")
    max_bytes = entry.get("max_bytes")
    if not isinstance(max_bytes, int) or not 0 < max_bytes <= 2_000_000_000:
        raise CatalogError(f"{where}: max_bytes must be a positive bound up to 2 GB")
    layers = tuple(
        _layer(layer, f"{where} layer {i}") for i, layer in enumerate(entry.get("layers", []))
    )
    if fmt != "geotiff" and not layers:
        raise CatalogError(f"{where}: vector and tabular sources need at least one layer")
    if fmt == "csv" and not all(layer.longitude_field and layer.latitude_field for layer in layers):
        raise CatalogError(f"{where}: CSV layers need longitude_field and latitude_field")
    for name, length in (("expected_md5", 32), ("expected_sha256", 64)):
        value = entry.get(name)
        if value is not None and (len(value) != length or not HEX.match(value)):
            raise CatalogError(f"{where}: {name} must be lowercase hex")
    return Source(
        key=key,
        title=_text(entry, "title", where),
        format=fmt,  # type: ignore[arg-type]
        data_kind=data_kind,  # type: ignore[arg-type]
        url=_https(_text(entry, "url", where), where),
        landing_page=_https(_text(entry, "landing_page", where), where),
        license=_text(entry, "license", where),
        license_url=_https(_text(entry, "license_url", where), where),
        attribution=_text(entry, "attribution", where),
        coverage=_text(entry, "coverage", where),
        reference_period=_text(entry, "reference_period", where),
        observed_at=observed_at,
        limitations=limitations,
        method=method,
        max_bytes=max_bytes,
        layers=layers,
        enabled=bool(entry.get("enabled", True)),
        expected_md5=entry.get("expected_md5"),
        expected_sha256=entry.get("expected_sha256"),
        archive_member=entry.get("archive_member"),
        raster_band=int(entry.get("raster_band", 1)),
        raster_units=entry.get("raster_units"),
        raster_valid_min=entry.get("raster_valid_min"),
        raster_resampling=entry.get("raster_resampling"),
    )


def _approval(entry: dict, where: str) -> Approval:
    status = entry.get("status", "pending")
    if status == "pending":
        return Approval(status="pending")
    if status != "approved":
        raise CatalogError(f"{where}: approval status must be pending or approved")
    confidence = entry.get("confidence")
    if not isinstance(confidence, int | float) or not 0 <= confidence <= 1:
        raise CatalogError(f"{where}: approved loads need a reviewed confidence in [0, 1]")
    reviewed_on = entry.get("reviewed_on")
    if not isinstance(reviewed_on, date):
        raise CatalogError(f"{where}: approved loads need reviewed_on")
    return Approval(
        status="approved",
        reviewer=_text(entry, "reviewer", where),
        reviewed_on=reviewed_on,
        confidence=float(confidence),
        rationale=_text(entry, "rationale", where),
    )


def parse_catalog(data: dict, path: Path) -> Catalog:
    region = data.get("country", {})
    country = normalize_country(_text(region, "iso3", "country"))
    projected_crs = _text(region, "projected_crs", "country")
    bbox = tuple(region.get("bbox", ()))
    if len(bbox) != 4 or not (-180 <= bbox[0] < bbox[2] <= 180 and -90 <= bbox[1] < bbox[3] <= 90):
        raise CatalogError("country: bbox must be [min_lon, min_lat, max_lon, max_lat]")
    admin_codes = {str(k): str(v) for k, v in region.get("admin_codes", {}).items()}
    for code in admin_codes:
        if not code.startswith(f"{country.iso2}-"):
            raise CatalogError(f"country: admin code {code!r} is not within {country.iso2}")
    sources = tuple(_source(entry) for entry in data.get("sources", []))
    keys = [source.key for source in sources]
    if len(set(keys)) != len(keys):
        raise CatalogError("source keys must be unique")
    loads = []
    for entry in data.get("loads", []):
        key = _text(entry, "key", "load")
        where = f"load {key!r}"
        members = tuple(entry.get("sources", ()))
        unknown = set(members) - set(keys)
        if not members or unknown:
            raise CatalogError(f"{where}: unknown or empty sources {sorted(unknown)}")
        kinds = {next(s for s in sources if s.key == m).data_kind for m in members}
        if len(kinds) != 1:
            raise CatalogError(f"{where}: a dataset has exactly one provenance class")
        sensitivity = entry.get("sensitivity", "partner_confidential")
        if sensitivity not in SENSITIVITIES:
            raise CatalogError(f"{where}: unsupported sensitivity {sensitivity!r}")
        loads.append(
            LoadBundle(
                key=key,
                name=_text(entry, "name", where),
                sources=members,
                sensitivity=sensitivity,
                approval=_approval(entry.get("approval", {}), where),
            )
        )
    return Catalog(
        path=path,
        country=country,
        projected_crs=projected_crs,
        bbox=bbox,  # type: ignore[arg-type]
        admin_codes=admin_codes,
        sources=sources,
        loads=tuple(loads),
    )


def load_catalog(path: Path) -> Catalog:
    with path.open("rb") as handle:
        return parse_catalog(tomllib.load(handle), path)
