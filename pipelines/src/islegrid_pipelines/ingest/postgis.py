"""Load approved, processed bundles into the local Supabase PostGIS database.

Safety properties:
- only bundles whose catalog approval is ``approved`` (with reviewer and confidence) load;
- only loopback databases are accepted; there is no remote target;
- one transaction per bundle with deterministic UUIDv5 IDs and ``ON CONFLICT DO NOTHING``,
  so reruns are idempotent and never rewrite existing records;
- required provenance (observed_at, names) is never invented: missing values abort the load.
"""

from __future__ import annotations

import json
import os
import subprocess
import uuid
from dataclasses import dataclass
from pathlib import Path
from urllib.parse import urlparse

import psycopg
import pyogrio
import shapely

from . import PIPELINE_VERSION
from .acquire import latest_manifest
from .catalog import Catalog, LoadBundle
from .process import LINEAGE_NAME, processed_dir

LOAD_NAMESPACE = uuid.UUID("0b6f1f55-2a8e-5d64-a3c5-9e3d7d1f4a10")
LOOPBACK = {"127.0.0.1", "localhost", "::1"}
ROOT = Path(__file__).resolve().parents[4]


class LoadError(RuntimeError):
    pass


@dataclass(frozen=True)
class LoadResult:
    dataset_id: str
    inserted: dict[str, int]
    already_loaded: bool


def resolve_local_database_url(explicit: str | None = None) -> str:
    url = explicit
    if url is None:
        path = f"{ROOT / 'node_modules/.bin'}{os.pathsep}{os.environ['PATH']}"
        env = {**os.environ, "PATH": path}
        result = subprocess.run(
            ["node", "scripts/supabase.mjs", "status", "-o", "json"],
            cwd=ROOT,
            env=env,
            capture_output=True,
            text=True,
            check=True,
            timeout=60,
        )
        url = json.loads(result.stdout)["DB_URL"]
    if urlparse(url).hostname not in LOOPBACK:
        raise LoadError("Refusing a non-loopback database; remote loads need separate approval")
    return url


def _id(*parts: str) -> str:
    return str(uuid.uuid5(LOAD_NAMESPACE, ":".join(parts)))


def _read_layer(directory: Path, source_key: str, layer: str):
    return pyogrio.read_dataframe(directory / f"{source_key}.gpkg", layer=layer)


