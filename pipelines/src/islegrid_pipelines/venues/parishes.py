"""Assign each published venue to its Jamaican parish (geoBoundaries ADM1).

A venue gets the parish polygon it falls inside. Coastal venues that fall just outside the
generalized boundary get the nearest parish only when it is within ``max_distance_m``
(measured in EPSG:3448); anything farther stays null and is never guessed.

Usage:
  uv run python -m islegrid_pipelines.venues.parishes \\
      --parishes <jm-adm1-geoboundaries.gpkg> [--data-dir data]
"""

from __future__ import annotations

import argparse
import json
from datetime import UTC, datetime
from pathlib import Path

import geopandas as gpd
import pandas as pd

MEASUREMENT_CRS = "EPSG:3448"
DEFAULT_MAX_DISTANCE_M = 2000.0
COLUMNS = ["venue_id", "parish", "parish_code", "parish_method", "distance_to_parish_m"]


def assign_parishes(
    venues: gpd.GeoDataFrame,
    parishes: gpd.GeoDataFrame,
    max_distance_m: float = DEFAULT_MAX_DISTANCE_M,
) -> pd.DataFrame:
    """Return one row per venue: parish name/code, method and distance (0 when inside)."""
    v = venues[["venue_id", "geometry"]].to_crs(MEASUREMENT_CRS)
    p = parishes[["name", "iso_3166_2", "geometry"]].to_crs(MEASUREMENT_CRS)
    inside = gpd.sjoin(v, p, how="left", predicate="within")
    inside = inside[~inside.index.duplicated(keep="first")]
    rows = []
    for idx, venue in v.iterrows():
        hit = inside.loc[idx]
        if isinstance(hit.get("name"), str):
            rows.append([venue.venue_id, hit["name"], hit["iso_3166_2"], "within", 0.0])
            continue
        distances = p.geometry.distance(venue.geometry)
        nearest = distances.idxmin()
        distance = float(distances[nearest])
        if distance <= max_distance_m:
            row = p.loc[nearest]
            rows.append(
                [venue.venue_id, row["name"], row["iso_3166_2"], "nearest", round(distance, 1)]
            )
        else:
            rows.append([venue.venue_id, None, None, "unassigned", round(distance, 1)])
    return pd.DataFrame(rows, columns=COLUMNS)


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--parishes", type=Path, required=True)
    parser.add_argument("--data-dir", type=Path, default=Path("data"))
    parser.add_argument("--max-distance-m", type=float, default=DEFAULT_MAX_DISTANCE_M)
    args = parser.parse_args(argv)

    observed = args.data_dir / "processed" / "observed" / "jm"
    review_root = observed / "venue-review"
    review = review_root / (review_root / "LATEST").read_text().strip()
    venues = gpd.read_file(review / "verified_venues.geojson")
    venues["venue_id"] = venues["candidate_id"].astype(str)
    parishes = gpd.read_file(args.parishes)

    result = assign_parishes(venues, parishes, args.max_distance_m)
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    out = observed / "venue-parishes" / stamp
    out.mkdir(parents=True, exist_ok=True)
    result.to_csv(out / "venue_parishes.csv", index=False)
    counts = result["parish_method"].value_counts().to_dict()
    manifest = {
        "data_kind": "observed",
        "generated_at": stamp,
        "venue_review_run": review.name,
        "parish_source": "geoBoundaries gbOpen JAM ADM1 (2011), from OpenStreetMap contributors",
        "parish_license": "CC BY-SA 2.0 / ODbL 1.0 (see geoBoundaries lineage)",
        "method": (
            "Point-in-polygon in EPSG:3448; venues outside every polygon get the nearest parish "
            f"only within {args.max_distance_m:.0f} m, otherwise null."
        ),
        "counts": {k: int(v) for k, v in counts.items()},
        "venues": int(len(result)),
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")
    (out.parent / "LATEST").write_text(stamp + "\n")
    print(json.dumps(manifest["counts"]), "->", out)
    return 0


def main() -> None:
    raise SystemExit(run())


if __name__ == "__main__":
    main()
