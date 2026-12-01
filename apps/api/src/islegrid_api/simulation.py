"""Synthetic foot-traffic and mobility simulation API router.

Reads ONLY from `data/synthetic/simulations/`. Every served JSON document and
GeoJSON feature is verified to declare `data_kind == "SYNTHETIC"` (and
`synthetic == True`). Any non-synthetic file is refused. Nothing is loaded into
the database.
"""

import json
from pathlib import Path
from typing import Any, Literal

from fastapi import APIRouter, HTTPException
from fastapi.responses import FileResponse
from pydantic import BaseModel

SYNTHETIC_BANNER = "SYNTHETIC SIMULATION — not observed data. Counts are not real people."

ALLOWED_SIMULATION_DOWNLOADS: dict[str, tuple[str, str]] = {
    "summary.json": ("application/json", "Scenario parameters, QC checks & totals"),
    "timeseries.json": ("application/json", "Per-bin arrivals, gates, queues & parking"),
    "timeseries.csv": ("text/csv", "Per-bin simulation timeseries table"),
    "path_flows.geojson": ("application/geo+json", "Path edge traversals per bin"),
    "density_h3.geojson": ("application/geo+json", "H3 cell person-minutes per bin"),
    "gates.geojson": ("application/geo+json", "Gate locations, totals & max queues"),
    "route_progression.geojson": ("application/geo+json", "Parade band positions per bin"),
    "route_progression.csv": ("text/csv", "Parade band progression table"),
    "qc_report.html": ("text/html", "Self-contained HTML QC report"),
}


class SimulationRunSummary(BaseModel):
    id: str
    scenario_id: str
    scenario_name: str
    seed: int
    generated_at: str
    qc_passed: bool
    data_kind: Literal["SYNTHETIC"] = "SYNTHETIC"
    synthetic: Literal[True] = True


class SimulationDownloadArtifact(BaseModel):
    filename: str
    content_type: str
    description: str
    url: str


class SimulationRunResponse(BaseModel):
    run_id: str
    scenario_id: str
    banner: str = SYNTHETIC_BANNER
    data_kind: Literal["SYNTHETIC"] = "SYNTHETIC"
    synthetic: Literal[True] = True
    summary: dict[str, Any]
    timeseries: dict[str, Any]
    layers: dict[str, Any]
    downloads: list[SimulationDownloadArtifact]


def _simulations_root(repo_root: Path | None = None) -> Path:
    root = repo_root or Path(__file__).resolve().parents[4]
    return root / "data" / "synthetic" / "simulations"


def _assert_synthetic_json(payload: Any, filename: str) -> None:
    """Refuse any JSON payload that is not explicitly labelled SYNTHETIC."""
    if not isinstance(payload, dict):
        raise HTTPException(
            status_code=422,
            detail=f"Refused '{filename}': expected JSON object with data_kind='SYNTHETIC'",
        )
    if payload.get("data_kind") != "SYNTHETIC" or payload.get("synthetic") is not True:
        raise HTTPException(
            status_code=422,
            detail=f"Refused '{filename}': non-synthetic data_kind is not permitted on /simulation",
        )


def _assert_synthetic_geojson(payload: Any, filename: str) -> None:
    """Refuse any GeoJSON FeatureCollection containing a non-SYNTHETIC feature."""
    if not isinstance(payload, dict) or payload.get("type") != "FeatureCollection":
        raise HTTPException(
            status_code=422,
            detail=f"Refused '{filename}': expected GeoJSON FeatureCollection",
        )
    features = payload.get("features")
    if not isinstance(features, list):
        raise HTTPException(
            status_code=422,
            detail=f"Refused '{filename}': missing features list",
        )
    top_kind = payload.get("data_kind")
    if top_kind is not None and top_kind != "SYNTHETIC":
        raise HTTPException(
            status_code=422,
            detail=f"Refused '{filename}': top-level data_kind must be SYNTHETIC",
        )
    for feat in features:
        props = feat.get("properties") if isinstance(feat, dict) else None
        if (
            not isinstance(props, dict)
            or props.get("data_kind") != "SYNTHETIC"
            or props.get("synthetic") is not True
        ):
            raise HTTPException(
                status_code=422,
                detail=(
                    f"Refused '{filename}': every GeoJSON feature must declare "
                    "data_kind='SYNTHETIC' and synthetic=true"
                ),
            )


def _read_json(path: Path) -> Any:
    if not path.is_file():
        raise HTTPException(
            status_code=503,
            detail=f"Simulation output file missing: {path.name}",
        )
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except json.JSONDecodeError as exc:
        raise HTTPException(
            status_code=422,
            detail=f"Invalid JSON in simulation output '{path.name}'",
        ) from exc


def discover_simulation_runs(
    sim_root: Path | None = None,
) -> list[tuple[str, str, Path, dict[str, Any]]]:
    """Return `(run_id, scenario_id, run_dir, summary)` sorted newest first."""
    base = sim_root or _simulations_root()
    if not base.is_dir():
        return []

    found: list[tuple[str, str, Path, dict[str, Any]]] = []
    for scenario_dir in sorted(base.iterdir()):
        if not scenario_dir.is_dir():
            continue
        for run_dir in sorted(scenario_dir.iterdir()):
            if not run_dir.is_dir():
                continue
            summary_path = run_dir / "summary.json"
            if not summary_path.is_file():
                continue
            summary = _read_json(summary_path)
            _assert_synthetic_json(summary, "summary.json")
            found.append((run_dir.name, scenario_dir.name, run_dir, summary))

    found.sort(key=lambda item: str(item[3].get("generated_at", "")), reverse=True)
    return found


