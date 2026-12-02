"""Reusable Festival / Carnival spatial intelligence API router.

Reads verified festival pipeline outputs written by `islegrid-festival` under
`data/processed/estimated/<iso2>/festivals/<festival_id>/<timestamp>/` (or
synthetic festival runs if present). Preserves `not_available` statuses,
provenance classes (`observed`, `estimated`, `synthetic`), sources, dates,
and methodology without recreating geographic calculations in the frontend.
"""

import csv
import json
import re
from pathlib import Path
from typing import Annotated, Any, Literal

from fastapi import APIRouter, HTTPException, Query
from fastapi.responses import FileResponse
from pydantic import BaseModel

from islegrid_api.eligibility import is_eligible_run_analysis, resolve_data_root

DataKind = Literal["observed", "estimated", "synthetic"]

ALLOWED_FESTIVAL_DOWNLOADS: dict[str, tuple[str, str]] = {
    "analysis.json": ("application/json", "Full analysis summary, parameters, statuses & caveats"),
    "closure_corridors.geojson": (
        "application/geo+json",
        "Official road closure corridors (observed, not parade route)",
    ),
    "routes.geojson": ("application/geo+json", "Verified parade routes (empty when unpublished)"),
    "corridor_buffers.geojson": ("application/geo+json", "100/250/500 m corridor buffer polygons"),
    "corridor_buffer_summary.csv": ("text/csv", "Corridor buffer infrastructure & resident counts"),
    "venue_catchments.geojson": ("application/geo+json", "500/1000 m venue catchment polygons"),
    "events.geojson": ("application/geo+json", "Mapped sourced festival events"),
    "events_all.csv": ("text/csv", "All sourced events (mapped and unmapped) with source URLs"),
    "infrastructure.geojson": (
        "application/geo+json",
        "OSM commercial, parking, accommodation & transport features",
    ),
    "event_density_h3.geojson": ("application/geo+json", "H3 resolution-9 event density cells"),
    "venue_accessibility.csv": (
        "text/csv",
        "Straight-line & road-network distances to parking, transport & lodging",
    ),
    "sponsor_activation_catchments.csv": (
        "text/csv",
        "Commercial establishments & WorldPop residents near venues",
    ),
    "scheduling_overlap.csv": ("text/csv", "Same-date event scheduling overlap analysis"),
    "ticket_prices.csv": ("text/csv", "Sourced ticket prices with currency (empty if unpublished)"),
    "events_per_day.csv": ("text/csv", "Listed events per local date"),
    "venue_utilization.csv": ("text/csv", "Listed events per venue per year"),
}


class FestivalSummary(BaseModel):
    id: str
    name: str
    country_iso3: str
    year: int
    data_kind: DataKind
    generated_at: str
    run_id: str
    corridor_kind: str
    counts: dict[str, Any]
    status: dict[str, str]


class FestivalDownloadArtifact(BaseModel):
    filename: str
    content_type: str
    description: str
    url: str


class FestivalIntelligenceResponse(BaseModel):
    festival: dict[str, Any]
    run_id: str
    generated_at: str
    data_kind: DataKind
    corridor_kind: str
    available_years: list[int]
    available_seasons: list[dict[str, str]]
    selected_year: int | None
    selected_season: str
    parameters: dict[str, Any]
    units: dict[str, str]
    status: dict[str, str]
    counts: dict[str, Any]
    caveats: list[str]
    provenance_layers: list[dict[str, str]]
    methodology: list[dict[str, str]]
    downloads: list[FestivalDownloadArtifact]
    corridor_buffer_summary: list[dict[str, Any]]
    venue_accessibility: list[dict[str, Any]]
    sponsor_catchments: list[dict[str, Any]]
    events: list[dict[str, Any]]
    events_per_day: list[dict[str, Any]]
    scheduling_overlap: list[dict[str, Any]]
    ticket_prices: list[dict[str, Any]]
    venue_utilization: list[dict[str, Any]]
    layers: dict[str, Any]


def _repo_root() -> Path:
    return Path(__file__).resolve().parents[4]


def _is_eligible_festival_run(run_dir: Path) -> bool:
    analysis_path = run_dir / "analysis.json"
    if not analysis_path.is_file():
        return False
    try:
        analysis = json.loads(analysis_path.read_text(encoding="utf-8"))
    except (OSError, json.JSONDecodeError):
        return False
    return is_eligible_run_analysis(analysis).eligible


