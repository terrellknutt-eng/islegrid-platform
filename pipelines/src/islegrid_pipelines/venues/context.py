"""Compute EPSG:3448 zone context (noise screening, parking, transit, foot traffic) per venue.

Uses real OpenStreetMap features from the Geofabrik Jamaica extract:
- Noise screening: sensitive places (hospital, clinic, school, college, university,
  place_of_worship, nursing_home; landuse=residential) within 100 / 250 / 500 m.
  Flagged ``review`` when any lies within 250 m, else ``clear``.
  Labelled ``screening, not measured sound``.
- Parking: ``amenity=parking`` within 500 m (count, polygon area m², nearest distance m).
  Capacity comes ONLY from explicit OSM ``capacity`` tags; ``estimated_spaces = floor(area / 25)``
  is marked ``data_kind = estimated`` with ``method = floor(area_m2 / 25)``.
  Missing parking stays ``unavailable`` / null, never 0 spaces.
- Transit: ``highway=bus_stop`` and ``amenity=taxi`` within 500 m (count, nearest distance m).
- Foot traffic: ``unavailable`` unless measured counts exist (no proxies).

Usage:
  uv run python -m islegrid_pipelines.venues.context \\
      --osm-pbf data/raw/observed/jm/jm-osm-geofabrik-pbf/jamaica-261101.osm.pbf [--data-dir data]
"""

from __future__ import annotations

import argparse
import json
import math
import re
from datetime import UTC, datetime
from pathlib import Path

import geopandas as gpd
import pandas as pd

MEASUREMENT_CRS = "EPSG:3448"
SENSITIVE_AMENITIES = frozenset(
    {
        "hospital",
        "clinic",
        "school",
        "college",
        "university",
        "place_of_worship",
        "nursing_home",
    }
)
NOISE_NOTE = "screening, not measured sound"
NOISE_DISPLAY_LABEL = "Noise screening (distance to sensitive places), not measured sound"
PARKING_ESTIMATE_METHOD = "floor(area_m2 / 25)"

_HSTORE_PAIR_RE = re.compile(r'"((?:[^"\\]|\\.)*)"\s*=>\s*"((?:[^"\\]|\\.)*)"')

COLUMNS = [
    "venue_id",
    "noise_flag",
    "noise_label",
    "noise_within_100m",
    "noise_within_250m",
    "noise_within_500m",
    "nearest_sensitive_name",
    "nearest_sensitive_kind",
    "nearest_sensitive_distance_m",
    "parking_status",
    "parking_count_500m",
    "parking_total_area_m2",
    "parking_nearest_distance_m",
    "parking_osm_capacity",
    "parking_estimated_spaces",
    "parking_data_kind",
    "parking_method",
    "transit_status",
    "transit_count_500m",
    "transit_nearest_distance_m",
    "foot_traffic_status",
]


def parse_hstore_tags(other_tags: str | None) -> dict[str, str]:
    """Parse GDAL OSM ``other_tags`` hstore string into a dict."""
    if not other_tags or not isinstance(other_tags, str):
        return {}
    out: dict[str, str] = {}
    for match in _HSTORE_PAIR_RE.finditer(other_tags):
        key = match.group(1).replace('\\"', '"').replace("\\\\", "\\")
        val = match.group(2).replace('\\"', '"').replace("\\\\", "\\")
        out[key] = val
    return out


def _parse_positive_int(raw: object) -> int | None:
    if raw is None or pd.isna(raw):  # type: ignore[arg-type]
        return None
    if isinstance(raw, bool):
        return None
    if isinstance(raw, int):
        return raw if raw > 0 else None
    if isinstance(raw, float):
        if math.isnan(raw) or math.isinf(raw) or not raw.is_integer():
            return None
        val = int(raw)
        return val if val > 0 else None
    text = str(raw).strip()
    if not text:
        return None
    if text.isdigit():
        val = int(text)
        return val if val > 0 else None
    return None


