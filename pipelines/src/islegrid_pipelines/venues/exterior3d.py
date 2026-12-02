"""Exterior 3D context for verified venues, built from real licensed OSM footprints.

Footprints, roads and parking come from the approved Jamaica release (OSM, ODbL). The release
has no measured heights, so every height is an *estimate* by building type, labeled
`height_source = "estimated_by_building_type"` and meant only for illustrative exterior
visualization. Interiors, gates, emergency exits and capacities are never produced.
"""

from __future__ import annotations

import json
from dataclasses import dataclass
from pathlib import Path

import geopandas as gpd
import pandas as pd
import pyogrio
from pyproj import Transformer

WGS84 = "EPSG:4326"
CATEGORY_PRIORITY = {
    "stadium": 0,
    "event_venue": 1,
    "theatre": 2,
    "arts_centre": 3,
    "music_venue": 3,
    "nightclub": 4,
    "pub": 5,
    "bar": 6,
}
# Illustrative heights (m) by OSM building type; NOT measured.
TYPE_HEIGHT_M = {
    "house": 4.5,
    "residential": 6.0,
    "apartments": 12.0,
    "hut": 3.0,
    "shed": 3.0,
    "garage": 3.0,
    "roof": 4.0,
    "commercial": 9.0,
    "retail": 7.0,
    "hotel": 15.0,
    "office": 12.0,
    "church": 10.0,
    "school": 7.0,
    "stadium": 18.0,
    "grandstand": 12.0,
    "industrial": 8.0,
    "warehouse": 8.0,
}
DEFAULT_HEIGHT_M = 6.0
UNAVAILABLE = [
    "measured building heights",
    "interior layout and facilities",
    "gates, entrances and emergency exits",
    "capacity",
    "parking occupancy",
    "attendance and live foot traffic",
]


@dataclass(frozen=True)
class SiteResult:
    venue_id: str
    name: str
    buildings: int
    venue_footprint_found: bool


def estimated_height(building_type: object) -> float:
    if isinstance(building_type, str) and building_type in TYPE_HEIGHT_M:
        return TYPE_HEIGHT_M[building_type]
    return DEFAULT_HEIGHT_M


def select_venues(venues: gpd.GeoDataFrame, count: int) -> gpd.GeoDataFrame:
    """Best venues for 3D: highest confidence, then larger venue types, then name."""
    ranked = venues.assign(
        _cat=venues["category"].map(CATEGORY_PRIORITY).fillna(9),
        _conf=-venues["verification_confidence"].fillna(0),
    )
    return ranked.sort_values(["_cat", "_conf", "name"]).head(count).drop(columns=["_cat", "_conf"])


def site_layers(
    venue, release_gpkg: Path, projected_crs: str, radius_m: float
) -> tuple[dict[str, gpd.GeoDataFrame], dict]:
    to_local = Transformer.from_crs(WGS84, projected_crs, always_xy=True)
    ox, oy = to_local.transform(venue.geometry.x, venue.geometry.y)
    point = gpd.GeoSeries([venue.geometry], crs=WGS84).to_crs(projected_crs)
    buffer_local = point.buffer(radius_m)
    bbox = tuple(buffer_local.to_crs(WGS84).total_bounds)
    layers: dict[str, gpd.GeoDataFrame] = {}
    for layer in ("buildings", "roads", "parking_areas", "parking_points"):
        frame = pyogrio.read_dataframe(release_gpkg, layer=layer, bbox=bbox)
        if frame.empty:
            continue
        local = frame.to_crs(projected_crs)
        frame = frame[local.intersects(buffer_local.iloc[0]).values]
        if frame.empty:
            continue
        layers[layer] = frame
    buildings = layers.get("buildings")
    footprint_found = False
    if buildings is not None:
        local = buildings.to_crs(projected_crs)
        distance = local.distance(point.iloc[0])
        buildings = buildings.copy()
        buildings["venue_id"] = venue.candidate_id
        buildings["is_venue_footprint"] = False
        nearest = distance.idxmin()
        if distance[nearest] <= 25.0:
            buildings.loc[nearest, "is_venue_footprint"] = True
            footprint_found = True
        buildings["height_m"] = buildings["type"].map(estimated_height)
        buildings["height_source"] = "estimated_by_building_type"
        buildings["height_note"] = "Illustrative only; no measured height in source"
        centroid = local.geometry.centroid
        buildings["local_x_m"] = (centroid.x - ox).round(2)
        buildings["local_y_m"] = (centroid.y - oy).round(2)
        layers["buildings"] = buildings
    anchor = {
        "venue_id": venue.candidate_id,
        "name": venue.name,
        "category": venue.category,
        "verification_label": venue.verification_label,
        "verification_confidence": float(venue.verification_confidence),
        "source_refs": venue.source_refs,
        "anchor_wgs84": [round(venue.geometry.x, 7), round(venue.geometry.y, 7)],
        "local_crs": projected_crs,
        "local_origin": [round(ox, 3), round(oy, 3)],
        "local_units": "metre",
        "transform": f"{WGS84} -> {projected_crs} (pyproj, always_xy); local = projected - origin",
        "coordinate_accuracy_m": venue.coordinate_accuracy_m,
        "radius_m": radius_m,
        "venue_footprint_found": footprint_found,
        "layout_status": "unavailable",
        "unavailable": UNAVAILABLE,
    }
    return layers, anchor