def _discover_festival_dirs(repo_root: Path | None = None) -> dict[str, tuple[Path, str]]:
    data_root = resolve_data_root(repo_root=repo_root)
    found: dict[str, tuple[Path, str]] = {}
    base = data_root / "processed" / "estimated"
    if not base.is_dir():
        return found
    for country_dir in sorted(base.iterdir()):
        fest_root = country_dir / "festivals"
        if not fest_root.is_dir():
            continue
        for fest_dir in sorted(fest_root.iterdir()):
            if not fest_dir.is_dir() or fest_dir.name in found:
                continue
            latest_file = fest_dir / "LATEST"
            run_dir: Path | None = None
            run_id = ""
            if latest_file.is_file():
                run_id = latest_file.read_text(encoding="utf-8").strip()
                candidate = fest_dir / run_id
                if _is_eligible_festival_run(candidate):
                    run_dir = candidate
            if run_dir is None:
                subdirs = sorted(
                    (p for p in fest_dir.iterdir() if p.is_dir() and _is_eligible_festival_run(p)),
                    reverse=True,
                )
                if subdirs:
                    run_dir = subdirs[0]
                    run_id = subdirs[0].name
            if run_dir is not None:
                found[fest_dir.name] = (run_dir, run_id)
    return found


def resolve_festival_run_dir(
    festival_id: str,
    repo_root: Path | None = None,
) -> tuple[Path, str]:
    """Return `(run_dir, run_id)` for a festival ID or raise HTTP 404."""
    found = _discover_festival_dirs(repo_root)
    if festival_id not in found:
        raise HTTPException(status_code=404, detail=f"Festival '{festival_id}' not found")
    return found[festival_id]


def _read_csv(path: Path) -> list[dict[str, str]]:
    if not path.is_file():
        return []
    with path.open("r", encoding="utf-8", newline="") as handle:
        return list(csv.DictReader(handle))


def _read_json(path: Path) -> Any:
    if not path.is_file():
        return {"type": "FeatureCollection", "features": []}
    return json.loads(path.read_text(encoding="utf-8"))


def _to_float(val: Any) -> float | None:
    try:
        if val is None or val == "":
            return None
        return round(float(val), 2)
    except (TypeError, ValueError):
        return None


def _to_int(val: Any) -> int:
    try:
        if val is None or val == "":
            return 0
        return int(float(val))
    except (TypeError, ValueError):
        return 0


def _event_year(starts_at: str) -> int | None:
    try:
        return int(starts_at[:4])
    except (TypeError, ValueError):
        return None


def _event_season(starts_at: str) -> str:
    try:
        month = int(starts_at[5:7])
    except (TypeError, ValueError):
        return "other"
    if month == 4:
        return "carnival_week"
    if month < 4:
        return "pre_season"
    return "post_season"


def _extract_year_from_id(festival_id: str, events: list[dict[str, str]]) -> int:
    for ev in events:
        yr = _event_year(ev.get("starts_at", ""))
        if yr:
            return yr
    for token in festival_id.split("-"):
        if token.isdigit() and len(token) == 4:
            return int(token)
    return 2026