def extract_osm_context_layers(
    osm_pbf: Path,
) -> tuple[gpd.GeoDataFrame, gpd.GeoDataFrame, gpd.GeoDataFrame]:
    """Extract sensitive places, parking, and transit stops from a Geofabrik .osm.pbf."""
    pts = gpd.read_file(osm_pbf, layer="points")
    polys = gpd.read_file(osm_pbf, layer="multipolygons")

    sens_rows: list[dict[str, object]] = []
    park_rows: list[dict[str, object]] = []
    tran_rows: list[dict[str, object]] = []

    # Process points
    for row in pts.itertuples(index=False):
        geom = row.geometry
        if geom is None or geom.is_empty:
            continue
        tags = parse_hstore_tags(getattr(row, "other_tags", None))
        amenity = tags.get("amenity", "")
        highway = getattr(row, "highway", None) or tags.get("highway", "")
        name = getattr(row, "name", None) or tags.get("name")

        if amenity in SENSITIVE_AMENITIES:
            sens_rows.append(
                {
                    "name": str(name).strip() if name else amenity.replace("_", " ").title(),
                    "kind": amenity,
                    "geometry": geom,
                }
            )
        if amenity == "parking":
            park_rows.append(
                {
                    "name": str(name).strip() if name else None,
                    "capacity": _parse_positive_int(tags.get("capacity")),
                    "geometry": geom,
                }
            )
        if highway == "bus_stop" or amenity == "taxi":
            tran_rows.append(
                {
                    "name": str(name).strip() if name else None,
                    "kind": "bus_stop" if highway == "bus_stop" else "taxi",
                    "geometry": geom,
                }
            )

    # Process multipolygons
    for row in polys.itertuples(index=False):
        geom = row.geometry
        if geom is None or geom.is_empty:
            continue
        tags = parse_hstore_tags(getattr(row, "other_tags", None))
        amenity = getattr(row, "amenity", None) or tags.get("amenity", "")
        landuse = getattr(row, "landuse", None) or tags.get("landuse", "")
        highway = tags.get("highway", "")
        name = getattr(row, "name", None) or tags.get("name")

        if amenity in SENSITIVE_AMENITIES:
            sens_rows.append(
                {
                    "name": str(name).strip() if name else amenity.replace("_", " ").title(),
                    "kind": amenity,
                    "geometry": geom,
                }
            )
        elif landuse == "residential":
            sens_rows.append(
                {
                    "name": str(name).strip() if name else "Residential area",
                    "kind": "residential",
                    "geometry": geom,
                }
            )
        if amenity == "parking":
            park_rows.append(
                {
                    "name": str(name).strip() if name else None,
                    "capacity": _parse_positive_int(tags.get("capacity")),
                    "geometry": geom,
                }
            )
        if highway == "bus_stop" or amenity == "taxi":
            tran_rows.append(
                {
                    "name": str(name).strip() if name else None,
                    "kind": "bus_stop" if highway == "bus_stop" else "taxi",
                    "geometry": geom,
                }
            )

    def _to_gdf(records: list[dict[str, object]], cols: list[str]) -> gpd.GeoDataFrame:
        if not records:
            return gpd.GeoDataFrame(
                columns=[*cols, "geometry"], geometry="geometry", crs="EPSG:4326"
            )
        return gpd.GeoDataFrame(records, geometry="geometry", crs="EPSG:4326")

    return (
        _to_gdf(sens_rows, ["name", "kind"]),
        _to_gdf(park_rows, ["name", "capacity"]),
        _to_gdf(tran_rows, ["name", "kind"]),
    )


