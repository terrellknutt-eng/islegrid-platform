"""Turn one verified raw acquisition into versioned cleaned outputs and quality reports."""

from __future__ import annotations

import json
import shutil
from dataclasses import asdict
from datetime import UTC, datetime
from pathlib import Path

import pyogrio

from . import PIPELINE_VERSION
from .acquire import AcquisitionError, Manifest, latest_manifest, raw_root, verify_raw
from .catalog import Catalog, Source
from .quality import QualityTracker, write_reports
from .raster import clean_raster
from .vector import DEFAULT_CHUNK, clean_chunk, dataset_path, iter_csv, iter_vector

LINEAGE_NAME = "lineage.json"


def processed_dir(data_dir: Path, source: Source, catalog: Catalog, manifest: Manifest) -> Path:
    return (
        data_dir
        / "processed"
        / source.data_kind
        / catalog.country.iso2.lower()
        / source.key
        / f"{manifest.sha256[:16]}-p{PIPELINE_VERSION}"
    )


def process_source(
    source: Source,
    catalog: Catalog,
    data_dir: Path,
    chunk_size: int = DEFAULT_CHUNK,
    now: datetime | None = None,
) -> tuple[Path, dict, bool]:
    """Returns (output directory, quality report, newly_processed)."""
    if not 1 <= chunk_size <= 1_000_000:
        raise ValueError("chunk_size must be between 1 and 1000000")
    manifest = latest_manifest(data_dir, source, catalog)
    if manifest is None:
        raise AcquisitionError(f"{source.key}: no raw acquisition; run acquire first")
    raw_dir = raw_root(data_dir, source, catalog) / manifest.sha256[:16]
    raw_path = verify_raw(manifest, raw_dir)
    final = processed_dir(data_dir, source, catalog, manifest)
    if (final / LINEAGE_NAME).exists():
        report = json.loads((final / "quality_report.json").read_text(encoding="utf-8"))
        return final, report, False
    staging = final.with_name(f".{final.name}.partial")
    shutil.rmtree(staging, ignore_errors=True)
    staging.mkdir(parents=True)
    processed_at = (now or datetime.now(UTC)).astimezone(UTC).isoformat()
    trackers: list[QualityTracker] = []
    outputs: list[str] = []
    try:
        if source.format == "geotiff":
            tracker = QualityTracker(layer=f"band{source.raster_band}")
            name = f"{source.key}.tif"
            clean_raster(raw_path, staging / name, source, catalog, tracker)
            trackers.append(tracker)
            outputs.append(name)
        else:
            gpkg = staging / f"{source.key}.gpkg"
            for spec in source.layers:
                tracker = QualityTracker(layer=spec.output)
                if source.format == "csv":
                    chunks = iter_csv(raw_path, spec, catalog, tracker, chunk_size)
                    counted = True
                else:
                    chunks = iter_vector(dataset_path(raw_path, source), spec, source, chunk_size)
                    counted = False
                written = 0
                for chunk in chunks:
                    cleaned = clean_chunk(
                        chunk, spec, source, catalog, manifest.sha256, tracker, counted
                    )
                    if cleaned.empty:
                        continue
                    for column in cleaned.columns:
                        if column != cleaned.geometry.name:
                            tracker.null_counts[column] += int(cleaned[column].isna().sum())
                    pyogrio.write_dataframe(
                        cleaned,
                        gpkg,
                        layer=spec.output,
                        driver="GPKG",
                        append=written > 0,
                        promote_to_multi=spec.geometry != "point",
                    )
                    written += len(cleaned)
                    tracker.columns = [c for c in cleaned.columns if c != cleaned.geometry.name]
                tracker.output_features = written
                trackers.append(tracker)
            outputs.append(gpkg.name)
        header = {
            "source_key": source.key,
            "title": source.title,
            "data_kind": source.data_kind,
            "license": source.license,
            "raw_sha256": manifest.sha256,
            "processed_at": processed_at,
            "pipeline_version": PIPELINE_VERSION,
            "limitations": list(source.limitations),
        }
        report = write_reports(staging, header, trackers)
        lineage = {
            "processed_at": processed_at,
            "pipeline_version": PIPELINE_VERSION,
            "chunk_size": chunk_size,
            "data_kind": source.data_kind,
            "outputs": outputs,
            "output_crs": "EPSG:4326",
            "measurement_crs": catalog.projected_crs,
            "catalog": str(catalog.path),
            "raw_manifest": asdict(manifest),
        }
        (staging / LINEAGE_NAME).write_text(
            json.dumps(lineage, indent=2, sort_keys=True) + "\n", encoding="utf-8"
        )
        staging.rename(final)
        return final, report, True
    except BaseException:
        shutil.rmtree(staging, ignore_errors=True)
        raise
