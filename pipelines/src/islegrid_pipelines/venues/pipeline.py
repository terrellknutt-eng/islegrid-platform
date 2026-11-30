"""End-to-end venue repository runs and versioned outputs."""

from __future__ import annotations

import hashlib
import json
import shutil
from collections import Counter
from dataclasses import asdict
from datetime import UTC, date, datetime
from pathlib import Path

import geopandas as gpd
import pandas as pd
import pyogrio
import requests

from . import VENUE_PIPELINE_VERSION
from .build import acquire_extract, build_country, extracted_features, geoboundaries_adm0
from .config import Classification, CountryEntry, Registry
from .manual import DECISION_COLUMNS, MANUAL_COLUMNS

WGS84 = "EPSG:4326"
CSV_DROP = ("relevance_rank",)
LIMITATIONS = [
    "OpenStreetMap is crowd-sourced: venues may be missing, closed, mislocated or mistagged.",
    "A tag match makes a feature a candidate only; it does not show that parties or events occur.",
    "'possible' categories (community centres, stadiums, cinemas, ...) need confirmation of use.",
    "Names, coordinates, capacities and URLs are copied from sources; unknown values stay null.",
    "Attendance, prices and personal contact details are not collected.",
    "OSM-reported websites and capacities are unverified until a manual record confirms them.",
]


def manual_paths(data_dir: Path, entry: CountryEntry) -> tuple[Path, Path]:
    base = data_dir / "raw" / "observed" / entry.country.iso2.lower() / "venues-manual"
    return base / "manual_venue_records.csv", base / "merge_decisions.csv"


def _digest(*parts: bytes) -> str:
    hasher = hashlib.sha256()
    for part in parts:
        hasher.update(hashlib.sha256(part).digest())
    return hasher.hexdigest()[:8]


def _bytes(path: Path | None) -> bytes:
    return path.read_bytes() if path and path.exists() else b""


def run_country(
    entry: CountryEntry,
    registry: Registry,
    classification: Classification,
    classification_path: Path,
    data_dir: Path,
    refresh: bool = False,
    manual_path: Path | None = None,
    decisions_path: Path | None = None,
    session: requests.Session | None = None,
    today: date | None = None,
    extract_cache: dict | None = None,
) -> tuple[Path, dict, bool]:
    """Returns (output directory, report, newly built)."""
    if entry.extract is None:
        raise ValueError(f"{entry.country.iso3}: {entry.note or 'no extract configured'}")
    today = today or datetime.now(UTC).date()
    default_manual, default_decisions = manual_paths(data_dir, entry)
    manual_path = manual_path or default_manual
    decisions_path = decisions_path or default_decisions
    extract = registry.extracts[entry.extract]
    cache = extract_cache if extract_cache is not None else {}
    if entry.extract not in cache:
        manifest, raw_path = acquire_extract(extract, data_dir, refresh, session)
        features, boundaries = extracted_features(
            extract, manifest, raw_path, classification, data_dir
        )
        cache[entry.extract] = (manifest, features, boundaries)
    manifest, features, boundaries = cache[entry.extract]
    fallback = None
    if entry.boundary == "geoboundaries":
        fallback = geoboundaries_adm0(entry, data_dir, refresh, session)

    inputs = _digest(
        classification_path.read_bytes(),
        repr(entry).encode(),
        str(registry.max_verification_age_days).encode(),
        _bytes(manual_path),
        _bytes(decisions_path),
        today.isoformat().encode(),
        (fallback[1]["boundary_sha256"] if fallback else "osm").encode(),
    )
    root = data_dir / "processed" / "observed" / entry.country.iso2.lower() / "venues"
    final = root / f"{manifest.sha256[:16]}-i{inputs}-p{VENUE_PIPELINE_VERSION}"
    if (final / "lineage.json").exists():
        report = json.loads(next(final.glob("*_venue_quality_report.json")).read_text())
        (root / "LATEST").write_text(final.name + "\n", encoding="utf-8")
        return final, report, False

    candidates, queue, review, context, rejections, boundary = build_country(
        entry,
        registry,
        classification,
        features,
        boundaries,
        manifest,
        manual_path,
        decisions_path,
        today,
        fallback,
    )
    staging = final.with_name(f".{final.name}.partial")
    shutil.rmtree(staging, ignore_errors=True)
    staging.mkdir(parents=True)
    try:
        slug = entry.slug
        attribution = {
            "source_license": manifest.license,
            "source_attribution": manifest.attribution,
            "source_snapshot_url": manifest.download_url,
            "source_sha256": manifest.sha256,
            "classification_version": classification.version,
        }
        candidates = candidates.assign(**attribution)
        queue = queue.assign(**attribution)
        _write_tables(
            staging,
            slug,
            entry.country.iso2,
            candidates,
            queue,
            review,
            rejections,
            context,
            boundary,
        )
        report = _report(
            entry, manifest, classification, candidates, queue, review, rejections, context, today
        )
        (staging / f"{slug}_venue_quality_report.json").write_text(
            json.dumps(report, indent=2, sort_keys=True, default=str) + "\n", encoding="utf-8"
        )
        (staging / f"{slug}_venue_quality_report.md").write_text(_markdown(report), "utf-8")
        lineage = {
            "built_at": datetime.now(UTC).isoformat(),
            "as_of": today.isoformat(),
            "pipeline_version": VENUE_PIPELINE_VERSION,
            "classification": str(classification_path),
            "classification_version": classification.version,
            "registry": str(registry.path),
            "manual_records": str(manual_path) if manual_path.exists() else None,
            "merge_decisions": str(decisions_path) if decisions_path.exists() else None,
            "projected_crs": context["projected_crs"],
            "raw_manifest": asdict(manifest),
        }
        (staging / "lineage.json").write_text(json.dumps(lineage, indent=2) + "\n", "utf-8")
        staging.rename(final)
    except BaseException:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    (root / "LATEST").write_text(final.name + "\n", encoding="utf-8")
    return final, report, True


