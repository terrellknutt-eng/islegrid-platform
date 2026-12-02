"""Load Jamaica inputs, run the analysis and write GeoJSON/JSON/CSV/GeoPackage/GeoTIFF outputs."""

from __future__ import annotations

import argparse
import hashlib
import json
import shutil
import sys
import tomllib
from datetime import UTC, date, datetime, timedelta, timezone
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import pyogrio
import rasterio
import shapely

from ..venues.load import approved_records
from . import INTELLIGENCE_VERSION
from .analysis import Inputs, Params, Results, run_analysis
from .events import EVENT_COLUMNS, read_events, write_event_template

WGS84 = "EPSG:4326"
DEFAULT_CONFIG = Path("pipelines/intelligence/jamaica.toml")
CAVEATS = [
    "Event metrics count verified event LISTINGS. A listing is not evidence of a crowd: nothing "
    "here measures attendance, ticket sales or foot traffic.",
    "Utilization is listing-based activity (days with a verified listing), not occupancy.",
    "Competition counts overlapping nearby listings; it does not estimate lost attendance.",
    "Population figures are WorldPop 2020 modelled estimates (estimated, not a census).",
    "Accessibility and catchments use straight-line distance in the projected CRS, not travel "
    "time; allocation to the nearest venue is a modelling assumption.",
    "Prices are listed prices in their own currency; no currency conversion is applied.",
    "Only human-approved or automatically verified (source-backed) venues are analysed; "
    "candidates are excluded.",
]


def load_params(path: Path) -> tuple[Params, dict]:
    with path.open("rb") as handle:
        config = tomllib.load(handle)
    p, c = config["parameters"], config["country"]
    params = Params(
        projected_crs=c["projected_crs"],
        timezone=c["timezone"],
        kde_bandwidth_m=float(p["kde_bandwidth_m"]),
        kde_cell_m=float(p["kde_cell_m"]),
        h3_resolution=int(p["h3_resolution"]),
        dbscan_eps_m=float(p["dbscan_eps_m"]),
        dbscan_min_samples=int(p["dbscan_min_samples"]),
        community_max_distance_m=float(p["community_max_distance_m"]),
        competition_radius_m=float(p["competition_radius_m"]),
        competition_window_hours=float(p["competition_window_hours"]),
        population_cell_m=float(p["population_cell_m"]),
        accessibility_thresholds_km=tuple(p["accessibility_thresholds_km"]),
        catchment_radii_km=tuple(p["catchment_radii_km"]),
        genre_clusters=int(p["genre_clusters"]),
        seasons={k: tuple(v) for k, v in config["seasons"].items()},
    )
    if params.kde_cell_m <= 0 or params.kde_bandwidth_m <= 0 or not 0 <= params.h3_resolution <= 15:
        raise ValueError("invalid KDE or H3 parameters")
    return params, config


def _latest(pattern: Path) -> Path:
    base, relative = pattern.parents[1], Path(*pattern.parts[-2:])
    matches = sorted(base.glob(str(relative)), key=lambda p: p.stat().st_mtime)
    if not matches:
        raise FileNotFoundError(f"missing input {pattern}; run the ingestion pipeline first")
    return matches[-1]


