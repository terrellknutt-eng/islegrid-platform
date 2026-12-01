"""`islegrid-release`: assemble an approved, real-data-only release with manifest and QA.

Policy (docs/DATA_POLICY.md, docs/data-governance.md):
- only approved, source-backed inputs; estimates only from approved real inputs and labelled;
- missing metrics are `unavailable`, never 0; no synthetic/demo data;
- raw evidence is never modified; superseded or unsupported outputs are moved to
  data/quarantine/ (not deleted) with a reason file.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
from dataclasses import dataclass
from datetime import UTC, datetime
from pathlib import Path

import pyogrio
import shapely

from .ingest import PIPELINE_VERSION
from .ingest.acquire import latest_manifest
from .ingest.catalog import load_catalog
from .ingest.process import processed_dir


@dataclass(frozen=True)
class ReleaseLayer:
    name: str
    source_key: str
    layer: str
    data_kind: str
    note: str


LAYERS = (
    ReleaseLayer(
        "country",
        "jm-adm0-geoboundaries",
        "country",
        "observed",
        "National outline (2014); excludes offshore cays",
    ),
    ReleaseLayer(
        "parishes",
        "jm-adm1-geoboundaries",
        "parishes",
        "observed",
        "14 parishes (2011); licence CC BY-SA 2.0 as published, upstream OSM ODbL",
    ),
    ReleaseLayer("roads", "jm-osm-geofabrik-pbf", "roads", "observed", "OSM highways"),
    ReleaseLayer("places", "jm-osm-geofabrik-pbf", "places", "observed", "OSM place nodes"),
    ReleaseLayer(
        "buildings",
        "jm-osm-geofabrik-gpkg",
        "buildings",
        "observed",
        "OSM building footprints; heights/use not verified",
    ),
    ReleaseLayer(
        "parking_areas",
        "jm-osm-geofabrik-gpkg",
        "parking_areas",
        "observed",
        "Mapped parking lots; capacity/fees unknown",
    ),
    ReleaseLayer(
        "parking_points",
        "jm-osm-geofabrik-gpkg",
        "parking_points",
        "observed",
        "Mapped parking points; capacity/fees unknown",
    ),
)
JAMAICA_ENVELOPE = (-78.6, 16.7, -75.7, 18.7)
UNAVAILABLE = {
    "venue_density_kde_h3_accessibility": "0 human-approved venues (docs/venue-verification.md)",
    "event_frequency_seasonality_genre_competition_utilization": "0 approved event listings",
    "ticket_price_geography": "no sourced prices with currency for approved events",
    "attendance_crowds_foot_traffic": "requires lawful counts, authorized scans or licensed "
    "aggregated observations; never inferred from listings",
    "spending_economic_activity": "no sourced economic data; never inferred from prices",
    "carnival_road_march_route": "no published turn-by-turn route; official closures only",
    "venue_capacity_layouts_gates_exits": "no verified operator-approved plans",
}
CHUNK = 50_000


def sha256(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as handle:
        for block in iter(lambda: handle.read(1 << 20), b""):
            digest.update(block)
    return digest.hexdigest()


def quarantine_candidates(data_dir: Path) -> list[tuple[Path, str]]:
    """Superseded versions, stale pipeline versions and unsupported (0-input) analyses."""
    found: list[tuple[Path, str]] = []
    processed = data_dir / "processed"
    for latest in processed.rglob("LATEST"):
        keep = latest.read_text().strip()
        for sibling in latest.parent.iterdir():
            if sibling.is_dir() and sibling.name != keep and not sibling.name.startswith("."):
                found.append((sibling, f"superseded by {keep}"))
        keep_dir = latest.parent / keep
        analysis = keep_dir / "analysis.json"
        if analysis.exists() and "intelligence" in keep_dir.parts:
            summary = json.loads(analysis.read_text()).get("summary", {})
            if not summary.get("venues"):
                found.append((keep_dir, "unsupported: 0 approved venues (metrics unavailable)"))
                found.append((latest, "points at an unsupported run"))
    for source in processed.glob("*/*/jm-*"):
        if source.is_dir():
            versions = sorted(source.iterdir())
            current = [v for v in versions if v.name.endswith(f"-p{PIPELINE_VERSION}")]
            if current:
                found += [
                    (v, f"older pipeline version than {PIPELINE_VERSION}")
                    for v in versions
                    if v not in current and v.is_dir()
                ]
    for duplicate in processed.glob("observed/jm/jm-osm-geofabrik-shp/*"):
        found.append((duplicate, "duplicate of the OSM PBF content (format test)"))
    return sorted(set(found), key=lambda x: str(x[0]))


def quarantine(data_dir: Path, items: list[tuple[Path, str]], stamp: str) -> list[dict]:
    moved = []
    for path, reason in items:
        if not path.exists():
            continue
        target = data_dir / "quarantine" / stamp / path.relative_to(data_dir)
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(str(path), str(target))
        if target.is_dir():
            (target / "QUARANTINE.json").write_text(
                json.dumps({"original": str(path), "reason": reason, "moved_at": stamp}, indent=2)
            )
        moved.append({"from": str(path.relative_to(data_dir)), "reason": reason})
    return moved


def qa_layer(path: Path, layer: str) -> dict:
    info = pyogrio.read_info(path, layer=layer)
    invalid = empty = outside = dup = 0
    ids: set[str] = set()
    w, s, e, n = JAMAICA_ENVELOPE
    offset = 0
    while True:
        frame = pyogrio.read_dataframe(
            path, layer=layer, skip_features=offset, max_features=CHUNK, columns=["feature_id"]
        )
        if frame.empty:
            break
        geoms = frame.geometry.values
        empty += int(shapely.is_empty(geoms).sum() + shapely.is_missing(geoms).sum())
        invalid += int((~shapely.is_valid(geoms)).sum())
        b = shapely.bounds(geoms)
        outside += int(((b[:, 0] < w) | (b[:, 2] > e) | (b[:, 1] < s) | (b[:, 3] > n)).sum())
        for fid in frame["feature_id"]:
            dup += fid in ids
            ids.add(fid)
        offset += len(frame)
        if len(frame) < CHUNK:
            break
    return {
        "features": info["features"],
        "crs": info["crs"],
        "geometry_type": info["geometry_type"],
        "invalid": invalid,
        "empty": empty,
        "outside_jamaica_envelope": outside,
        "duplicate_feature_ids": dup,
        "passed": invalid == 0 and empty == 0 and dup == 0,
    }


def copy_layer(src: Path, layer: str, dst: Path, name: str) -> None:
    offset = 0
    while True:
        frame = pyogrio.read_dataframe(src, layer=layer, skip_features=offset, max_features=CHUNK)
        if frame.empty:
            break
        pyogrio.write_dataframe(
            frame,
            dst,
            layer=name,
            append=offset > 0,
            promote_to_multi=frame.geom_type.iloc[0] != "Point",
        )
        offset += len(frame)
        if len(frame) < CHUNK:
            break


def build_release(catalog_path: Path, data_dir: Path, quarantine_outputs: bool) -> Path:
    catalog = load_catalog(catalog_path)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    moved = (
        quarantine(data_dir, quarantine_candidates(data_dir), stamp) if quarantine_outputs else []
    )
    out = data_dir / "release" / "jm" / stamp
    out.mkdir(parents=True)
    gpkg = out / "islegrid_jamaica_release.gpkg"
    layers, qa = [], {}
    for spec in LAYERS:
        source = catalog.source(spec.source_key)
        manifest = latest_manifest(data_dir, source, catalog)
        directory = processed_dir(data_dir, source, catalog, manifest) if manifest else None
        src = directory / f"{source.key}.gpkg" if directory else None
        if (
            not src
            or not src.exists()
            or spec.layer not in {n for n, _ in pyogrio.list_layers(src)}
        ):
            qa[spec.name] = {"passed": False, "status": "unavailable: processed layer missing"}
            continue
        copy_layer(src, spec.layer, gpkg, spec.name)
        qa[spec.name] = qa_layer(gpkg, spec.name)
        layers.append(
            {
                "layer": spec.name,
                "data_kind": spec.data_kind,
                "source": source.title,
                "source_url": manifest.download_url,
                "source_sha256": manifest.sha256,
                "acquired_at": manifest.acquired_at,
                "reference_period": source.reference_period,
                "licence": source.license,
                "licence_url": source.license_url,
                "attribution": source.attribution,
                "limitations": list(source.limitations),
                "note": spec.note,
                "features": qa[spec.name]["features"],
                "crs": "EPSG:4326",
            }
        )
    pop = catalog.source("jm-population-worldpop-2020")
    pm = latest_manifest(data_dir, pop, catalog)
    pdir = processed_dir(data_dir, pop, catalog, pm) if pm else None
    if pdir and (pdir / f"{pop.key}.tif").exists():
        shutil.copy(pdir / f"{pop.key}.tif", out / "worldpop_2020_jamaica_estimated.tif")
        layers.append(
            {
                "layer": "worldpop_2020_jamaica_estimated.tif",
                "data_kind": "estimated",
                "source": pop.title,
                "source_url": pm.download_url,
                "source_sha256": pm.sha256,
                "licence": pop.license,
                "attribution": pop.attribution,
                "limitations": list(pop.limitations),
                "method": pop.method,
                "units": pop.raster_units,
                "crs": "EPSG:4326",
            }
        )
    festival_root = data_dir / "processed/estimated/jm/festivals/jamaica-carnival-2026"
    if (festival_root / "LATEST").exists():
        run = festival_root / (festival_root / "LATEST").read_text().strip()
        for name in ("closure_corridors", "corridor_buffers", "events"):
            if (run / f"{name}.geojson").exists():
                frame = pyogrio.read_dataframe(run / f"{name}.geojson")
                if len(frame):
                    pyogrio.write_dataframe(
                        frame.assign(data_kind="estimated"),
                        gpkg,
                        layer=f"carnival_2026_{name}",
                        promote_to_multi=name != "events",
                    )
        for name in ("corridor_buffer_summary.csv", "venue_accessibility.csv", "analysis.json"):
            if (run / name).exists():
                shutil.copy(run / name, out / f"carnival_2026_{name}")
        layers.append(
            {
                "layer": "carnival_2026_*",
                "data_kind": "estimated",
                "source": "JCF advisory and cited press (closures, dates); OSM; WorldPop",
                "run": run.name,
                "method": "docs/festival-intelligence.md",
                "limitations": [
                    "Closure corridors are not the parade route",
                    "Infrastructure counts are OSM-mapped features",
                ],
            }
        )
    files = {p.name: sha256(p) for p in sorted(out.iterdir()) if p.is_file()}
    manifest = {
        "release": stamp,
        "country": "JM",
        "policy": "docs/DATA_POLICY.md",
        "interchange_crs": "EPSG:4326",
        "measurement_crs": "EPSG:3448",
        "timezone": "America/Jamaica",
        "layers": layers,
        "files_sha256": files,
        "unavailable": UNAVAILABLE,
        "quarantined": moved,
        "no_synthetic_data": True,
    }
    (out / "release_manifest.json").write_text(json.dumps(manifest, indent=2, default=str))
    (out / "qa_report.json").write_text(json.dumps(qa, indent=2, default=str))
    lines = [
        f"# Jamaica real-data release {stamp}",
        "",
        "| Layer | Features | Invalid | Empty | Outside envelope | Duplicate IDs | Passed |",
        "| --- | ---: | ---: | ---: | ---: | ---: | :---: |",
    ]
    for name, r in qa.items():
        lines.append(
            f"| {name} | {r.get('features', '—')} | {r.get('invalid', '—')} | "
            f"{r.get('empty', '—')} | {r.get('outside_jamaica_envelope', '—')} | "
            f"{r.get('duplicate_feature_ids', '—')} | {'yes' if r.get('passed') else 'no'} |"
        )
    lines += ["", "## Unavailable (never shown as 0)", ""]
    lines += [f"- **{k}**: {v}" for k, v in UNAVAILABLE.items()]
    lines += ["", f"Quarantined outputs: {len(moved)} (moved to data/quarantine/{stamp})."]
    (out / "qa_report.md").write_text("\n".join(lines) + "\n")
    (out.parent / "LATEST").write_text(stamp + "\n")
    return out


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="islegrid-release", description=__doc__)
    parser.add_argument("--catalog", type=Path, default=Path("pipelines/catalog/jamaica.toml"))
    parser.add_argument("--data-dir", type=Path, default=Path("data"))
    parser.add_argument(
        "--quarantine",
        action="store_true",
        help="Move superseded/unsupported outputs to data/quarantine/",
    )
    args = parser.parse_args(argv)
    out = build_release(args.catalog, args.data_dir, args.quarantine)
    print(json.dumps(json.loads((out / "qa_report.json").read_text()), indent=1)[:2000])
    print(f"release -> {out}")
    sys.exit(0)