def latest_build(data_dir: Path, entry: CountryEntry) -> Path | None:
    root = data_dir / "processed" / "observed" / entry.country.iso2.lower() / "venues"
    pointer = root / "LATEST"
    if not pointer.exists():
        return None
    directory = root / pointer.read_text(encoding="utf-8").strip()
    return directory if (directory / "lineage.json").exists() else None


def _write_tables(directory, slug, iso2, candidates, queue, review, rejections, context, boundary):
    gpkg = directory / f"{slug}_venues.gpkg"
    columns = [c for c in candidates.columns if c not in CSV_DROP and c != "geometry"]
    pd.DataFrame(candidates[columns]).to_csv(
        directory / f"{slug}_venue_candidates.csv", index=False
    )
    geo = candidates[columns + ["geometry"]]
    pyogrio.write_dataframe(
        geo,
        directory / f"{slug}_venue_candidates.geojson",
        driver="GeoJSON",
        layer_options={"RFC7946": "YES", "COORDINATE_PRECISION": "7", "WRITE_NAME": "NO"},
    )
    pyogrio.write_dataframe(geo, gpkg, layer="venue_candidates")

    queue_columns = [
        "priority",
        "candidate_id",
        "review_flags",
        "name",
        "category",
        "relevance",
        "longitude",
        "latitude",
        "osm_urls",
        "osm_website",
        "verification_status",
        "last_verified_on",
        "suggested_record_id",
        "osm_ref",
    ]
    queue_frame = queue[[c for c in queue_columns if c in queue.columns] + ["geometry"]].rename(
        columns={
            "name": "candidate_name",
            "category": "candidate_category",
            "longitude": "candidate_longitude",
            "latitude": "candidate_latitude",
            "verification_status": "current_status",
            "last_verified_on": "current_last_verified_on",
        }
    )
    # Blank manual-record columns for reviewers; copy completed rows into the manual file.
    for column in MANUAL_COLUMNS:
        if column not in queue_frame.columns:
            queue_frame[column] = None
    queue_frame["record_id"] = queue_frame.get("suggested_record_id")
    pd.DataFrame(queue_frame.drop(columns="geometry")).to_csv(
        directory / f"{slug}_verification_queue.csv", index=False
    )
    pyogrio.write_dataframe(
        gpd.GeoDataFrame(queue_frame, geometry="geometry", crs=WGS84),
        gpkg,
        layer="verification_queue",
    )

    review_columns = [c for c in review.columns if not c.startswith("_")]
    review[review_columns].to_csv(directory / f"{slug}_merge_review.csv", index=False)
    if not review.empty:
        lines = gpd.GeoDataFrame(review[review_columns], geometry=list(review["_line"]), crs=WGS84)
        pyogrio.write_dataframe(lines, gpkg, layer="merge_review")

    frame = context["frame"]
    osm = frame[frame["origin"] == "osm"]
    if not osm.empty:
        ids = dict(
            zip(
                [r for refs in candidates["source_refs"] for r in refs.split(";")],
                [
                    cid
                    for cid, refs in zip(
                        candidates["candidate_id"], candidates["source_refs"], strict=True
                    )
                    for _ in refs.split(";")
                ],
                strict=True,
            )
        )
        source = gpd.GeoDataFrame(
            {
                "source_ref": osm["ref"],
                "candidate_id": osm["ref"].map(ids),
                "name": osm["name"],
                "category": osm["category"],
                "relevance": osm["relevance"],
                "osm_url": osm["ref"].map(lambda r: f"https://www.openstreetmap.org/{r}"),
            },
            geometry=list(osm["point"]),
            crs=WGS84,
        )
        pyogrio.write_dataframe(source, gpkg, layer="osm_source_points")
        areas = osm[osm["geometry"].map(lambda g: g.geom_type != "Point")]
        if not areas.empty:
            footprints = gpd.GeoDataFrame(
                source.drop(columns="geometry").loc[areas.index],
                geometry=list(areas["geometry"]),
                crs=WGS84,
            )
            pyogrio.write_dataframe(footprints, gpkg, layer="osm_footprints", promote_to_multi=True)
    if context["country_geometry"] is not None:
        attributes = {"country_iso2": [iso2], "assignment": [context["assignment"]]}
        attributes |= {k: [v] for k, v in context["boundary_info"].items()}
        pyogrio.write_dataframe(
            gpd.GeoDataFrame(attributes, geometry=[context["country_geometry"]], crs=WGS84),
            gpkg,
            layer="country_boundary",
            promote_to_multi=True,
        )
    if rejections:
        pd.DataFrame(
            [{"row": r.row, "id": r.record_id, "reasons": "; ".join(r.reasons)} for r in rejections]
        ).to_csv(directory / f"{slug}_rejected_manual_rows.csv", index=False)


