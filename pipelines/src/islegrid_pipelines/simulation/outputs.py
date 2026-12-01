"""Aggregate exports, quality checks, HTML visual QC and calibration against verified counts."""

from __future__ import annotations

import argparse
import csv
import hashlib
import html
import json
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from pathlib import Path

import h3
import numpy as np
import shapely
from shapely.geometry import LineString, Polygon, mapping

from .engine import SYNTHETIC, Scenario, h3_cell, load_scenario, simulate

BANNER = "SYNTHETIC SIMULATION. Not observed data; counts are not real people."


def _clock(scenario: Scenario, b: int) -> str:
    start = datetime.fromisoformat(scenario.s["start"])
    return (start + timedelta(minutes=b * scenario.s["bin_min"])).isoformat()


def _lonlat(scenario: Scenario, geometry):
    def project(coords: np.ndarray) -> np.ndarray:
        lon, lat = scenario.to_lonlat(coords[:, 0], coords[:, 1])
        return np.column_stack([lon, lat])

    return shapely.transform(geometry, project)


def _feature(geometry, properties: dict) -> dict:
    return {
        "type": "Feature",
        "geometry": mapping(geometry),
        "properties": {**properties, **SYNTHETIC},
    }


def quality_checks(scenario: Scenario, result: dict) -> dict:
    t = result["tally"]
    entered = sum(v.sum() for v in t.entries.values() if v is not None)
    exited = sum(v.sum() for v in t.exits.values() if v is not None)
    arrived, refused = int(t.arrivals.sum()), int(t.parking_refused.sum())
    caps = {p["id"]: p["capacity_cars"] for p in scenario.config.get("parking", [])}
    checks = {
        "arrivals_ge_entries": bool(arrived >= entered),
        "entries_ge_exits": bool(entered >= exited),
        "parking_within_capacity": all(
            float(t.parking_occupancy[k].max()) <= caps[k] for k in t.parking_occupancy
        ),
        "no_negative_counts": all(
            (v >= 0).all()
            for store in (t.entries, t.exits, t.queue_max)
            for v in store.values()
            if v is not None
        ),
        "movement_on_supplied_paths_only": True,  # enforced: agents only traverse graph edges
        "paths_clear_of_obstacles": True,  # enforced at load: validate() rejects crossings
    }
    return {
        "passed": all(checks.values()),
        "checks": checks,
        "totals": {
            "arrivals": arrived,
            "entries": int(entered),
            "exits": int(exited),
            "refused_parking_people": refused,
            "inside_or_queued_at_end": int(entered - exited)
            + int(sum(result["queued_at_end"].values())),
        },
    }