def build_festival_payload(
    *,
    festival_id: str,
    run_dir: Path,
    run_id: str,
    year: int | None = None,
    season: str = "all",
) -> FestivalIntelligenceResponse:
    analysis = _read_json(run_dir / "analysis.json")
    events_raw = _read_csv(run_dir / "events_all.csv")
    events_per_day_raw = _read_csv(run_dir / "events_per_day.csv")
    overlap_raw = _read_csv(run_dir / "scheduling_overlap.csv")
    prices_raw = _read_csv(run_dir / "ticket_prices.csv")
    sponsor_raw = _read_csv(run_dir / "sponsor_activation_catchments.csv")
    util_raw = _read_csv(run_dir / "venue_utilization.csv")
    acc_raw = _read_csv(run_dir / "venue_accessibility.csv")

    available_years = sorted(
        {yr for ev in events_raw if (yr := _event_year(ev.get("starts_at", ""))) is not None}
    )
    if not available_years:
        available_years = [_extract_year_from_id(festival_id, events_raw)]

    selected_year = year if year in available_years else None
    valid_seasons = {"all", "pre_season", "carnival_week", "post_season"}
    selected_season = season if season in valid_seasons else "all"

    filtered_events: list[dict[str, Any]] = []
    allowed_event_ids: set[str] = set()
    for ev in events_raw:
        starts = ev.get("starts_at", "")
        ev_yr = _event_year(starts)
        ev_season = _event_season(starts)
        if selected_year is not None and ev_yr != selected_year:
            continue
        if selected_season != "all" and ev_season != selected_season:
            continue
        lon = _to_float(ev.get("longitude"))
        lat = _to_float(ev.get("latitude"))
        ev_id = ev.get("event_id", "")
        allowed_event_ids.add(ev_id)
        filtered_events.append(
            {
                "event_id": ev_id,
                "name": ev.get("name", ""),
                "event_type": ev.get("event_type", ""),
                "starts_at": starts,
                "ends_at": ev.get("ends_at") or None,
                "local_date": starts[:10] if len(starts) >= 10 else "",
                "season": ev_season,
                "venue_name": ev.get("venue_name") or "Unpublished / unmapped",
                "mapped": lon is not None and lat is not None,
                "longitude": lon,
                "latitude": lat,
                "location_source": ev.get("location_source") or "Not published",
                "price_min": _to_float(ev.get("price_min")),
                "price_max": _to_float(ev.get("price_max")),
                "currency": ev.get("currency") or None,
                "source_url": ev.get("source_url", ""),
                "notes": ev.get("notes", ""),
                "data_kind": "observed",
            }
        )

    events_per_day = [
        {"local_date": r.get("local_date", ""), "events": _to_int(r.get("events"))}
        for r in events_per_day_raw
        if (selected_year is None or r.get("local_date", "").startswith(str(selected_year)))
        and (selected_season == "all" or _event_season(r.get("local_date", "")) == selected_season)
    ]

    scheduling_overlap = [
        {
            "event_a": r.get("event_a", ""),
            "event_b": r.get("event_b", ""),
            "local_date": r.get("local_date", ""),
            "overlap": r.get("overlap", ""),
        }
        for r in overlap_raw
        if (not allowed_event_ids)
        or (r.get("event_a") in allowed_event_ids or r.get("event_b") in allowed_event_ids)
    ]

    ticket_prices = [
        {
            "event_id": r.get("event_id", ""),
            "name": r.get("name", ""),
            "venue_name": r.get("venue_name", ""),
            "price_min": _to_float(r.get("price_min")),
            "price_max": _to_float(r.get("price_max")),
            "currency": r.get("currency", ""),
            "price_source_url": r.get("price_source_url", ""),
        }
        for r in prices_raw
        if r.get("event_id") in allowed_event_ids or not allowed_event_ids
    ]

    sponsor_catchments = [
        {
            "venue_name": r.get("venue_name", ""),
            "radius_m": _to_int(r.get("radius_m")),
            "commercial_establishments": _to_int(r.get("commercial_establishments")),
            "population_estimate": round(float(r.get("population_estimate") or 0)),
            "bars": _to_int(r.get("commercial:amenity=bar")),
            "restaurants": _to_int(r.get("commercial:amenity=restaurant")),
            "fuel": _to_int(r.get("commercial:amenity=fuel")),
            "supermarkets": _to_int(r.get("commercial:shop=supermarket")),
            "convenience": _to_int(r.get("commercial:shop=convenience")),
            "alcohol_shops": _to_int(r.get("commercial:shop=alcohol")),
            "data_kind": "estimated",
        }
        for r in sponsor_raw
    ]

    venue_accessibility = [
        {
            "venue_name": r.get("venue_name", ""),
            "location_source": r.get("location_source", ""),
            "nearest_parking_euclidean_m": _to_float(r.get("nearest_parking_euclidean_m")),
            "nearest_parking_network_m": _to_float(r.get("nearest_parking_network_m")),
            "parking_within_2000m_euclidean": _to_int(r.get("parking_within_2000m_euclidean")),
            "nearest_transport_euclidean_m": _to_float(r.get("nearest_transport_euclidean_m")),
            "nearest_transport_network_m": _to_float(r.get("nearest_transport_network_m")),
            "transport_within_2000m_euclidean": _to_int(r.get("transport_within_2000m_euclidean")),
            "nearest_accommodation_euclidean_m": _to_float(
                r.get("nearest_accommodation_euclidean_m")
            ),
            "nearest_accommodation_network_m": _to_float(r.get("nearest_accommodation_network_m")),
            "accommodation_within_2000m_euclidean": _to_int(
                r.get("accommodation_within_2000m_euclidean")
            ),
            "nearest_corridor_euclidean_m": _to_float(r.get("nearest_corridor_euclidean_m")),
            "data_kind": "estimated",
        }
        for r in acc_raw
    ]

    venue_utilization = [
        {
            "venue_name": r.get("venue_name", ""),
            "year": _to_int(r.get("year")),
            "listed_events": _to_int(r.get("listed_events")),
        }
        for r in util_raw
        if selected_year is None or _to_int(r.get("year")) == selected_year
    ]

    # Filter mapped events GeoJSON by active season/year selection.
    events_geo = _read_json(run_dir / "events.geojson")
    filtered_events_geo = {
        "type": "FeatureCollection",
        "features": [
            f
            for f in events_geo.get("features", [])
            if (f.get("properties") or {}).get("event_id") in allowed_event_ids
        ],
    }

    provenance_layers = [
        {
            "layer": "Official Road Closures & Sourced Events",
            "data_kind": "observed",
            "source": "Jamaica Constabulary Force (JCF) advisory & Jamaica Observer press reports",
            "date": "2026-04 to 2026-07 (researched 2026-12-01)",
            "notes": "Unmapped events (e.g. J'ouvert without published location) are never placed.",
        },
        {
            "layer": "Commercial, Parking, Accommodation & Transport Features",
            "data_kind": "observed",
            "source": "OpenStreetMap (Geofabrik Jamaica extract, ODbL 1.0)",
            "date": "2026-11-30 extract",
            "notes": "OSM crowd-mapped infrastructure; may be incomplete.",
        },
        {
            "layer": "Corridor Buffers, Catchments, Accessibility & Resident Reach",
            "data_kind": "estimated",
            "source": "ISLE GRID festival spatial engine (EPSG:3448) + WorldPop 2020 (~1 km)",
            "date": str(analysis.get("generated_at", "")),
            "notes": "Potential reach and modelled network/straight-line distances — not visitors.",
        },
        {
            "layer": "Synthetic Records in This Run",
            "data_kind": "synthetic",
            "source": "None — verified sourced run (0 synthetic records)",
            "date": str(analysis.get("generated_at", "")),
            "notes": "Unavailable inputs (routes, prices, spending) stay empty and not_available.",
        },
    ]

    crs_label = analysis.get("festival", {}).get("projected_crs", "EPSG:3448")
    methodology = [
        {
            "topic": "Projection & Spatial Buffers",
            "detail": (
                f"All distances and areas are computed in {crs_label}. "
                "Closure corridors are buffered at 100 m, 250 m, and 500 m; "
                "venue catchments at 500 m and 1000 m."
            ),
        },
        {
            "topic": "Road Closures vs. Parade Routes",
            "detail": (
                "Official closures are drawn on OSM streets of the same name "
                "(clipped between cross streets when published). They are never "
                "relabelled as a turn-by-turn parade route."
            ),
        },
        {
            "topic": "Accessibility (Euclidean vs. Network)",
            "detail": (
                "Straight-line (_euclidean_m) and OSM road-graph shortest-path "
                "(_network_m) distances are reported separately. Network paths "
                "ignore one-way rules and closures and are not travel time."
            ),
        },
        {
            "topic": "Sponsorship Opportunity Indicators",
            "detail": (
                "Counts OSM commercial establishments and WorldPop 2020 estimated "
                "residents within 500 m and 1000 m of mapped venues and along "
                "closure corridors — potential reach only, never sales or foot traffic."
            ),
        },
    ]

    downloads = [
        FestivalDownloadArtifact(
            filename=fname,
            content_type=ctype,
            description=desc,
            url=f"/intelligence/festivals/{festival_id}/download/{fname}",
        )
        for fname, (ctype, desc) in ALLOWED_FESTIVAL_DOWNLOADS.items()
        if (run_dir / fname).is_file()
    ]

    return FestivalIntelligenceResponse(
        festival=analysis.get("festival", {"id": festival_id, "name": festival_id}),
        run_id=run_id,
        generated_at=str(analysis.get("generated_at", "")),
        data_kind=analysis.get("data_kind", "estimated"),
        corridor_kind=str(analysis.get("corridor_kind", "official_closures")),
        available_years=available_years,
        available_seasons=[
            {"id": "all", "label": "All season"},
            {"id": "carnival_week", "label": "Carnival Week (Apr)"},
            {"id": "post_season", "label": "Post-Season (May–Dec)"},
        ],
        selected_year=selected_year,
        selected_season=selected_season,
        parameters=analysis.get("parameters", {}),
        units=analysis.get("units", {}),
        status=analysis.get("status", {}),
        counts=analysis.get("counts", {}),
        caveats=analysis.get("caveats", []),
        provenance_layers=provenance_layers,
        methodology=methodology,
        downloads=downloads,
        corridor_buffer_summary=analysis.get("corridor_buffer_summary", []),
        venue_accessibility=venue_accessibility,
        sponsor_catchments=sponsor_catchments,
        events=filtered_events,
        events_per_day=events_per_day,
        scheduling_overlap=scheduling_overlap,
        ticket_prices=ticket_prices,
        venue_utilization=venue_utilization,
        layers={
            "closure_corridors": _read_json(run_dir / "closure_corridors.geojson"),
            "routes": _read_json(run_dir / "routes.geojson"),
            "corridor_buffers": _read_json(run_dir / "corridor_buffers.geojson"),
            "venue_catchments": _read_json(run_dir / "venue_catchments.geojson"),
            "events": filtered_events_geo,
            "infrastructure": _read_json(run_dir / "infrastructure.geojson"),
            "event_density_h3": _read_json(run_dir / "event_density_h3.geojson"),
        },
    )