def _report(
    entry, manifest, classification, candidates, queue, review, rejections, context, today
) -> dict:
    def counts(column):
        if candidates.empty or column not in candidates:
            return {}
        return dict(Counter(candidates[column].fillna("null")).most_common())

    flags = Counter(
        flag
        for value in candidates.get("review_flags", pd.Series(dtype=str)).dropna()
        for flag in value.split(";")
    )
    nulls = {c: int(candidates[c].isna().sum()) for c in candidates.columns if c != "geometry"}
    checks = {
        "manual_rows_rejected": len(rejections),
        "merge_pairs_awaiting_review": len(review),
        "candidates_without_name": int(candidates["name"].isna().sum()) if len(candidates) else 0,
        "possible_closure_or_damage": flags.get("possible_closure_or_damage", 0),
        "manual_records_without_location_or_match": len(
            context["manual_unlinked_without_location"]
        ),
    }
    return {
        "country_iso2": entry.country.iso2,
        "country": entry.country.name,
        "as_of": today.isoformat(),
        "pipeline_version": VENUE_PIPELINE_VERSION,
        "classification_version": classification.version,
        "source": {
            "download_url": manifest.download_url,
            "license": manifest.license,
            "attribution": manifest.attribution,
            "sha256": manifest.sha256,
            "acquired_at": manifest.acquired_at,
        },
        "country_assignment": context["assignment"],
        "projected_crs": context["projected_crs"],
        "osm_features_in_country": context["features_in_country"],
        "candidates": len(candidates),
        "auto_merged_pairs": context["auto_pairs"],
        "verification_queue": len(queue),
        "by_category": counts("category"),
        "by_relevance": counts("relevance"),
        "by_origin": counts("record_origin"),
        "by_verification_status": counts("verification_status"),
        "review_flags": dict(flags.most_common()),
        "checks": checks,
        "manual_records_valid": context["manual_valid"],
        "manual_unlinked_without_location": context["manual_unlinked_without_location"],
        "merge_decisions_applied": context["decisions"],
        "rejected_manual_rows": [
            {"row": r.row, "id": r.record_id, "reasons": r.reasons} for r in rejections
        ],
        "null_counts": nulls,
        "limitations": LIMITATIONS,
    }


def _markdown(report: dict) -> str:
    def table(title, data):
        lines = [f"### {title}", "", "| Value | Count |", "| --- | ---: |"]
        lines += [f"| {k} | {v} |" for k, v in data.items()] or ["| (none) | 0 |"]
        return lines + [""]

    lines = [
        f"# Venue candidate quality report: {report['country']} ({report['country_iso2']})",
        "",
        f"- As of {report['as_of']}; pipeline {report['pipeline_version']}, "
        f"classification {report['classification_version']}",
        f"- Source: {report['source']['download_url']} ({report['source']['license']}; "
        f"{report['source']['attribution']})",
        f"- SHA-256: `{report['source']['sha256']}`",
        f"- Country assignment: {report['country_assignment']}; "
        f"distances in {report['projected_crs']}",
        f"- OSM features in country: {report['osm_features_in_country']}; candidates after "
        f"deduplication: {report['candidates']} ({report['auto_merged_pairs']} automatic merges)",
        f"- Verification queue: {report['verification_queue']}; merge pairs awaiting review: "
        f"{report['checks']['merge_pairs_awaiting_review']}",
        "",
        "## Checks",
        "",
        *[f"- {k}: {v}" for k, v in report["checks"].items()],
        "",
        "## Breakdown",
        "",
        *table("Category", report["by_category"]),
        *table("Relevance", report["by_relevance"]),
        *table("Verification status", report["by_verification_status"]),
        *table("Review flags", report["review_flags"]),
    ]
    if report["rejected_manual_rows"]:
        lines += ["## Rejected manual rows", ""]
        lines += [
            f"- row {r['row']} ({r['id']}): {'; '.join(r['reasons'])}"
            for r in report["rejected_manual_rows"]
        ]
        lines.append("")
    lines += ["## Limitations", "", *[f"- {item}" for item in report["limitations"]], ""]
    return "\n".join(lines)


__all__ = ["DECISION_COLUMNS", "latest_build", "manual_paths", "run_country"]