def compute_venue_context(
    venues: gpd.GeoDataFrame,
    sensitive: gpd.GeoDataFrame,
    parking: gpd.GeoDataFrame,
    transit: gpd.GeoDataFrame,
) -> pd.DataFrame:
    """Compute EPSG:3448 noise, parking, transit, and foot-traffic metrics per venue."""
    v_proj = venues[["venue_id", "geometry"]].to_crs(MEASUREMENT_CRS)
    s_proj = sensitive.to_crs(MEASUREMENT_CRS) if len(sensitive) else sensitive
    p_proj = parking.to_crs(MEASUREMENT_CRS) if len(parking) else parking
    t_proj = transit.to_crs(MEASUREMENT_CRS) if len(transit) else transit

    s_sindex = s_proj.sindex if len(s_proj) else None
    p_sindex = p_proj.sindex if len(p_proj) else None
    t_sindex = t_proj.sindex if len(t_proj) else None

    rows: list[list[object]] = []
    for venue in v_proj.itertuples(index=False):
        pt = venue.geometry
        buf500 = pt.buffer(500.0)

        # 1. Noise screening (100 / 250 / 500 m)
        n100 = 0
        n250 = 0
        n500 = 0
        nearest_sens_name: str | None = None
        nearest_sens_kind: str | None = None
        nearest_sens_dist: float | None = None

        if s_sindex is not None:
            cand_idx = list(s_sindex.intersection(buf500.bounds))
            if cand_idx:
                sub = s_proj.iloc[cand_idx]
                dists = sub.geometry.distance(pt)
                within500 = dists[dists <= 500.0]
                n500 = int(len(within500))
                n250 = int((within500 <= 250.0).sum())
                n100 = int((within500 <= 100.0).sum())
                if n500 > 0:
                    min_idx = within500.idxmin()
                    hit = sub.loc[min_idx]
                    nearest_sens_name = str(hit["name"]) if hit.get("name") else None
                    nearest_sens_kind = str(hit["kind"]) if hit.get("kind") else None
                    nearest_sens_dist = round(float(within500.loc[min_idx]), 1)

        noise_flag = "review" if n250 > 0 else "clear"

        # 2. Parking within 500 m
        park_status = "unavailable"
        park_count: int | None = None
        park_area_m2: float | None = None
        park_nearest_m: float | None = None
        park_osm_cap: int | None = None
        park_est_spaces: int | None = None
        park_data_kind: str | None = None
        park_method: str | None = None

        if p_sindex is not None:
            cand_idx = list(p_sindex.intersection(buf500.bounds))
            if cand_idx:
                sub = p_proj.iloc[cand_idx]
                dists = sub.geometry.distance(pt)
                within500 = dists[dists <= 500.0]
                hit_count = int(len(within500))
                if hit_count > 0:
                    park_status = "available"
                    park_count = hit_count
                    hits = sub.loc[within500.index]
                    park_nearest_m = round(float(within500.min()), 1)

                    poly_mask = hits.geometry.geom_type.isin(["Polygon", "MultiPolygon"])
                    raw_area = (
                        float(hits.loc[poly_mask].geometry.area.sum()) if poly_mask.any() else 0.0
                    )
                    if raw_area > 0.0:
                        park_area_m2 = round(raw_area, 1)
                        est = int(math.floor(raw_area / 25.0))
                        park_est_spaces = est if est > 0 else None

                    caps = [
                        _parse_positive_int(val)
                        for val in hits["capacity"].tolist()
                        if _parse_positive_int(val) is not None
                    ]
                    if caps:
                        park_osm_cap = int(sum(c for c in caps if c is not None))
                        park_data_kind = "observed"
                        park_method = "osm_capacity_tag"
                    elif park_est_spaces is not None:
                        park_data_kind = "estimated"
                        park_method = PARKING_ESTIMATE_METHOD
                    else:
                        park_data_kind = "observed"
                        park_method = "osm_point_only_no_area"

        # 3. Transit (bus_stop / taxi) within 500 m
        tran_status = "unavailable"
        tran_count: int | None = None
        tran_nearest_m: float | None = None

        if t_sindex is not None:
            cand_idx = list(t_sindex.intersection(buf500.bounds))
            if cand_idx:
                sub = t_proj.iloc[cand_idx]
                dists = sub.geometry.distance(pt)
                within500 = dists[dists <= 500.0]
                hit_tran_count = int(len(within500))
                if hit_tran_count > 0:
                    tran_status = "available"
                    tran_count = hit_tran_count
                    tran_nearest_m = round(float(within500.min()), 1)

        # 4. Foot traffic: strictly unavailable unless measured counts exist
        rows.append(
            [
                str(venue.venue_id),
                noise_flag,
                NOISE_NOTE,
                n100,
                n250,
                n500,
                nearest_sens_name,
                nearest_sens_kind,
                nearest_sens_dist,
                park_status,
                park_count,
                park_area_m2,
                park_nearest_m,
                park_osm_cap,
                park_est_spaces,
                park_data_kind,
                park_method,
                tran_status,
                tran_count,
                tran_nearest_m,
                "unavailable",
            ]
        )

    df = pd.DataFrame(rows, columns=COLUMNS)
    for int_col in (
        "noise_within_100m",
        "noise_within_250m",
        "noise_within_500m",
        "parking_count_500m",
        "parking_osm_capacity",
        "parking_estimated_spaces",
        "transit_count_500m",
    ):
        df[int_col] = df[int_col].astype("Int64")
    return df


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--osm-pbf",
        type=Path,
        default=Path("data/raw/observed/jm/jm-osm-geofabrik-pbf/jamaica-261101.osm.pbf"),
    )
    parser.add_argument("--data-dir", type=Path, default=Path("data"))
    args = parser.parse_args(argv)

    observed = args.data_dir / "processed" / "observed" / "jm"
    review_root = observed / "venue-review"
    review = review_root / (review_root / "LATEST").read_text(encoding="utf-8").strip()
    venues = gpd.read_file(review / "verified_venues.geojson")
    venues["venue_id"] = venues["candidate_id"].astype(str)

    sensitive, parking, transit = extract_osm_context_layers(args.osm_pbf)
    result = compute_venue_context(venues, sensitive, parking, transit)

    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    out = observed / "venue-context" / stamp
    out.mkdir(parents=True, exist_ok=True)
    result.to_csv(out / "venue_context.csv", index=False)

    noise_counts = result["noise_flag"].value_counts().to_dict()
    park_counts = result["parking_status"].value_counts().to_dict()
    tran_counts = result["transit_status"].value_counts().to_dict()
    manifest = {
        "data_kind": "observed",
        "contains_estimated_fields": ["parking_estimated_spaces"],
        "generated_at": stamp,
        "venue_review_run": review.name,
        "crs_measurement": MEASUREMENT_CRS,
        "osm_source": "OpenStreetMap via Geofabrik Jamaica extract (jamaica-261101.osm.pbf)",
        "osm_license": "ODbL 1.0 (© OpenStreetMap contributors)",
        "methods": {
            "noise": (
                "Euclidean geometry distance in EPSG:3448 to OSM hospital, clinic, school, "
                "college, university, place_of_worship, nursing_home, and landuse=residential "
                f"within 100/250/500 m; flag='review' when count_250m > 0 ({NOISE_NOTE})."
            ),
            "parking": (
                "OSM amenity=parking within 500 m in EPSG:3448; capacity strictly from explicit "
                f"OSM capacity tags; estimated_spaces = {PARKING_ESTIMATE_METHOD} "
                "(data_kind='estimated')."
            ),
            "transit": "OSM highway=bus_stop and amenity=taxi within 500 m in EPSG:3448.",
            "foot_traffic": "unavailable unless measured gate/mobility counts exist (no proxies).",
        },
        "summary": {
            "venues": int(len(result)),
            "osm_sensitive_features": int(len(sensitive)),
            "osm_parking_features": int(len(parking)),
            "osm_transit_features": int(len(transit)),
            "noise_flag_counts": {str(k): int(v) for k, v in noise_counts.items()},
            "parking_status_counts": {str(k): int(v) for k, v in park_counts.items()},
            "transit_status_counts": {str(k): int(v) for k, v in tran_counts.items()},
        },
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2) + "\n", encoding="utf-8")
    (out.parent / "LATEST").write_text(stamp + "\n", encoding="utf-8")
    print(json.dumps(manifest["summary"]), "->", out)
    return 0


def main() -> None:
    raise SystemExit(run())


if __name__ == "__main__":
    main()