def build_sites(
    verified_gpkg: Path,
    release_gpkg: Path,
    out: Path,
    count: int = 5,
    radius_m: float = 250.0,
    projected_crs: str = "EPSG:3448",
) -> list[SiteResult]:
    venues = pyogrio.read_dataframe(verified_gpkg)
    chosen = select_venues(venues, count)
    out.mkdir(parents=True, exist_ok=True)
    gpkg = out / "venue_exteriors_3d.gpkg"
    merged: dict[str, list[gpd.GeoDataFrame]] = {}
    anchors = []
    results = []
    for venue in chosen.itertuples():
        layers, anchor = site_layers(venue, release_gpkg, projected_crs, radius_m)
        anchors.append(anchor)
        for name, frame in layers.items():
            merged.setdefault(name, []).append(frame.assign(site_venue_id=venue.candidate_id))
        results.append(
            SiteResult(
                venue.candidate_id,
                venue.name,
                len(layers.get("buildings", [])),
                anchor["venue_footprint_found"],
            )
        )
    for name, frames in merged.items():
        frame = gpd.GeoDataFrame(pd.concat(frames, ignore_index=True), crs=WGS84)
        pyogrio.write_dataframe(frame, gpkg, layer=name)
        if name == "buildings":
            frame.to_file(out / "buildings_3d.geojson", driver="GeoJSON")
    anchor_frame = gpd.GeoDataFrame(
        [
            {k: v for k, v in a.items() if not isinstance(v, list)}
            | {"unavailable": "; ".join(a["unavailable"])}
            for a in anchors
        ],
        geometry=gpd.points_from_xy(
            [a["anchor_wgs84"][0] for a in anchors], [a["anchor_wgs84"][1] for a in anchors]
        ),
        crs=WGS84,
    )
    pyogrio.write_dataframe(anchor_frame, gpkg, layer="venue_anchors")
    manifest = {
        "data_kind": "observed footprints; estimated heights",
        "source": str(release_gpkg),
        "licence": "ODbL 1.0 (© OpenStreetMap contributors)",
        "height_policy": "No measured heights; estimated by building type for illustration.",
        "sites": anchors,
    }
    (out / "manifest.json").write_text(json.dumps(manifest, indent=2, default=str))
    review = pd.DataFrame(
        [
            {
                "venue_id": a["venue_id"],
                "name": a["name"],
                "anchor_lon": a["anchor_wgs84"][0],
                "anchor_lat": a["anchor_wgs84"][1],
                "venue_footprint_found": a["venue_footprint_found"],
                "operator_confirms_location": "",
                "operator_confirms_footprint": "",
                "measured_height_m": "",
                "operator_supplied_plans": "",
                "reviewer": "",
                "reviewed_on": "",
                "notes": "",
            }
            for a in anchors
        ]
    )
    review.to_csv(out / "operator_review_sheet.csv", index=False)
    return results
