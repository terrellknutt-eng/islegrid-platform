"""`islegrid-festival`: run festival spatial intelligence for one festival configuration."""

from __future__ import annotations

import argparse
import json
import shutil
import sys
from datetime import UTC, datetime
from pathlib import Path

import geopandas as gpd
import pandas as pd
import pyogrio

from ..ingest.countries import normalize_country
from . import core

NOT_AVAILABLE = "not_available: no sourced input file"
CAVEATS = [
    "No attendance, crowd counts, spending or revenue are estimated. Event counts are listings.",
    "Closure corridors show official road closures drawn on OSM streets of the same name; they "
    "are not the parade route. 'whole_named_street' means the closed section was not published.",
    "Straight-line (euclidean_m) and road-network (network_m) distances are reported separately; "
    "network distances follow OSM ways, ignore one-way rules and closures, and are not "
    "travel time.",
    "Sponsor activation catchments count establishments and WorldPop 2020 estimated residents "
    "near venues; they are potential reach, not visitors or sales.",
    "Commercial, parking, accommodation and transport layers are OSM features and may be "
    "incomplete.",
]


def run(festival_path: Path, data_dir: Path) -> Path:
    fest = core.load_festival(festival_path)
    cfg, params, crs = fest.config, fest.params, fest.crs
    inputs = cfg["inputs"]
    events = core.read_events(fest.base / inputs["events"])
    closures = core.read_sourced(fest.base / inputs["closures"], ("closure_id", "street_name"))
    routes = core.read_sourced(
        fest.base / inputs["routes"], ("route_id", "sequence", "longitude", "latitude")
    )
    bbox = cfg["festival"]["study_bbox"]
    roads = pyogrio.read_dataframe(
        core.resolve(inputs["roads"], data_dir.parent),
        layer="roads",
        columns=["name", "highway"],
        bbox=tuple(bbox),
    )
    pbf = core.resolve(inputs["osm_pbf"], data_dir.parent)
    raster = core.resolve(inputs["population"], data_dir.parent)
    infra = core.osm_infrastructure(pbf, cfg["osm"], bbox)
    network = core.RoadNetwork(roads, crs, params["network_snap_max_m"])

    closure_lines = (
        core.closure_corridors(closures, roads, crs)
        if len(closures)
        else (gpd.GeoDataFrame(columns=["closure_id", "geometry"], crs=core.WGS84))
    )
    route_lines = core.route_corridors(routes, network, crs)
    corridors = route_lines if len(route_lines) else closure_lines
    corridor_kind = (
        "verified_route"
        if len(route_lines)
        else ("official_closures" if len(closure_lines) else "none")
    )
    buffers, buffer_zones = core.buffer_summary(corridors, infra, params["buffers_m"], crs, raster)
    access = core.venue_access(events, infra, corridors, network, fest)
    catch, catch_zones = core.catchments(events, infra, fest, raster)
    daily, overlap = core.temporal(events, cfg["festival"]["timezone"])
    density = core.h3_density(events, params["h3_resolution"])
    priced = events.dropna(subset=["price_min"]) if "price_min" in events else events.iloc[0:0]
    economic_file = inputs.get("economic") or ""

    fid = cfg["festival"]["id"]
    root = (
        data_dir
        / "processed"
        / "estimated"
        / normalize_country(cfg["festival"]["country_iso3"]).iso2.lower()
        / "festivals"
        / fid
    )
    stamp = datetime.now(UTC).strftime("%Y%m%dT%H%M%SZ")
    staging = root / f".{stamp}.partial"
    staging.mkdir(parents=True, exist_ok=True)
    try:
        layers = {
            "events": events.dropna(subset=["geometry"]),
            "closure_corridors": closure_lines,
            "routes": route_lines,
            "corridor_buffers": buffer_zones,
            "venue_catchments": catch_zones,
            "infrastructure": infra,
            "event_density_h3": density,
        }
        gpkg = staging / f"{fid}.gpkg"
        for name, frame in layers.items():
            frame = frame.copy()
            for column in frame.columns:
                if column != "geometry" and frame[column].dtype == object:
                    frame[column] = frame[column].map(lambda v: None if v is None else str(v))
            if len(frame):
                pyogrio.write_dataframe(frame, gpkg, layer=name)
                pyogrio.write_dataframe(
                    frame,
                    staging / f"{name}.geojson",
                    driver="GeoJSON",
                    layer_options={"RFC7946": "YES"},
                )
            else:
                (staging / f"{name}.geojson").write_text(
                    '{"type": "FeatureCollection", "features": []}\n', encoding="utf-8"
                )
        tables = {
            "corridor_buffer_summary": buffers,
            "venue_accessibility": access,
            "sponsor_activation_catchments": catch,
            "events_per_day": daily,
            "scheduling_overlap": overlap,
            "venue_utilization": core.utilization(events),
            "ticket_prices": pd.DataFrame(priced.drop(columns="geometry", errors="ignore")),
            "events_all": pd.DataFrame(events.drop(columns="geometry", errors="ignore")),
        }
        for name, frame in tables.items():
            for column in frame.columns:
                if column.startswith("commercial"):
                    frame[column] = frame[column].fillna(0).astype(int)
            if frame.columns.empty:
                frame = pd.DataFrame({"status": [NOT_AVAILABLE]})
            frame.to_csv(staging / f"{name}.csv", index=False)
        analysis = {
            "festival": cfg["festival"],
            "parameters": params,
            "generated_at": stamp,
            "data_kind": "estimated",
            "corridor_kind": corridor_kind,
            "counts": {
                "events": len(events),
                "mapped_events": int(events.geometry.notna().sum()),
                "closures": len(closures),
                "verified_routes": int(routes["route_id"].nunique()) if len(routes) else 0,
                "infrastructure": infra.groupby("group").size().to_dict(),
            },
            "status": {
                "routes": "available" if len(route_lines) else NOT_AVAILABLE,
                "ticket_price_geography": "available" if len(priced) else NOT_AVAILABLE,
                "economic_activity": "available" if economic_file else NOT_AVAILABLE,
                "attendance_crowds_spending": "never estimated",
            },
            "corridor_buffer_summary": buffers.to_dict("records"),
            "venue_accessibility": access.to_dict("records"),
            "scheduling_overlap": overlap.astype(str).to_dict("records"),
            "units": {
                "distances": "metres in projected_crs",
                "areas": "km2",
                "population": "WorldPop 2020 estimated residents",
            },
            "caveats": CAVEATS,
            "inputs": {k: str(v) for k, v in inputs.items()},
        }
        (staging / "analysis.json").write_text(json.dumps(analysis, indent=2, default=str) + "\n")
        (staging / "README.md").write_text(_report(analysis))
        shutil.copy(festival_path, staging / "festival.toml")
        final = root / stamp
        staging.rename(final)
    except BaseException:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    (root / "LATEST").write_text(final.name + "\n")
    return final


def _report(a: dict) -> str:
    lines = [
        f"# {a['festival']['name']}: spatial intelligence",
        "",
        f"Generated {a['generated_at']} · corridors: **{a['corridor_kind']}** · CRS "
        f"{a['festival']['projected_crs']}",
        "",
        "## Status",
        "",
    ]
    lines += [f"- {k}: {v}" for k, v in a["status"].items()]
    lines += [
        "",
        "## Counts",
        "",
        f"```\n{json.dumps(a['counts'], indent=2)}\n```",
        "",
        "## Caveats",
        "",
    ] + [f"- {c}" for c in a["caveats"]]
    return "\n".join(lines) + "\n"


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="islegrid-festival", description=__doc__)
    parser.add_argument("festival", type=Path, help="festival.toml")
    parser.add_argument("--data-dir", type=Path, default=Path("data"))
    args = parser.parse_args(argv)
    out = run(args.festival, args.data_dir)
    print(json.loads((out / "analysis.json").read_text())["counts"], "->", out)
    sys.exit(0)