def _resolve_run(
    run_id: str,
    sim_root: Path | None = None,
) -> tuple[str, str, Path, dict[str, Any]]:
    """Validate `run_id` strictly against existing run directory names."""
    if not run_id or "/" in run_id or "\\" in run_id or ".." in run_id:
        raise HTTPException(status_code=400, detail="Invalid simulation run_id")
    runs = discover_simulation_runs(sim_root)
    if not runs:
        raise HTTPException(
            status_code=503,
            detail=(
                "No synthetic simulation runs found under data/synthetic/simulations/. "
                "Run `npm run simulate:demo` to generate a demo run."
            ),
        )
    for item in runs:
        if item[0] == run_id:
            return item
    raise HTTPException(status_code=404, detail=f"Simulation run '{run_id}' not found")


def _load_full_run(
    run_id: str,
    scenario_id: str,
    run_dir: Path,
    summary: dict[str, Any],
) -> SimulationRunResponse:
    _assert_synthetic_json(summary, "summary.json")
    timeseries = _read_json(run_dir / "timeseries.json")
    _assert_synthetic_json(timeseries, "timeseries.json")

    layer_files = {
        "path_flows": "path_flows.geojson",
        "density_h3": "density_h3.geojson",
        "gates": "gates.geojson",
        "route_progression": "route_progression.geojson",
    }
    layers: dict[str, Any] = {}
    for key, fname in layer_files.items():
        geo = _read_json(run_dir / fname)
        _assert_synthetic_geojson(geo, fname)
        layers[key] = geo

    downloads = [
        SimulationDownloadArtifact(
            filename=fname,
            content_type=ctype,
            description=desc,
            url=f"/simulation/runs/{run_id}/download/{fname}",
        )
        for fname, (ctype, desc) in ALLOWED_SIMULATION_DOWNLOADS.items()
        if (run_dir / fname).is_file()
    ]

    return SimulationRunResponse(
        run_id=run_id,
        scenario_id=scenario_id,
        banner=SYNTHETIC_BANNER,
        data_kind="SYNTHETIC",
        synthetic=True,
        summary=summary,
        timeseries=timeseries,
        layers=layers,
        downloads=downloads,
    )


def create_simulation_router() -> APIRouter:
    router = APIRouter(prefix="/simulation", tags=["simulation"])

    @router.get("/runs", response_model=list[SimulationRunSummary])
    def list_simulation_runs() -> list[SimulationRunSummary]:
        runs = discover_simulation_runs()
        if not runs:
            raise HTTPException(
                status_code=503,
                detail=(
                    "No synthetic simulation runs found under data/synthetic/simulations/. "
                    "Run `npm run simulate:demo` to generate a demo run."
                ),
            )
        out: list[SimulationRunSummary] = []
        for run_id, scenario_id, _run_dir, summary in runs:
            scenario = summary.get("scenario") or {}
            quality = summary.get("quality") or {}
            out.append(
                SimulationRunSummary(
                    id=run_id,
                    scenario_id=str(scenario.get("id", scenario_id)),
                    scenario_name=str(scenario.get("name", scenario_id)),
                    seed=int(scenario.get("seed", 0)),
                    generated_at=str(summary.get("generated_at", "")),
                    qc_passed=bool(quality.get("passed", False)),
                )
            )
        return out

    @router.get("/runs/latest", response_model=SimulationRunResponse)
    def get_latest_simulation_run() -> SimulationRunResponse:
        runs = discover_simulation_runs()
        if not runs:
            raise HTTPException(
                status_code=503,
                detail=(
                    "No synthetic simulation runs found under data/synthetic/simulations/. "
                    "Run `npm run simulate:demo` to generate a demo run."
                ),
            )
        run_id, scenario_id, run_dir, summary = runs[0]
        return _load_full_run(run_id, scenario_id, run_dir, summary)

    @router.get("/runs/{run_id}", response_model=SimulationRunResponse)
    def get_simulation_run(run_id: str) -> SimulationRunResponse:
        resolved_id, scenario_id, run_dir, summary = _resolve_run(run_id)
        return _load_full_run(resolved_id, scenario_id, run_dir, summary)

    @router.get("/runs/{run_id}/download/{filename}")
    def download_simulation_artifact(run_id: str, filename: str) -> FileResponse:
        if filename not in ALLOWED_SIMULATION_DOWNLOADS:
            raise HTTPException(status_code=404, detail="Download artifact is not permitted")
        _resolved_id, _scenario_id, run_dir, summary = _resolve_run(run_id)
        _assert_synthetic_json(summary, "summary.json")
        target = (run_dir / filename).resolve()
        if target.parent != run_dir.resolve() or not target.is_file():
            raise HTTPException(status_code=404, detail="Artifact not found in simulation run")
        if filename.endswith(".json"):
            _assert_synthetic_json(_read_json(target), filename)
        elif filename.endswith(".geojson"):
            _assert_synthetic_geojson(_read_json(target), filename)
        content_type, _ = ALLOWED_SIMULATION_DOWNLOADS[filename]
        return FileResponse(
            path=target,
            media_type=content_type,
            filename=f"islegrid-synthetic-{run_id}-{filename}",
        )

    return router
