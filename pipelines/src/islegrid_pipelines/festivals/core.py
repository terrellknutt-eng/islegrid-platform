"""Reusable festival spatial intelligence (carnivals, Crop Over, ...).

Inputs are sourced records (events, official closures, verified routes) plus OSM infrastructure
and WorldPop estimates. Straight-line ("euclidean_m") and road-network ("network_m") distances
are always reported separately. Routes, spending, attendance and crowd counts are never invented:
missing inputs produce empty layers and an explicit "not_available" status.
"""

from __future__ import annotations

import csv
import glob
import math
import re
import tomllib
from dataclasses import dataclass
from datetime import datetime
from pathlib import Path
from urllib.parse import urlparse

import geopandas as gpd
import h3
import networkx as nx
import numpy as np
import pandas as pd
import pyogrio
import rasterio
import rasterio.mask
import shapely
from scipy.spatial import cKDTree
from shapely.geometry import LineString, Point, Polygon
from shapely.ops import substring

from ..venues.osm import parse_other_tags

WGS84 = "EPSG:4326"


class RecordError(ValueError):
    pass


@dataclass
class Festival:
    path: Path
    config: dict

    @property
    def base(self) -> Path:
        return self.path.parent

    @property
    def crs(self) -> str:
        return self.config["festival"]["projected_crs"]

    @property
    def params(self) -> dict:
        return self.config["parameters"]


def load_festival(path: Path) -> Festival:
    with path.open("rb") as handle:
        config = tomllib.load(handle)
    p = config["parameters"]
    if any(b <= 0 or b > 5000 for b in p["buffers_m"] + p["venue_catchment_m"]):
        raise RecordError("buffer distances must be in (0, 5000] metres")
    return Festival(path, config)


def _https(url: str | None) -> bool:
    parsed = urlparse(url or "")
    return parsed.scheme == "https" and bool(parsed.hostname)


def _instant(text: str | None) -> pd.Timestamp | None:
    if not text:
        return None
    value = datetime.fromisoformat(text)
    if value.tzinfo is None:
        raise RecordError(f"timestamp {text!r} needs a UTC offset")
    return pd.Timestamp(value)