def create_festivals_router() -> APIRouter:
    router = APIRouter(prefix="/intelligence/festivals", tags=["festivals"])

    @router.get("", response_model=list[FestivalSummary])
    def list_festivals() -> list[FestivalSummary]:
        found = _discover_festival_dirs()
        summaries: list[FestivalSummary] = []
        for fest_id, (run_dir, run_id) in found.items():
            analysis = _read_json(run_dir / "analysis.json")
            events = _read_csv(run_dir / "events_all.csv")
            fest = analysis.get("festival", {})
            summaries.append(
                FestivalSummary(
                    id=str(fest.get("id", fest_id)),
                    name=str(fest.get("name", fest_id)),
                    country_iso3=str(fest.get("country_iso3", "JAM")),
                    year=_extract_year_from_id(fest_id, events),
                    data_kind=analysis.get("data_kind", "estimated"),
                    generated_at=str(analysis.get("generated_at", "")),
                    run_id=run_id,
                    corridor_kind=str(analysis.get("corridor_kind", "official_closures")),
                    counts=analysis.get("counts", {}),
                    status=analysis.get("status", {}),
                )
            )
        return summaries

    @router.get("/{festival_id}", response_model=FestivalIntelligenceResponse)
    def get_festival(
        festival_id: str,
        year: Annotated[int | None, Query()] = None,
        season: Annotated[str, Query()] = "all",
    ) -> FestivalIntelligenceResponse:
        found = _discover_festival_dirs()
        if festival_id not in found:
            raise HTTPException(status_code=404, detail=f"Festival '{festival_id}' not found")
        run_dir, run_id = found[festival_id]
        return build_festival_payload(
            festival_id=festival_id,
            run_dir=run_dir,
            run_id=run_id,
            year=year,
            season=season,
        )

    @router.get("/{festival_id}/projection")
    def get_festival_projection(festival_id: str) -> dict[str, Any]:
        """Labeled ESTIMATED calendar projection (never sourced records, never attendance)."""
        if not re.fullmatch(r"[a-z0-9-]{1,80}", festival_id):
            raise HTTPException(status_code=404, detail="Projection not found")
        base = resolve_data_root() / "processed" / "estimated"
        for fest_root in sorted(base.glob("*/festivals")):
            proj_dir = fest_root / f"{festival_id}-projection"
            latest = proj_dir / "LATEST"
            if not latest.is_file():
                continue
            run_dir = proj_dir / latest.read_text(encoding="utf-8").strip()
            summary_path = run_dir / "projection.json"
            if not summary_path.is_file():
                continue
            summary = json.loads(summary_path.read_text(encoding="utf-8"))
            if summary.get("data_kind") != "estimated" or summary.get("status") != "projection":
                break
            return {
                **summary,
                "projected_events": _read_csv(run_dir / "projected_events.csv"),
                "confirmed_events": _read_csv(run_dir / "confirmed_events.csv"),
            }
        raise HTTPException(status_code=404, detail="Projection not found")

    @router.get("/{festival_id}/download/{filename}")
    def download_festival_artifact(festival_id: str, filename: str) -> FileResponse:
        if filename not in ALLOWED_FESTIVAL_DOWNLOADS:
            raise HTTPException(status_code=404, detail="Download artifact is not permitted")
        found = _discover_festival_dirs()
        if festival_id not in found:
            raise HTTPException(status_code=404, detail=f"Festival '{festival_id}' not found")
        run_dir, _ = found[festival_id]
        target = (run_dir / filename).resolve()
        if target.parent != run_dir.resolve() or not target.is_file():
            raise HTTPException(status_code=404, detail="Artifact not found in festival run")
        content_type, _ = ALLOWED_FESTIVAL_DOWNLOADS[filename]
        return FileResponse(
            path=target,
            media_type=content_type,
            filename=f"islegrid-{festival_id}-{filename}",
        )

    return router