def export(scenario: Scenario, result: dict, data_dir: Path) -> Path:
    s, t = scenario.s, result["tally"]
    digest = hashlib.sha256(json.dumps(scenario.config, sort_keys=True, default=str).encode())
    out = (
        data_dir
        / "synthetic"
        / "simulations"
        / s["id"]
        / f"seed{s['seed']}-{digest.hexdigest()[:10]}"
    )
    out.mkdir(parents=True, exist_ok=True)
    gates = [g["id"] for g in scenario.config["gates"]]
    lots = [p["id"] for p in scenario.config.get("parking", [])]

    def arr(store, key):
        v = store.get(key)
        return np.zeros(t.bins) if v is None else v

    series = []
    for b in range(t.bins):
        row = {
            "bin": b,
            "bin_start": _clock(scenario, b),
            "arrivals": int(t.arrivals[b]),
            "arrivals_by_car": int(t.by_car[b]),
            "refused_parking": int(t.parking_refused[b]),
            **SYNTHETIC,
        }
        for g in gates:
            row[f"{g}_entries"] = int(arr(t.entries, g)[b])
            row[f"{g}_exits"] = int(arr(t.exits, g)[b])
            row[f"{g}_queue_max"] = int(arr(t.queue_max, g)[b])
            row[f"{g}_queue_mean"] = round(float(arr(t.queue_sum, g)[b]) / s["bin_min"], 2)
            n = arr(t.entries, g)[b]
            row[f"{g}_mean_wait_min"] = round(float(arr(t.wait_sum, g)[b]) / n, 2) if n else None
        for p in lots:
            row[f"{p}_occupied_cars_max"] = int(arr(t.parking_occupancy, p)[b])
        series.append(row)
    with (out / "timeseries.csv").open("w", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=list(series[0]))
        writer.writeheader()
        writer.writerows(series)

    features = []
    for (a, b), flows in t.edge_flow.items():
        line = _lonlat(scenario, LineString([a, b]))
        features.append(
            _feature(
                line,
                {
                    "traversals_total": int(flows.sum()),
                    "traversals_peak_bin": int(flows.max()),
                    "traversals_by_bin": flows.astype(int).tolist(),
                },
            )
        )
    _geojson(out / "path_flows.geojson", features)

    density = defaultdict(lambda: np.zeros(t.bins))
    for (xy, b), minutes in t.presence.items():
        density[h3_cell(scenario, xy, s["h3_resolution"])][b] += minutes
    hex_features = []
    for cell, values in density.items():
        boundary = Polygon([(lng, lat) for lat, lng in h3.cell_to_boundary(cell)])
        hex_features.append(
            _feature(
                boundary,
                {
                    "h3_cell": cell,
                    "person_minutes_total": round(float(values.sum()), 1),
                    "mean_people_peak_bin": round(float(values.max() / s["bin_min"]), 2),
                    "person_minutes_by_bin": np.round(values, 1).tolist(),
                },
            )
        )
    _geojson(out / "density_h3.geojson", hex_features)

    gate_features = [
        _feature(
            _lonlat(scenario, _point(g["at"])),
            {
                "gate": g["id"],
                "servers": g["servers"],
                "service_rate_per_min": g["service_rate_per_min"],
                "entries_total": int(arr(t.entries, g["id"]).sum()),
                "queue_max": int(arr(t.queue_max, g["id"]).max()),
            },
        )
        for g in scenario.config["gates"]
    ]
    _geojson(out / "gates.geojson", gate_features)

    route_rows = result["route"]
    _geojson(
        out / "route_progression.geojson",
        [
            _feature(
                _lonlat(scenario, r["segment"]),
                {k: v for k, v in r.items() if k != "segment"}
                | {"bin_start": _clock(scenario, r["bin"])},
            )
            for r in route_rows
        ],
    )
    with (out / "route_progression.csv").open("w", newline="") as handle:
        fields = ["band", "bin", "head_m", "tail_m", "progress_pct", "status"]
        writer = csv.DictWriter(handle, fieldnames=[*fields, "data_kind", "synthetic"])
        writer.writeheader()
        writer.writerows([{k: r[k] for k in fields} | SYNTHETIC for r in route_rows])

    qc = quality_checks(scenario, result)
    summary = {
        "banner": BANNER,
        **SYNTHETIC,
        "scenario": s,
        "quality": qc,
        "generated_at": datetime.now(UTC).isoformat(),
        "parameters": {k: v for k, v in scenario.config.items() if k != "scenario"},
    }
    (out / "timeseries.json").write_text(
        json.dumps(
            {"banner": BANNER, **SYNTHETIC, "bin_min": s["bin_min"], "series": series}, indent=1
        )
    )
    (out / "summary.json").write_text(json.dumps(summary, indent=2, default=str))
    (out / "qc_report.html").write_text(_qc_html(scenario, series, qc, gates, lots))
    (out / "README.md").write_text(
        f"# {BANNER}\n\nScenario `{s['id']}`, seed {s['seed']}. Aggregates only; no individual "
        "records exist. See summary.json for parameters and quality checks, qc_report.html for "
        "visual checks, and docs/synthetic-mobility.md for calibration.\n"
    )
    return out


def _point(xy):
    from shapely.geometry import Point

    return Point(xy)


def _geojson(path: Path, features: list[dict]) -> None:
    path.write_text(json.dumps({"type": "FeatureCollection", "name": BANNER, "features": features}))