def _rows(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(newline="", encoding="utf-8-sig") as handle:
        return [
            {k: (v or "").strip() or None for k, v in r.items()} for r in csv.DictReader(handle)
        ]


def read_events(path: Path) -> gpd.GeoDataFrame:
    records = []
    for row in _rows(path):
        if not row["event_id"] or not _https(row["source_url"]):
            raise RecordError(f"event {row['event_id']}: id and https source_url required")
        start = _instant(row["starts_at"])
        if start is None:
            raise RecordError(f"event {row['event_id']}: starts_at required")
        end = _instant(row["ends_at"])
        priced = row["price_min"] or row["price_max"]
        if priced and not (row["currency"] and _https(row["price_source_url"])):
            raise RecordError(f"event {row['event_id']}: prices need currency and source URL")
        lon, lat = row["longitude"], row["latitude"]
        geometry = Point(float(lon), float(lat)) if lon and lat else None
        if geometry is not None and not row["location_source"]:
            raise RecordError(f"event {row['event_id']}: coordinates need location_source")
        records.append({**row, "starts_at": start, "ends_at": end, "geometry": geometry})
    frame = gpd.GeoDataFrame(
        records or None,
        columns=[*(_rows(path)[0] if records else {}), "geometry"],
        geometry="geometry",
        crs=WGS84,
    )
    for column in ("price_min", "price_max"):
        if column in frame:
            frame[column] = pd.to_numeric(frame[column])
    return frame


def read_sourced(path: Path, required: tuple[str, ...]) -> pd.DataFrame:
    rows = _rows(path)
    for row in rows:
        missing = [k for k in required if not row.get(k)]
        if missing or not _https(row.get("source_url")):
            raise RecordError(f"{path.name}: row {row} missing {missing or ['https source_url']}")
    return pd.DataFrame(rows)


# OSM infrastructure and road network ---------------------------------------------------------


def osm_infrastructure(pbf: str, groups: dict[str, dict], bbox) -> gpd.GeoDataFrame:
    records = []
    for layer in ("points", "multipolygons"):
        frame = pyogrio.read_dataframe(pbf, layer=layer, bbox=tuple(bbox))
        columns = [c for c in frame.columns if c not in {"geometry", "other_tags"}]
        for row in frame.to_dict("records"):
            tags = parse_other_tags(row.get("other_tags"))
            tags.update({c: row[c] for c in columns if isinstance(row.get(c), str) and row[c]})
            for group, selectors in groups.items():
                hit = next(
                    ((k, tags[k]) for k, values in selectors.items() if tags.get(k) in values), None
                )
                if hit and row["geometry"] is not None:
                    osm_id = row.get("osm_way_id") or row.get("osm_id")
                    kind = (
                        "node"
                        if layer == "points"
                        else ("way" if row.get("osm_way_id") else "relation")
                    )
                    records.append(
                        {
                            "group": group,
                            "subtype": f"{hit[0]}={hit[1]}",
                            "name": tags.get("name"),
                            "source_ref": f"{kind}/{osm_id}",
                            "geometry": row["geometry"].representative_point(),
                        }
                    )
    return gpd.GeoDataFrame(
        records or None,
        columns=["group", "subtype", "name", "source_ref", "geometry"],
        geometry="geometry",
        crs=WGS84,
    )


class RoadNetwork:
    """Undirected road graph in metres. Distances are shortest-path lengths along OSM ways."""

    def __init__(self, roads: gpd.GeoDataFrame, crs: str, snap_max_m: float):
        self.crs, self.snap_max_m = crs, snap_max_m
        graph = nx.Graph()
        for line in roads.to_crs(crs).geometry:
            for part in shapely.get_parts(line):
                coords = [tuple(np.round(c, 1)) for c in part.coords]
                for a, b in zip(coords, coords[1:], strict=False):
                    if a != b:
                        graph.add_edge(a, b, weight=math.dist(a, b))
        self.graph = graph
        self.nodes = list(graph.nodes)
        self.tree = cKDTree(np.array(self.nodes)) if self.nodes else None

    def snap(self, points: gpd.GeoSeries) -> list[tuple | None]:
        xy = np.column_stack([points.to_crs(self.crs).x, points.to_crs(self.crs).y])
        distance, index = self.tree.query(xy)
        return [
            self.nodes[i] if d <= self.snap_max_m else None
            for d, i in zip(distance, index, strict=True)
        ]

    def nearest_distance(
        self, origins: gpd.GeoSeries, targets: gpd.GeoSeries, cutoff: float
    ) -> np.ndarray:
        sources = {n for n in self.snap(targets) if n is not None}
        if not sources:
            return np.full(len(origins), np.nan)
        lengths = nx.multi_source_dijkstra_path_length(self.graph, sources, cutoff=cutoff)
        return np.array([lengths.get(n, np.nan) if n else np.nan for n in self.snap(origins)])

    def path(self, a: Point, b: Point) -> LineString | None:
        na, nb = self.snap(gpd.GeoSeries([a, b], crs=WGS84))
        if na is None or nb is None:
            return None
        try:
            nodes = nx.shortest_path(self.graph, na, nb, weight="weight")
        except nx.NetworkXNoPath:
            return None
        return LineString(nodes) if len(nodes) > 1 else None


def nearest_euclidean(origins: gpd.GeoSeries, targets: gpd.GeoSeries, crs: str) -> np.ndarray:
    if targets.empty or origins.empty:
        return np.full(len(origins), np.nan)
    o, t = origins.to_crs(crs).values, targets.to_crs(crs).values
    return shapely.distance(o, t[shapely.STRtree(t).nearest(o)])


# Corridors -------------------------------------------------------------------------------------


def closure_corridors(closures: pd.DataFrame, roads: gpd.GeoDataFrame, crs: str):
    """Official closures drawn on OSM streets of the same name. Not a parade route."""
    projected = roads.to_crs(crs)
    named = projected["name"].fillna("").str.lower()
    rows = []
    for row in closures.to_dict("records"):
        street = projected[named == row["street_name"].lower()]
        if street.empty:
            rows.append({**row, "geometry": None, "matched": "street_not_found"})
            continue
        line = shapely.line_merge(shapely.union_all(street.geometry.values))
        matched = "whole_named_street"
        if row.get("from_street") and row.get("to_street"):
            crosses = [
                shapely.union_all(projected[named == c.lower()].geometry.values)
                for c in (row["from_street"], row["to_street"])
            ]
            matched = "cross_streets_not_found_whole_street"
            # OSM often splits a street into pieces; use the piece meeting both cross streets.
            for part in shapely.get_parts(line):
                hits = [part.intersection(c) for c in crosses]
                if all(not h.is_empty for h in hits):
                    ends = [part.project(shapely.get_parts(h)[0]) for h in hits]
                    line, matched = substring(part, min(ends), max(ends)), "between_cross_streets"
                    break
        rows.append(
            {**row, "geometry": line, "matched": matched, "length_m": round(line.length, 1)}
        )
    frame = gpd.GeoDataFrame(rows or None, geometry="geometry", crs=crs)
    return frame.to_crs(WGS84) if len(frame) else frame


def route_corridors(routes: pd.DataFrame, network: RoadNetwork, crs: str) -> gpd.GeoDataFrame:
    """Verified waypoints joined two ways: straight segments and shortest road paths."""
    rows = []
    for route_id, group in routes.groupby("route_id") if len(routes) else []:
        group = group.sort_values("sequence", key=lambda s: s.astype(int))
        points = [
            Point(float(x), float(y)) for x, y in zip(group.longitude, group.latitude, strict=True)
        ]
        if len(points) < 2:
            continue
        straight = gpd.GeoSeries([LineString(points)], crs=WGS84).to_crs(crs).iloc[0]
        legs = [network.path(a, b) for a, b in zip(points, points[1:], strict=False)]
        network_line = (
            shapely.line_merge(shapely.union_all(legs))
            if all(leg is not None for leg in legs)
            else None
        )
        base = {
            "route_id": route_id,
            "band": group["band"].iloc[0],
            "source_url": group["source_url"].iloc[0],
            "waypoints": len(points),
        }
        rows.append(
            {
                **base,
                "geometry_type": "straight_line",
                "length_m": round(straight.length, 1),
                "geometry": straight,
            }
        )
        if network_line is not None:
            rows.append(
                {
                    **base,
                    "geometry_type": "road_network",
                    "geometry": network_line,
                    "length_m": round(network_line.length, 1),
                }
            )
    frame = gpd.GeoDataFrame(
        rows or None,
        columns=[
            "route_id",
            "band",
            "source_url",
            "waypoints",
            "geometry_type",
            "length_m",
            "geometry",
        ],
        geometry="geometry",
        crs=crs,
    )
    return frame.to_crs(WGS84)


# Analyses -------------------------------------------------------------------------------------


def population_within(raster: str, polygons: list, crs: str) -> list[float | None]:
    out = []
    with rasterio.open(raster) as src:
        for polygon in polygons:
            shape = gpd.GeoSeries([polygon], crs=crs).to_crs(src.crs).iloc[0]
            data, _ = rasterio.mask.mask(src, [shape], crop=True, filled=False)
            out.append(round(float(data.sum()), 0) if data.count() else 0.0)
    return out


def buffer_summary(
    corridors, infra, buffers_m, crs, raster
) -> tuple[pd.DataFrame, gpd.GeoDataFrame]:
    if corridors.empty:
        return pd.DataFrame(), gpd.GeoDataFrame(columns=["buffer_m", "geometry"], crs=WGS84)
    union = shapely.union_all(corridors.to_crs(crs).geometry.dropna().values)
    points = infra.to_crs(crs)
    rows, polys = [], []
    for distance in buffers_m:
        zone = union.buffer(distance)
        inside = points[points.within(zone)]
        row = {"buffer_m": distance, "area_km2": round(zone.area / 1e6, 4)}
        for (group, subtype), n in inside.groupby(["group", "subtype"]).size().items():
            row[f"{group}:{subtype}"] = int(n)
        for group, n in inside.groupby("group").size().items():
            row[f"{group}_total"] = int(n)
        rows.append(row)
        polys.append(zone)
    for row, pop in zip(rows, population_within(raster, polys, crs), strict=True):
        row["population_estimate"] = pop
    zones = gpd.GeoDataFrame({"buffer_m": buffers_m}, geometry=polys, crs=crs).to_crs(WGS84)
    return pd.DataFrame(rows).fillna(0), zones


def venue_access(events, infra, corridors, network, festival) -> pd.DataFrame:
    venues = events.dropna(subset=["geometry"]).drop_duplicates("venue_name")
    if venues.empty:
        return pd.DataFrame()
    crs, cutoff = festival.crs, festival.params["access_search_m"]
    out = venues[["venue_name", "location_source"]].copy()
    for group in ("parking", "transport", "accommodation"):
        targets = infra[infra.group == group].geometry
        out[f"nearest_{group}_euclidean_m"] = np.round(
            nearest_euclidean(venues.geometry, targets, crs), 1
        )
        out[f"nearest_{group}_network_m"] = np.round(
            network.nearest_distance(venues.geometry, targets, cutoff), 1
        )
        within = gpd.GeoSeries(targets, crs=WGS84).to_crs(crs)
        out[f"{group}_within_{cutoff}m_euclidean"] = [
            int(within.distance(p).le(cutoff).sum()) for p in venues.to_crs(crs).geometry
        ]
    if not corridors.empty:
        lines = corridors.to_crs(crs).geometry.dropna()
        out["nearest_corridor_euclidean_m"] = [
            round(float(lines.distance(p).min()), 1) for p in venues.to_crs(crs).geometry
        ]
    return out


def catchments(events, infra, festival, raster) -> tuple[pd.DataFrame, gpd.GeoDataFrame]:
    venues = events.dropna(subset=["geometry"]).drop_duplicates("venue_name")
    crs = festival.crs
    commercial = infra[infra.group == "commercial"].to_crs(crs)
    rows, polys = [], []
    for venue in venues.to_crs(crs).itertuples():
        for radius in festival.params["venue_catchment_m"]:
            zone = venue.geometry.buffer(radius)
            inside = commercial[commercial.within(zone)]
            rows.append(
                {
                    "venue_name": venue.venue_name,
                    "radius_m": radius,
                    "commercial_establishments": len(inside),
                    **{
                        f"commercial:{k}": int(v)
                        for k, v in inside.groupby("subtype").size().items()
                    },
                }
            )
            polys.append(zone)
    for row, pop in zip(rows, population_within(raster, polys, crs) if polys else [], strict=True):
        row["population_estimate"] = pop
    frame = (
        gpd.GeoDataFrame(pd.DataFrame(rows).fillna(0), geometry=polys or None, crs=crs).to_crs(
            WGS84
        )
        if rows
        else gpd.GeoDataFrame()
    )
    return pd.DataFrame(frame.drop(columns="geometry", errors="ignore")), frame


def temporal(events: gpd.GeoDataFrame, tz: str):
    if events.empty:
        return pd.DataFrame(), pd.DataFrame()
    local = events.assign(local=events["starts_at"].map(lambda t: t.tz_convert(tz)))
    local["local_date"] = local["local"].map(lambda t: t.date())
    daily = local.groupby("local_date").size().rename("events").reset_index()
    overlap = []
    rows = local.to_dict("records")
    for i, a in enumerate(rows):
        for b in rows[i + 1 :]:
            if a["local_date"] != b["local_date"]:
                continue
            timed = pd.notna(a["ends_at"]) and pd.notna(b["ends_at"])  # NaT = end unknown
            overlaps = (
                a["starts_at"] < b["ends_at"] and b["starts_at"] < a["ends_at"] if timed else None
            )
            overlap.append(
                {
                    "event_a": a["event_id"],
                    "event_b": b["event_id"],
                    "local_date": a["local_date"],
                    "overlap": overlaps if timed else "same_date_times_unknown",
                }
            )
    return daily, pd.DataFrame(overlap, columns=["event_a", "event_b", "local_date", "overlap"])


def h3_density(events: gpd.GeoDataFrame, resolution: int) -> gpd.GeoDataFrame:
    mapped = events.dropna(subset=["geometry"])
    if mapped.empty:
        return gpd.GeoDataFrame(columns=["h3_cell", "events", "geometry"], crs=WGS84)
    cells = [h3.latlng_to_cell(p.y, p.x, resolution) for p in mapped.geometry]
    counts = pd.Series(cells).value_counts()
    return gpd.GeoDataFrame(
        {"h3_cell": counts.index, "events": counts.values},
        geometry=[
            Polygon([(lng, lat) for lat, lng in h3.cell_to_boundary(c)]) for c in counts.index
        ],
        crs=WGS84,
    )


def utilization(events: gpd.GeoDataFrame) -> pd.DataFrame:
    venues = events.dropna(subset=["venue_name"])
    if venues.empty:
        return pd.DataFrame()
    year = venues["starts_at"].map(lambda t: t.year)
    return (
        venues.assign(year=year)
        .groupby(["venue_name", "year"])
        .size()
        .rename("listed_events")
        .reset_index()
    )


def resolve(pattern: str, root: Path) -> str:
    matches = sorted(glob.glob(str(root / pattern)))
    if not matches:
        raise FileNotFoundError(f"input not found: {pattern}")
    return matches[-1]


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")