def load_bundle(
    catalog: Catalog, bundle: LoadBundle, data_dir: Path, connection: psycopg.Connection
) -> LoadResult:
    """Insert one approved bundle inside the caller's connection (one transaction)."""
    approval = bundle.approval
    if approval.status != "approved" or approval.confidence is None:
        raise LoadError(f"{bundle.key}: not approved for loading (status={approval.status})")
    members = []
    for key in bundle.sources:
        source = catalog.source(key)
        manifest = latest_manifest(data_dir, source, catalog)
        if manifest is None:
            raise LoadError(f"{key}: not acquired")
        directory = processed_dir(data_dir, source, catalog, manifest)
        if not (directory / LINEAGE_NAME).exists():
            raise LoadError(f"{key}: not processed for raw {manifest.sha256[:16]}")
        report = json.loads((directory / "quality_report.json").read_text(encoding="utf-8"))
        if not report["passed"]:
            raise LoadError(f"{key}: quality report needs review before loading")
        if source.observed_at is None:
            raise LoadError(f"{key}: observed_at is unknown; it will not be invented")
        members.append((source, manifest, directory, report))

    data_kind = members[0][0].data_kind
    dataset_id = _id("dataset", bundle.key, *(m.sha256 for _, m, _, _ in members))
    observed_at = max(source.observed_at for source, *_ in members)
    licenses = "; ".join(dict.fromkeys(source.license for source, *_ in members))
    method = (
        f"islegrid-pipelines {PIPELINE_VERSION}: validated, standardized and deduplicated; "
        f"approved by {approval.reviewer} on {approval.reviewed_on}: {approval.rationale}"
    )
    inserted = {"datasets": 0, "dataset_sources": 0, "countries": 0}
    inserted |= {"administrative_boundaries": 0, "data_quality_reports": 0}
    with connection.transaction():
        connection.execute("SET LOCAL statement_timeout = '120s'")
        exists = connection.execute(
            "select 1 from public.datasets where id = %s", (dataset_id,)
        ).fetchone()
        if exists:
            return LoadResult(dataset_id, inserted, already_loaded=True)
        connection.execute(
            """insert into public.datasets
               (id, name, data_kind, source, license, method, observed_at, crs, sensitivity)
               values (%s, %s, %s, %s, %s, %s, %s, 'EPSG:4326', %s)""",
            (
                dataset_id,
                bundle.name,
                data_kind,
                "; ".join(source.attribution for source, *_ in members),
                licenses,
                method,
                observed_at,
                bundle.sensitivity,
            ),
        )
        inserted["datasets"] = 1
        country_id = None
        source_ids = {}
        for source, manifest, _, _ in members:
            source_id = _id("source", dataset_id, source.key)
            source_ids[source.key] = source_id
            connection.execute(
                """insert into public.dataset_sources
                   (id, dataset_id, data_kind, name, source_uri, license, retrieved_at, method)
                   values (%s, %s, %s, %s, %s, %s, %s, %s)""",
                (
                    source_id,
                    dataset_id,
                    data_kind,
                    source.title,
                    manifest.download_url,
                    source.license,
                    manifest.acquired_at,
                    f"{source.method}; raw sha256 {manifest.sha256}",
                ),
            )
            inserted["dataset_sources"] += 1

        for table in ("countries", "administrative_boundaries"):
            for source, _, directory, _ in members:
                for spec in source.layers:
                    if spec.target_table != table:
                        continue
                    frame = _read_layer(directory, source.key, spec.output)
                    if frame["name"].isna().any():
                        raise LoadError(f"{source.key}/{spec.output}: features without names")
                    row_method = f"{source.method}; cleaned by islegrid-pipelines"
                    if table == "countries":
                        if len(frame) != 1:
                            raise LoadError(f"{source.key}: expected one country feature")
                        country_id = _id("country", dataset_id, catalog.country.iso2)
                        geom = shapely.to_wkb(frame.geometry.iloc[0])
                        connection.execute(
                            """insert into public.countries
                               (id, dataset_id, source_id, data_kind, observed_at, confidence,
                                method, code, name, geom)
                               values (%s, %s, %s, %s, %s, %s, %s, %s, %s,
                                       extensions.st_geomfromwkb(%s, 4326))
                               on conflict (id) do nothing""",
                            (
                                country_id,
                                dataset_id,
                                source_ids[source.key],
                                data_kind,
                                source.observed_at,
                                approval.confidence,
                                row_method,
                                catalog.country.iso2,
                                catalog.country.name,
                                geom,
                            ),
                        )
                        inserted["countries"] += 1
                        continue
                    if country_id is None:
                        raise LoadError(f"{bundle.key}: administrative boundaries need a country")
                    rows = []
                    for record, geom in zip(
                        frame.drop(columns="geometry").to_dict("records"),
                        shapely.to_wkb(frame.geometry.values),
                        strict=True,
                    ):
                        code = record.get("iso_3166_2") or f"{source.key}:{record['feature_id']}"
                        rows.append(
                            (
                                _id("admin", dataset_id, record["feature_id"]),
                                dataset_id,
                                source_ids[source.key],
                                data_kind,
                                source.observed_at,
                                approval.confidence,
                                row_method,
                                country_id,
                                record["name"],
                                spec.admin_level,
                                code,
                                geom,
                            )
                        )
                    with connection.cursor() as cursor:
                        cursor.executemany(
                            """insert into public.administrative_boundaries
                               (id, dataset_id, source_id, data_kind, observed_at, confidence,
                                method, country_id, name, admin_level, boundary_code, geom)
                               values (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                                       extensions.st_geomfromwkb(%s, 4326))
                               on conflict (id) do nothing""",
                            rows,
                        )
                    inserted["administrative_boundaries"] += len(rows)

        for source, _, _, report in members:
            for layer in report["layers"]:
                for check in layer["checks"]:
                    connection.execute(
                        """insert into public.data_quality_reports
                           (id, dataset_id, source_id, data_kind, observed_at, confidence,
                            method, checked_at, check_name, passed, issue_count, summary)
                           values (%s, %s, %s, %s, %s, 1, %s, %s, %s, %s, %s, %s)""",
                        (
                            _id("qa", dataset_id, source.key, layer["layer"], check["check_name"]),
                            dataset_id,
                            source_ids[source.key],
                            data_kind,
                            source.observed_at,
                            "deterministic automated check; confidence describes the check, "
                            "not the accuracy of the data",
                            report["processed_at"],
                            f"{layer['layer']}.{check['check_name']}",
                            check["passed"],
                            check["issue_count"],
                            check["summary"],
                        ),
                    )
                    inserted["data_quality_reports"] += 1
    return LoadResult(dataset_id, inserted, already_loaded=False)