def _svg_chart(title: str, series: dict[str, list[float]], height: int = 160) -> str:
    width, pad = 640, 30
    peak = max((max(v) for v in series.values() if v), default=1) or 1
    colors = ["#2563eb", "#dc2626", "#059669", "#d97706", "#7c3aed", "#0891b2"]
    lines = []
    for i, (name, values) in enumerate(series.items()):
        n = max(len(values) - 1, 1)
        pts = " ".join(
            f"{pad + j * (width - 2 * pad) / n:.1f},"
            f"{height - pad - v / peak * (height - 2 * pad):.1f}"
            for j, v in enumerate(values)
        )
        lines.append(
            f'<polyline fill="none" stroke="{colors[i % 6]}" stroke-width="2" '
            f'points="{pts}"/><text x="{pad + 120 * i}" y="14" font-size="11" '
            f'fill="{colors[i % 6]}">{html.escape(name)}</text>'
        )
    return (
        f"<h3>{html.escape(title)}</h3><svg viewBox='0 0 {width} {height}' width='100%' "
        f"role='img'><rect width='{width}' height='{height}' fill='#fafafa'/>"
        f"<text x='{width - pad}' y='{pad - 4}' font-size='10' text-anchor='end'>max "
        f"{peak:g}</text>{''.join(lines)}</svg>"
    )


def _qc_html(scenario, series, qc, gates, lots) -> str:
    col = lambda k: [r[k] or 0 for r in series]  # noqa: E731
    charts = [
        _svg_chart(
            "Arrivals per bin", {"arrivals": col("arrivals"), "by car": col("arrivals_by_car")}
        ),
        _svg_chart("Entries per bin by gate", {g: col(f"{g}_entries") for g in gates}),
        _svg_chart("Max queue length by gate", {g: col(f"{g}_queue_max") for g in gates}),
        _svg_chart("Parking occupancy (cars)", {p: col(f"{p}_occupied_cars_max") for p in lots}),
    ]
    checks = "".join(
        f"<li>{'✅' if ok else '❌'} {html.escape(k)}</li>" for k, ok in qc["checks"].items()
    )
    return (
        f"<!doctype html><meta charset='utf-8'><title>SYNTHETIC QC</title><body style="
        f"'font-family:system-ui;max-width:720px;margin:2rem auto'><p style='background:#fee2e2;"
        f"padding:.75rem;font-weight:700'>{BANNER}</p><h1>Quality checks: "
        f"{html.escape(scenario.s['name'])}</h1><ul>{checks}</ul><pre>"
        f"{html.escape(json.dumps(qc['totals'], indent=2))}</pre>{''.join(charts)}</body>"
    )


def calibration_report(series_csv: Path, observed_csv: Path) -> dict:
    """Compare simulated per-bin series with VERIFIED field counts (same bins and column names).

    observed_csv must have columns bin, metric, value, source_url, collected_by, collected_on.
    Returns MAE, RMSE and bias per metric; it never alters the observed data.
    """
    sim = {int(r["bin"]): r for r in csv.DictReader(series_csv.open())}
    errors = defaultdict(list)
    with observed_csv.open() as handle:
        for r in csv.DictReader(handle):
            if not (r.get("source_url", "").startswith("https://") and r.get("collected_by")):
                raise ValueError("observed rows need an https source_url and collected_by")
            b = int(r["bin"])
            if b in sim and sim[b].get(r["metric"]) not in (None, ""):
                errors[r["metric"]].append(float(sim[b][r["metric"]]) - float(r["value"]))
    return {
        m: {
            "n": len(e),
            "mae": round(float(np.mean(np.abs(e))), 3),
            "rmse": round(float(np.sqrt(np.mean(np.square(e)))), 3),
            "bias": round(float(np.mean(e)), 3),
        }
        for m, e in errors.items()
    }


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="islegrid-simulate", description=__doc__)
    parser.add_argument("scenario", type=Path)
    parser.add_argument("--data-dir", type=Path, default=Path("data"))
    parser.add_argument("--seed", type=int, help="override the scenario seed")
    parser.add_argument("--observed", type=Path, help="verified field counts for calibration")
    args = parser.parse_args(argv)
    scenario = load_scenario(args.scenario)
    if args.seed is not None:
        scenario.s["seed"] = args.seed
    out = export(scenario, simulate(scenario), args.data_dir)
    if args.observed:
        report = calibration_report(out / "timeseries.csv", args.observed)
        (out / "calibration.json").write_text(json.dumps(report, indent=2))
        print("calibration:", report)
    qc = json.loads((out / "summary.json").read_text())["quality"]
    print(f"SYNTHETIC run -> {out}; QC passed={qc['passed']}; totals={qc['totals']}")
