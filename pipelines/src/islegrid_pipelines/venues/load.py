"""Load approved (manually verified, current) venue records into local PostGIS.

A record is approved only if: its governing manual record is `verified` with an official URL,
it was verified within `max_verification_age_days` of the build date, it has a name and
coordinates, and it is not awaiting a merge decision. The country's load approval must also be
`approved` in the registry. Nothing else is ever written to the database.
"""

from __future__ import annotations

import hashlib
import json
import uuid
from dataclasses import dataclass
from pathlib import Path

import psycopg
import pyogrio
import shapely

from ..ingest.postgis import LoadError
from . import VENUE_PIPELINE_VERSION
from .config import CountryEntry, Registry

LOAD_NAMESPACE = uuid.UUID("3a4e8c1d-6b2f-5e9a-8c7d-1f0e2d3c4b5a")
BLOCKING_FLAGS = (
    "merge_review_pending",
    "verification_stale",
    "multiple_manual_records",
    "automated_verification_only",
)


@dataclass(frozen=True)
class VenueLoadResult:
    dataset_id: str
    venues: int
    already_loaded: bool


def approved_records(candidates):
    """Filter a candidates frame to records eligible for loading."""
    flags = candidates["review_flags"].fillna("")
    eligible = (
        (candidates["verification_status"] == "verified")
        & candidates["official_url"].notna()
        & candidates["last_verified_on"].notna()
        & candidates["name"].notna()
        & candidates.geometry.notna()
    )
    # Records from builds before the human-review policy have no column: treat as not approved.
    if "human_verified" in candidates:
        eligible &= candidates["human_verified"].fillna(False).astype(bool)
    else:
        eligible &= False
    for flag in BLOCKING_FLAGS:
        eligible &= ~flags.str.contains(flag, regex=False)
    return candidates[eligible]


def _id(*parts: str) -> str:
    return str(uuid.uuid5(LOAD_NAMESPACE, ":".join(parts)))


def load_country(
    entry: CountryEntry, registry: Registry, build_dir: Path, connection: psycopg.Connection
) -> VenueLoadResult:
    approval = entry.approval
    if approval.status != "approved" or approval.confidence is None:
        raise LoadError(f"{entry.country.iso2}: venue load not approved in {registry.path}")
    slug = entry.slug
    gpkg = build_dir / f"{slug}_venues.gpkg"
    candidates = pyogrio.read_dataframe(gpkg, layer="venue_candidates")
    records = approved_records(candidates)
    if records.empty:
        raise LoadError(f"{entry.country.iso2}: no verified, current records to load")
    if "country_boundary" not in {name for name, _ in pyogrio.list_layers(gpkg)}:
        raise LoadError(f"{entry.country.iso2}: no OSM country boundary to anchor the dataset")
    boundary_row = pyogrio.read_dataframe(gpkg, layer="country_boundary").iloc[0]
    boundary = boundary_row.geometry
    boundary_from_osm = str(boundary_row.get("boundary_source") or "").startswith("OpenStreetMap")
    lineage = json.loads((build_dir / "lineage.json").read_text(encoding="utf-8"))
    manifest = lineage["raw_manifest"]
    digest = hashlib.sha256(
        "\n".join(sorted(records["candidate_id"] + records["last_verified_on"])).encode()
    ).hexdigest()
    dataset_id = _id("venue-dataset", entry.country.iso2, manifest["sha256"], digest)
    observed_at = max(records["last_verified_on"])
    with connection.transaction():
        connection.execute("SET LOCAL statement_timeout = '120s'")
        if connection.execute(
            "select 1 from public.datasets where id = %s", (dataset_id,)
        ).fetchone():
            return VenueLoadResult(dataset_id, 0, already_loaded=True)
        method = (
            f"islegrid venue pipeline {VENUE_PIPELINE_VERSION}: OSM tag candidates manually "
            f"verified against official URLs; load approved on {approval.reviewed_on}: "
            f"{approval.rationale}"
        )
        connection.execute(
            """insert into public.datasets
               (id, name, data_kind, source, license, method, observed_at, crs, sensitivity)
               values (%s, %s, 'observed', %s, %s, %s, %s, 'EPSG:4326', 'public')""",
            (
                dataset_id,
                f"{entry.country.name} verified entertainment venues",
                f"{manifest['attribution']}; manual verification",
                manifest["license"],
                method,
                observed_at,
            ),
        )
        osm_source = _id("source", dataset_id, "osm")
        manual_source = _id("source", dataset_id, "manual")
        sources = (
            (
                osm_source,
                f"OpenStreetMap snapshot {manifest['download_url']}",
                manifest["download_url"],
                manifest["license"],
                manifest["acquired_at"],
                f"Geofabrik extract, sha256 {manifest['sha256']}",
            ),
            (
                manual_source,
                "Manual verification against official venue URLs",
                None,
                "Internal verification records",
                observed_at,
                "Reviewer-recorded status, official URL and verification date",
            ),
        )
        boundary_source = osm_source
        if not boundary_from_osm:
            boundary_source = _id("source", dataset_id, "boundary")
            sources += (
                (
                    boundary_source,
                    "National outline used to anchor the country",
                    boundary_row.get("boundary_source"),
                    boundary_row.get("boundary_license"),
                    boundary_row.get("boundary_acquired_at"),
                    f"sha256 {boundary_row.get('boundary_sha256')}",
                ),
            )
        for row in sources:
            connection.execute(
                """insert into public.dataset_sources
                   (id, dataset_id, data_kind, name, source_uri, license, retrieved_at, method)
                   values (%s, %s, 'observed', %s, %s, %s, %s, %s)""",
                (row[0], dataset_id, *row[1:]),
            )
        country_id = _id("country", dataset_id, entry.country.iso2)
        connection.execute(
            """insert into public.countries
               (id, dataset_id, source_id, data_kind, observed_at, confidence, method, code,
                name, geom)
               values (%s, %s, %s, 'observed', %s, %s, %s, %s, %s,
                       extensions.st_multi(extensions.st_geomfromwkb(%s, 4326)))""",
            (
                country_id,
                dataset_id,
                boundary_source,
                manifest["acquired_at"],
                approval.confidence,
                f"National outline: {boundary_row.get('boundary_source')}",
                entry.country.iso2,
                entry.country.name,
                shapely.to_wkb(boundary),
            ),
        )
        rows = []
        for record in records.to_dict("records"):
            capacity = record.get("verified_capacity")
            rows.append(
                (
                    _id("venue", dataset_id, record["candidate_id"]),
                    dataset_id,
                    manual_source if record["location_method"] == "manual" else osm_source,
                    record["last_verified_on"],
                    approval.confidence,
                    f"{record['classification']}; sources {record['source_refs']}",
                    record["last_verified_on"],
                    f"Manual check against {record['official_url']}",
                    country_id,
                    record["name"],
                    record["category"],
                    None if capacity is None or capacity != capacity else int(capacity),
                    shapely.to_wkb(record["geometry"]),
                )
            )
        with connection.cursor() as cursor:
            cursor.executemany(
                """insert into public.venues
                   (id, dataset_id, source_id, data_kind, observed_at, confidence, method,
                    verification_status, verified_at, verification_method, country_id, name,
                    venue_type, capacity, geom)
                   values (%s, %s, %s, 'observed', %s, %s, %s, 'verified', %s, %s, %s, %s, %s,
                           %s, extensions.st_geomfromwkb(%s, 4326))
                   on conflict (id) do nothing""",
                rows,
            )
    return VenueLoadResult(dataset_id, len(rows), already_loaded=False)
