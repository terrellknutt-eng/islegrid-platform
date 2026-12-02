"""Validate a real foot-traffic / gate-count CSV before it may be published.

Accepted measure types (never interchangeable):
  pedestrian_count   people crossing a counting line in the interval
  gate_admissions    accepted admissions at a gate in the interval
  occupancy          people inside, only when both entry and exit are collected
  device_sample      participating-device samples (consented aggregate), not people

Every row must state method, unit, interval, location, coverage, source, rights and
uncertainty. Values below `min_group` are suppressed (set to null, flagged) to avoid
small-group disclosure. Nothing is inferred or filled in.

Usage: uv run python -m islegrid_pipelines.mobility.counts <file.csv> [--out validated.csv]
"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import pandas as pd

MEASURES = {
    "pedestrian_count": "people",
    "gate_admissions": "admissions",
    "occupancy": "people",
    "device_sample": "devices",
}
REQUIRED = (
    "site_id",
    "longitude",
    "latitude",
    "interval_start",
    "interval_end",
    "measure_type",
    "value",
    "unit",
    "method",
    "coverage",
    "source",
    "rights",
    "uncertainty",
)
JAMAICA_BBOX = (-78.5, 17.6, -76.1, 18.6)
MIN_GROUP = 10


class CountsError(ValueError):
    pass


def validate(frame: pd.DataFrame, min_group: int = MIN_GROUP, bbox=JAMAICA_BBOX) -> pd.DataFrame:
    missing = [c for c in REQUIRED if c not in frame]
    if missing:
        raise CountsError(f"missing columns: {', '.join(missing)}")
    if frame.empty:
        raise CountsError("no rows")
    errors = []
    out = frame.copy()
    out["value"] = pd.to_numeric(out["value"], errors="coerce")
    lon = pd.to_numeric(out["longitude"], errors="coerce")
    lat = pd.to_numeric(out["latitude"], errors="coerce")
    start = pd.to_datetime(out["interval_start"], errors="coerce", utc=True, format="ISO8601")
    end = pd.to_datetime(out["interval_end"], errors="coerce", utc=True, format="ISO8601")
    for i, row in out.iterrows():
        tag = f"row {i + 2}"
        measure = row["measure_type"]
        if measure not in MEASURES:
            errors.append(f"{tag}: measure_type must be one of {sorted(MEASURES)}")
        elif row["unit"] != MEASURES[measure]:
            errors.append(f"{tag}: unit for {measure} must be '{MEASURES[measure]}'")
        if measure == "occupancy" and "entry_exit" not in str(row["method"]).lower():
            errors.append(f"{tag}: occupancy requires an entry_exit collection method")
        for column in ("method", "coverage", "source", "rights", "uncertainty", "site_id"):
            if not str(row[column]).strip() or str(row[column]).lower() == "nan":
                errors.append(f"{tag}: {column} is required")
        if "synthetic" in str(row["source"]).lower() or "synthetic" in str(row["method"]).lower():
            errors.append(f"{tag}: synthetic data is not accepted")
        if pd.isna(row["value"]) or row["value"] < 0:
            errors.append(f"{tag}: value must be a measured non-negative number")
        if (
            pd.isna(lon[i])
            or pd.isna(lat[i])
            or not (bbox[0] <= lon[i] <= bbox[2] and bbox[1] <= lat[i] <= bbox[3])
        ):
            errors.append(f"{tag}: coordinates missing or outside the country bbox")
        if pd.isna(start[i]) or pd.isna(end[i]) or end[i] <= start[i]:
            errors.append(f"{tag}: interval_start/interval_end invalid (ISO 8601 with offset)")
    if errors:
        raise CountsError("; ".join(errors[:20]))
    small = out["value"] < min_group
    out["suppressed"] = small
    out.loc[small, "value"] = None
    out["data_kind"] = "observed"
    out["interval_minutes"] = ((end - start).dt.total_seconds() / 60).round(1)
    return out


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("path", type=Path)
    parser.add_argument("--out", type=Path)
    args = parser.parse_args(argv)
    try:
        result = validate(pd.read_csv(args.path, dtype=str))
    except CountsError as error:
        print(f"REJECTED: {error}", file=sys.stderr)
        return 1
    if args.out:
        result.to_csv(args.out, index=False)
    print(f"valid: {len(result)} rows, {int(result.suppressed.sum())} suppressed (<{MIN_GROUP})")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