def aggregate_population(path: Path, cell_m: float) -> gpd.GeoDataFrame:
    """Sum WorldPop cells into ~cell_m blocks (centre points). Values stay estimated counts."""
    with rasterio.open(path) as src:
        data = src.read(1, masked=True).filled(0).astype("float64")
        pixel_m = abs(src.transform.a) * 111_320
        factor = max(1, int(round(cell_m / pixel_m)))
        h, w = (data.shape[0] // factor) * factor, (data.shape[1] // factor) * factor
        blocks = data[:h, :w].reshape(h // factor, factor, w // factor, factor).sum(axis=(1, 3))
        rows, cols = np.nonzero(blocks > 0)
        xs, ys = rasterio.transform.xy(
            src.transform, rows * factor + factor / 2 - 0.5, cols * factor + factor / 2 - 0.5
        )
    return gpd.GeoDataFrame(
        {"population": blocks[rows, cols]}, geometry=gpd.points_from_xy(xs, ys), crs=WGS84
    )


def load_jamaica_inputs(data_dir: Path, params: Params, events_path: Path | None, today: date):
    observed = data_dir / "processed" / "observed" / "jm"
    adm1 = _latest(observed / "jm-adm1-geoboundaries" / "*" / "jm-adm1-geoboundaries.gpkg")
    adm0 = _latest(observed / "jm-adm0-geoboundaries" / "*" / "jm-adm0-geoboundaries.gpkg")
    osm = _latest(observed / "jm-osm-geofabrik-pbf" / "*" / "jm-osm-geofabrik-pbf.gpkg")
    pop = _latest(
        data_dir
        / "processed"
        / "estimated"
        / "jm"
        / "jm-population-worldpop-2020"
        / "*"
        / "jm-population-worldpop-2020.tif"
    )
    parishes = pyogrio.read_dataframe(adm1)[["name", "iso_3166_2", "geometry"]]
    country = shapely.union_all(pyogrio.read_dataframe(adm0).geometry.values)
    places = pyogrio.read_dataframe(osm, layer="places", columns=["name", "place"])
    roads = pyogrio.read_dataframe(osm, layer="roads", columns=["highway"])
    pointer = observed / "venues" / "LATEST"
    venues = gpd.GeoDataFrame(
        columns=["venue_id", "name", "category", "geometry"], geometry="geometry", crs=WGS84
    )
    review_pointer = observed / "venue-review" / "LATEST"
    review_dir = (
        observed / "venue-review" / review_pointer.read_text().strip()
        if review_pointer.exists()
        else None
    )
    if review_dir is not None and (review_dir / "verified_venues.gpkg").exists():
        # Approved plus automatically verified (source-backed) venues from the latest review.
        accepted = pyogrio.read_dataframe(review_dir / "verified_venues.gpkg")
        venues = accepted.rename(columns={"candidate_id": "venue_id"})[
            ["venue_id", "name", "category", "source_refs", "verification_label", "geometry"]
        ]
    elif pointer.exists():
        build = observed / "venues" / pointer.read_text().strip()
        candidates = pyogrio.read_dataframe(build / "jamaica_venues.gpkg", layer="venue_candidates")
        verified = approved_records(candidates)
        venues = verified.rename(columns={"candidate_id": "venue_id"})[
            ["venue_id", "manual_record_id", "name", "category", "source_refs", "geometry"]
        ]
    refs = set(venues["venue_id"]) | set(venues.get("manual_record_id", pd.Series()).dropna())
    events, rejected, skipped = read_events(events_path, refs, today)
    if "manual_record_id" in venues:
        to_id = dict(zip(venues["manual_record_id"], venues["venue_id"], strict=True))
        events["venue_ref"] = events["venue_ref"].map(lambda r: to_id.get(r, r))
    sources = {"parishes": str(adm1), "country": str(adm0), "osm": str(osm), "population": str(pop)}
    inputs = Inputs(
        venues,
        events,
        parishes,
        country,
        places,
        roads,
        aggregate_population(pop, params.population_cell_m),
    )
    return inputs, rejected, skipped, sources


# Synthetic demonstration ---------------------------------------------------------------------

GENRES = ["dancehall", "reggae", "soca", "jazz", "gospel", "hip hop", "comedy", "afrobeats"]
CATEGORIES = ["nightclub", "bar", "pub", "event_venue", "music_venue", "theatre"]


def synthetic_demo(
    inputs: Inputs, directory: Path, seed: int = 7, venues_n: int = 80, events_n: int = 900
) -> tuple[Inputs, Path]:
    """Replace venues/events with clearly labeled invented records inside the real outline."""
    rng = np.random.default_rng(seed)
    country = inputs.country
    minx, miny, maxx, maxy = country.bounds
    centres = []
    while len(centres) < 6:
        p = shapely.Point(rng.uniform(minx, maxx), rng.uniform(miny, maxy))
        if country.contains(p):
            centres.append(p)
    points = []
    while len(points) < venues_n:
        if rng.random() < 0.7:
            c = centres[rng.integers(len(centres))]
            p = shapely.Point(c.x + rng.normal(0, 0.004), c.y + rng.normal(0, 0.004))
        else:
            p = shapely.Point(rng.uniform(minx, maxx), rng.uniform(miny, maxy))
        if country.contains(p):
            points.append(p)
    venues = gpd.GeoDataFrame(
        {
            "venue_id": [f"SYN-V{i:03d}" for i in range(venues_n)],
            "name": [f"Synthetic Venue {i:03d}" for i in range(venues_n)],
            "category": rng.choice(CATEGORIES, venues_n),
        },
        geometry=points,
        crs=WGS84,
    )
    weekday_weights = np.array([0.05, 0.06, 0.08, 0.12, 0.25, 0.3, 0.14])
    start = datetime(2025, 1, 1, tzinfo=UTC)
    rows = []
    for i in range(events_n):
        day = start + timedelta(days=int(rng.integers(0, 365)))
        target = rng.choice(7, p=weekday_weights)
        day += timedelta(days=int((target - day.weekday()) % 7))
        jamaica = timezone(timedelta(hours=-5))  # America/Jamaica has no daylight saving
        hour = int(rng.choice([19, 20, 21, 22, 23]))
        local_start = datetime(day.year, day.month, day.day, hour, tzinfo=jamaica)
        priced = rng.random() < 0.7
        low = float(rng.integers(5, 60) * 100)
        rows.append(
            {
                "event_id": f"SYN-E{i:04d}",
                "venue_ref": f"SYN-V{int(rng.integers(venues_n)):03d}",
                "name": f"Synthetic Event {i:04d}",
                "starts_at": local_start.isoformat(),
                "ends_at": (local_start + timedelta(hours=int(rng.integers(3, 7)))).isoformat(),
                "genres": ";".join(rng.choice(GENRES, int(rng.integers(1, 3)), replace=False)),
                "price_min": low if priced else "",
                "price_max": low * float(rng.choice([1, 1.5, 2])) if priced else "",
                "currency": "JMD" if priced else "",
                "price_source_url": "https://example.invalid/synthetic" if priced else "",
                "listing_url": "https://example.invalid/synthetic",
                "verification_status": "verified",
                "verified_by": "synthetic generator",
                "last_verified_on": "2025-12-31",
                "notes": "SYNTHETIC: invented for demonstration, not a real event",
            }
        )
    path = directory / "synthetic_events.csv"
    pd.DataFrame(rows, columns=EVENT_COLUMNS).to_csv(path, index=False)
    events, rejected, _ = read_events(path, set(venues["venue_id"]), date(2026, 11, 30))
    if rejected:
        raise ValueError(f"synthetic events failed validation: {rejected[:2]}")
    inputs.venues, inputs.events = venues, events
    return inputs, path


# Outputs ------------------------------------------------------------------------------------


def _csv_safe(frame: pd.DataFrame) -> pd.DataFrame:
    return pd.DataFrame(frame.drop(columns="geometry", errors="ignore"))


def write_outputs(results: Results, directory: Path, metadata: dict) -> None:
    gpkg = directory / "entertainment_intelligence.gpkg"
    venues = results.venues.drop(columns=["genre_list"], errors="ignore").assign(
        data_kind=metadata["data_kind"]
    )
    layers = {
        "venues": venues,
        "parishes": results.parishes.assign(data_kind=metadata["data_kind"]),
        "h3_cells": results.h3_cells.assign(data_kind=metadata["data_kind"]),
        "dbscan_clusters": results.clusters.assign(data_kind=metadata["data_kind"]),
    }
    for name, frame in layers.items():
        if len(frame):
            pyogrio.write_dataframe(frame, gpkg, layer=name)
            pyogrio.write_dataframe(
                frame,
                directory / f"{name}.geojson",
                driver="GeoJSON",
                layer_options={"RFC7946": "YES", "COORDINATE_PRECISION": "7"},
            )
        else:
            # Empty results (e.g. no DBSCAN clusters) still produce a valid, empty layer file.
            (directory / f"{name}.geojson").write_text(
                '{"type": "FeatureCollection", "features": []}\n', encoding="utf-8"
            )
        _csv_safe(frame).to_csv(directory / f"{name}.csv", index=False)
    tables = {
        "event_frequency_weekday": results.temporal["weekday"],
        "event_frequency_month": results.temporal["month"],
        "event_frequency_season": results.temporal["season"],
        "event_start_hour": results.temporal["start_hour"],
        "event_competition": results.competition,
        "listing_saturation_by_day_h3": results.saturation,
        "genre_clusters": results.genre_clusters,
        "ticket_price_by_parish": results.price_by_parish,
        "accessibility_by_parish": results.accessibility,
    }
    for name, frame in tables.items():
        frame.to_csv(directory / f"{name}.csv", index=False)
    kde = results.kde
    array = kde["array"]
    with rasterio.open(
        directory / "kernel_density.tif",
        "w",
        driver="GTiff",
        width=array.shape[2],
        height=array.shape[1],
        count=2,
        dtype="float32",
        crs=kde["crs"],
        transform=kde["transform"],
        nodata=np.nan,
        compress="deflate",
        tiled=True,
    ) as dst:
        dst.write(array)
        for band, description in enumerate(kde["bands"], start=1):
            dst.set_band_description(band, description)
        dst.update_tags(
            data_kind=metadata["data_kind"], units="per km2", note="Listing density, not attendance"
        )
    analysis = {
        **metadata,
        "summary": results.summary,
        "parish_distribution": _csv_safe(results.parishes).to_dict("records"),
        "event_frequency": {k: v.to_dict("records") for k, v in results.temporal.items()},
        "genre_clusters": results.genre_clusters.to_dict("records"),
        "ticket_price_by_parish": results.price_by_parish.to_dict("records"),
        "accessibility_by_parish": results.accessibility.to_dict("records"),
        "top_saturation": results.saturation.head(20).astype(str).to_dict("records"),
    }
    (directory / "analysis.json").write_text(
        json.dumps(analysis, indent=2, default=str) + "\n", encoding="utf-8"
    )
    (directory / "README.md").write_text(_report(results, metadata), encoding="utf-8")


def _report(results: Results, metadata: dict) -> str:
    s = results.summary
    access = s.get("accessibility") or {}
    lines = [
        f"# Entertainment spatial intelligence: Jamaica ({metadata['data_kind'].upper()})",
        "",
        *(
            [f"> **SYNTHETIC DEMONSTRATION.** {metadata['synthetic_note']}", ""]
            if metadata["data_kind"] == "synthetic"
            else []
        ),
        f"Generated {metadata['generated_at']} · engine {metadata['engine_version']} · "
        f"CRS for measurement {metadata['parameters']['projected_crs']}",
        "",
        "## Headline figures",
        "",
        f"- Venues analysed: {s['venues']}; verified event listings: {s['event_listings']}",
        f"- DBSCAN clusters: {s['dbscan_clusters']} "
        f"({s['dbscan_noise_venues']} venues unclustered)",
        f"- H3 cells (res {metadata['parameters']['h3_resolution']}) with venues: "
        f"{s['h3_cells_with_venues']}",
        f"- Peak KDE: {s['kde_peak_venue_density_per_km2']} venues/km², "
        f"{s['kde_peak_event_listing_density_per_km2']} listings/km²",
        f"- Median distance to nearest OSM road: {s['median_nearest_road_m']} m",
        f"- Population-weighted mean straight-line distance to a venue: "
        f"{access.get('population_weighted_mean_distance_km')} km",
        f"- Max overlapping nearby listings for one event: {s['max_competing_listings']}",
        "",
        "## Caveats",
        "",
        *[f"- {c}" for c in CAVEATS],
        "",
        "## Parameters and units",
        "",
        *[f"- `{k}`: {v}" for k, v in metadata["parameters"].items()],
        "",
    ]
    return "\n".join(lines)


def run(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(prog="islegrid-intelligence", description=__doc__)
    parser.add_argument("--config", type=Path, default=DEFAULT_CONFIG)
    parser.add_argument("--data-dir", type=Path, default=Path("data"))
    parser.add_argument("--events", type=Path, help="Verified events CSV")
    parser.add_argument(
        "--synthetic-demo",
        action="store_true",
        help="Use invented venues/events (labeled synthetic) to demo outputs",
    )
    parser.add_argument(
        "--event-template", action="store_true", help="Create an empty events CSV template and exit"
    )
    args = parser.parse_args(argv)
    default_events = args.data_dir / "raw" / "observed" / "jm" / "events" / "verified_events.csv"
    if args.event_template:
        state = "created" if write_event_template(default_events) else "exists (unchanged)"
        print(f"{default_events}: {state}")
        return 0
    params, config = load_params(args.config)
    today = datetime.now(UTC).date()
    inputs, rejected, skipped, sources = load_jamaica_inputs(
        args.data_dir, params, args.events or default_events, today
    )
    kind = "synthetic" if args.synthetic_demo else "estimated"
    root = (
        (
            args.data_dir / "synthetic"
            if args.synthetic_demo
            else args.data_dir / "processed" / "estimated"
        )
        / "jm"
        / "intelligence"
    )
    staging = root / f".run-{datetime.now(UTC):%Y%m%dT%H%M%S}.partial"
    staging.mkdir(parents=True, exist_ok=True)
    try:
        if args.synthetic_demo:
            inputs, events_path = synthetic_demo(inputs, staging)
            sources["events"] = str(events_path.name) + " (synthetic)"
        elif inputs.venues.empty:
            print(
                "No verified venues yet: add verified manual records and rebuild venues, or "
                "run with --synthetic-demo to preview outputs.",
                file=sys.stderr,
            )
        results = run_analysis(inputs, params)
        digest = hashlib.sha256(
            json.dumps(
                [sorted(inputs.venues["venue_id"]), sorted(inputs.events["event_id"]), config],
                default=str,
            ).encode()
        ).hexdigest()[:10]
        metadata = {
            "data_kind": kind,
            "synthetic_note": (
                "Venues and events are invented (seeded generator) and placed inside "
                "the real Jamaica outline; real parishes, roads, places and WorldPop estimates are "
                "used as context. Do not interpret any figure as real."
            )
            if args.synthetic_demo
            else None,
            "engine_version": INTELLIGENCE_VERSION,
            "generated_at": datetime.now(UTC).isoformat(),
            "parameters": {
                "projected_crs": params.projected_crs,
                "timezone": params.timezone,
                **config["parameters"],
                "seasons": config["seasons"],
            },
            "units": {
                "distances": "metres (_m) or kilometres (_km), projected CRS",
                "areas": "km²",
                "density": "per km² or per 10,000 estimated people",
                "kde": "Gaussian kernel, sigma=kde_bandwidth_m, per km²",
                "prices": "listed currency units, no conversion",
                "population": "WorldPop 2020 estimated people",
            },
            "caveats": CAVEATS,
            "inputs": sources,
            "events_rejected": [
                {"row": r.row, "id": r.event_id, "reasons": r.reasons} for r in rejected
            ],
            "events_skipped": skipped,
        }
        write_outputs(results, staging, metadata)
        final = root / f"{digest}-e{INTELLIGENCE_VERSION}"
        if final.exists():
            shutil.rmtree(final)
        staging.rename(final)
    except BaseException:
        shutil.rmtree(staging, ignore_errors=True)
        raise
    (root / "LATEST").write_text(final.name + "\n", encoding="utf-8")
    print(
        f"{kind}: {results.summary['venues']} venues, {results.summary['event_listings']} "
        f"listings -> {final}"
    )
    return 0


def main() -> None:
    sys.exit(run())
