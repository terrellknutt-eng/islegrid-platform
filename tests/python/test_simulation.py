"""SYNTHETIC mobility simulation tests (invented scenario only)."""

from __future__ import annotations

import copy
import csv
import json
from pathlib import Path

import numpy as np
import pytest
from islegrid_pipelines.simulation.engine import (
    Scenario,
    ScenarioError,
    arrival_times,
    build_network,
    load_scenario,
    simulate,
    validate,
)
from islegrid_pipelines.simulation.outputs import calibration_report, export, quality_checks

ROOT = Path(__file__).resolve().parents[2]
DEMO = ROOT / "pipelines/simulation/scenarios/demo_festival.toml"


@pytest.fixture
def scenario() -> Scenario:
    base = load_scenario(DEMO)
    config = copy.deepcopy(base.config)
    config["scenario"]["duration_min"] = 240
    for window in config["arrivals"]["schedule"]:
        window["rate_per_min"] = min(window["rate_per_min"], 10)
    return Scenario(config)


def variant(scenario: Scenario, edit) -> Scenario:
    config = copy.deepcopy(scenario.config)
    edit(config)
    return Scenario(config)


def test_same_seed_reproduces_and_other_seed_differs(scenario) -> None:
    a = simulate(scenario)["tally"]
    b = simulate(scenario)["tally"]
    c = simulate(scenario, seed=1)["tally"]
    assert np.array_equal(a.arrivals, b.arrivals)
    assert not np.array_equal(a.arrivals, c.arrivals)


def test_paths_through_buildings_or_water_are_rejected(scenario) -> None:
    bad = variant(
        scenario, lambda c: c["paths"].append({"id": "shortcut", "coords": [[200, -10], [260, 60]]})
    )  # through building-1
    with pytest.raises(ScenarioError, match="building"):
        validate(bad)
    wet = variant(
        scenario, lambda c: c["paths"].append({"id": "swim", "coords": [[310, -80], [410, -80]]})
    )  # through the pond
    with pytest.raises(ScenarioError, match="water"):
        validate(wet)


def test_gates_must_be_reachable_on_paths(scenario) -> None:
    island = variant(
        scenario,
        lambda c: c["gates"].append(
            {"id": "gate-x", "at": [900, 900], "servers": 1, "service_rate_per_min": 1}
        ),
    )
    with pytest.raises(ScenarioError, match="not on a walkable path"):
        build_network(island)


def test_arrivals_follow_the_configured_schedule() -> None:
    rng = np.random.default_rng(0)
    schedule = [
        {"from_min": 0, "to_min": 100, "rate_per_min": 5},
        {"from_min": 100, "to_min": 200, "rate_per_min": 20},
    ]
    times = arrival_times(schedule, 200, rng)
    early, late = (times < 100).sum(), (times >= 100).sum()
    assert 400 < early < 600 and 1800 < late < 2200
    assert arrival_times([{"from_min": 0, "to_min": 10, "rate_per_min": 0}], 10, rng).size == 0


def test_capacity_and_conservation_hold(scenario) -> None:
    tight = variant(scenario, lambda c: [p.update(capacity_cars=5) for p in c["parking"]])
    result = simulate(tight)
    qc = quality_checks(tight, result)
    assert qc["passed"], qc
    assert all(v.max() <= 5 for v in result["tally"].parking_occupancy.values())
    assert qc["totals"]["refused_parking_people"] > 0


def test_slower_gates_build_longer_queues(scenario) -> None:
    slow = variant(
        scenario, lambda c: [g.update(servers=1, service_rate_per_min=2) for g in c["gates"]]
    )
    fast_q = max(v.max() for v in simulate(scenario)["tally"].queue_max.values())
    slow_q = max(v.max() for v in simulate(slow)["tally"].queue_max.values())
    assert slow_q > fast_q


def test_route_progression_is_monotonic(scenario) -> None:
    rows = [r for r in simulate(scenario)["route"] if r["band"] == "band-1"]
    heads = [r["head_m"] for r in rows]
    assert heads == sorted(heads) and rows[0]["status"] in {"not_started", "moving"}
    assert all(0 <= r["tail_m"] <= r["head_m"] for r in rows)


def test_exports_are_aggregated_and_labelled_synthetic(scenario, tmp_path) -> None:
    out = export(scenario, simulate(scenario), tmp_path)
    assert out.is_relative_to(tmp_path / "synthetic")
    for name in ("path_flows", "density_h3", "gates", "route_progression"):
        data = json.loads((out / f"{name}.geojson").read_text())
        assert data["features"] and "SYNTHETIC" in data["name"]
        for feature in data["features"]:
            props = feature["properties"]
            assert props["data_kind"] == "SYNTHETIC" and props["synthetic"] is True
            assert not {"person_id", "agent_id", "device_id", "name"} & set(props)
    rows = list(csv.DictReader((out / "timeseries.csv").open()))
    assert {r["data_kind"] for r in rows} == {"SYNTHETIC"}
    series = json.loads((out / "timeseries.json").read_text())
    assert series["synthetic"] is True and "not real people" in series["banner"]
    assert "SYNTHETIC SIMULATION" in (out / "qc_report.html").read_text()


def test_calibration_uses_only_sourced_observations(scenario, tmp_path) -> None:
    out = export(scenario, simulate(scenario), tmp_path)
    observed = tmp_path / "observed.csv"
    observed.write_text(
        "bin,metric,value,source_url,collected_by,collected_on\n"
        "0,gate-a_entries,50,https://example.invalid/count,field team,2026-04-12\n"
        "1,gate-a_entries,60,https://example.invalid/count,field team,2026-04-12\n"
    )
    report = calibration_report(out / "timeseries.csv", observed)
    assert report["gate-a_entries"]["n"] == 2 and report["gate-a_entries"]["rmse"] >= 0
    observed.write_text(
        "bin,metric,value,source_url,collected_by,collected_on\n0,gate-a_entries,50,,,\n"
    )
    with pytest.raises(ValueError, match="source_url"):
        calibration_report(out / "timeseries.csv", observed)
