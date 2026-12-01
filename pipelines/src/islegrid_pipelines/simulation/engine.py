"""Reproducible SYNTHETIC foot-traffic and mobility simulation.

Simulated people are anonymous counters inside SimPy processes. No per-person record is ever
written; outputs are aggregates per time bin, gate, parking lot, path edge and H3 cell, and every
record is labelled SYNTHETIC. Movement is restricted to the supplied path network, which is
validated against obstacle polygons (buildings, water).
"""

from __future__ import annotations

import math
import tomllib
from collections import defaultdict
from dataclasses import dataclass, field
from pathlib import Path

import h3
import networkx as nx
import numpy as np
import simpy
from pyproj import Transformer
from shapely.geometry import LineString, Point, Polygon

SYNTHETIC = {"data_kind": "SYNTHETIC", "synthetic": True}


class ScenarioError(ValueError):
    pass


@dataclass
class Scenario:
    config: dict
    path: Path | None = None

    @property
    def s(self) -> dict:
        return self.config["scenario"]

    def to_lonlat(self, x: float, y: float) -> tuple[float, float]:
        return self._inverse.transform(x, y)

    def __post_init__(self):
        s = self.s
        local = f"+proj=aeqd +lat_0={s['origin_lat']} +lon_0={s['origin_lon']} +units=m"
        self._inverse = Transformer.from_crs(local, "EPSG:4326", always_xy=True)


def load_scenario(path: Path) -> Scenario:
    with path.open("rb") as handle:
        config = tomllib.load(handle)
    scenario = Scenario(config, path)
    validate(scenario)
    return scenario


def validate(scenario: Scenario) -> None:
    c, s = scenario.config, scenario.s
    if s["bin_min"] <= 0 or s["duration_min"] % s["bin_min"]:
        raise ScenarioError("duration_min must be a positive multiple of bin_min")
    for window in c["arrivals"]["schedule"]:
        if window["rate_per_min"] < 0 or window["to_min"] <= window["from_min"]:
            raise ScenarioError(f"invalid arrival window {window}")
    if not 0 <= c["arrivals"]["car_share"] <= 1:
        raise ScenarioError("car_share must be within [0, 1]")
    for gate in c["gates"]:
        if gate["servers"] < 1 or gate["service_rate_per_min"] <= 0:
            raise ScenarioError(f"gate {gate['id']}: servers >= 1 and service rate > 0")
    obstacles = [Polygon(o["coords"]) for o in c.get("obstacles", [])]
    for p in c["paths"]:
        line = LineString(p["coords"])
        for obstacle, meta in zip(obstacles, c.get("obstacles", []), strict=True):
            if line.crosses(obstacle) or line.within(obstacle):
                raise ScenarioError(f"path {p['id']} enters {meta['kind']} {meta['id']}")


# Path network -------------------------------------------------------------------------------


def _key(xy) -> tuple[float, float]:
    return (round(xy[0] * 2) / 2, round(xy[1] * 2) / 2)  # 0.5 m tolerance joins endpoints


def build_network(scenario: Scenario) -> nx.Graph:
    graph = nx.Graph()
    for p in scenario.config["paths"]:
        coords = [_key(c) for c in p["coords"]]
        for a, b in zip(coords, coords[1:], strict=False):
            graph.add_edge(a, b, path_id=p["id"], length=math.dist(a, b))
    for kind in ("origins", "gates", "parking"):
        for item in scenario.config.get(kind, []):
            if _key(item["at"]) not in graph:
                raise ScenarioError(f"{kind} {item['id']} is not on a walkable path")
    for gate in scenario.config["gates"]:
        for start in [*scenario.config["origins"], *scenario.config.get("parking", [])]:
            if not nx.has_path(graph, _key(start["at"]), _key(gate["at"])):
                raise ScenarioError(f"no walkable path from {start['id']} to {gate['id']}")
    return graph


# Simulation ---------------------------------------------------------------------------------


@dataclass
class Tally:
    bins: int
    bin_min: float
    arrivals: np.ndarray = None
    by_car: np.ndarray = None
    parking_refused: np.ndarray = None
    entries: dict = field(default_factory=lambda: defaultdict(lambda: None))
    exits: dict = field(default_factory=dict)
    queue_max: dict = field(default_factory=dict)
    queue_sum: dict = field(default_factory=dict)
    wait_sum: dict = field(default_factory=dict)
    parking_occupancy: dict = field(default_factory=dict)
    edge_flow: dict = field(default_factory=lambda: defaultdict(lambda: None))
    presence: dict = field(default_factory=lambda: defaultdict(float))

    def __post_init__(self):
        self.arrivals = np.zeros(self.bins, dtype=int)
        self.by_car = np.zeros(self.bins, dtype=int)
        self.parking_refused = np.zeros(self.bins, dtype=int)

    def bin(self, t: float) -> int:
        return min(int(t // self.bin_min), self.bins - 1)

    def series(self, store: dict, key) -> np.ndarray:
        if store.get(key) is None:
            store[key] = np.zeros(self.bins, dtype=float)
        return store[key]


def arrival_times(schedule: list[dict], duration: float, rng: np.random.Generator) -> np.ndarray:
    """Non-homogeneous Poisson arrivals by thinning a homogeneous process at the peak rate."""
    peak = max((w["rate_per_min"] for w in schedule), default=0)
    if peak <= 0:
        return np.array([])

    def rate(t: float) -> float:
        return next((w["rate_per_min"] for w in schedule if w["from_min"] <= t < w["to_min"]), 0)

    times, t = [], 0.0
    while True:
        t += rng.exponential(1 / peak)
        if t >= duration:
            return np.array(times)
        if rng.random() < rate(t) / peak:
            times.append(t)


def simulate(scenario: Scenario, seed: int | None = None) -> dict:
    c, s = scenario.config, scenario.s
    rng = np.random.default_rng(s["seed"] if seed is None else seed)
    graph = build_network(scenario)
    duration, bin_min = float(s["duration_min"]), float(s["bin_min"])
    tally = Tally(int(duration // bin_min), bin_min)
    env = simpy.Environment()
    gates = {g["id"]: (g, simpy.Resource(env, capacity=g["servers"])) for g in c["gates"]}
    lots = {
        p["id"]: (p, simpy.Container(env, capacity=p["capacity_cars"], init=0))
        for p in c.get("parking", [])
    }
    origins = c["origins"]
    weights = np.array([o["weight"] for o in origins], dtype=float)
    weights /= weights.sum()
    speed_mean, speed_sd = s["walk_speed_mps"]
    dwell_mean, dwell_sd = c["arrivals"]["dwell_min"]
    sigma = math.sqrt(math.log(1 + (dwell_sd / dwell_mean) ** 2))
    mu = math.log(dwell_mean) - sigma**2 / 2
    cache: dict = {}

    def route(a, b):
        if (a, b) not in cache:
            cache[(a, b)] = nx.shortest_path(graph, a, b, weight="length")
        return cache[(a, b)]

    def walk(start, end, t0: float) -> float:
        """Advance along the network; record edge flows and presence-minutes. Returns duration."""
        speed = float(np.clip(rng.normal(speed_mean, speed_sd), 0.5, 2.0)) * 60  # m/min
        t = t0
        for a, b in zip(route(start, end), route(start, end)[1:], strict=False):
            minutes = graph.edges[a, b]["length"] / speed
            edge = tuple(sorted((a, b)))
            tally.series(tally.edge_flow, edge)[tally.bin(t)] += 1
            mid = ((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            _presence(mid, t, t + minutes)
            t += minutes
        return t - t0

    def _presence(xy, t0: float, t1: float) -> None:
        while t0 < min(t1, duration):
            end = min(t1, (tally.bin(t0) + 1) * bin_min, duration)
            tally.presence[(xy, tally.bin(t0))] += end - t0
            t0 = end

    def person(group_size: int, car: bool, now: float):
        start = None
        if car:
            free = [(lid, lot) for lid, (meta, lot) in lots.items() if lot.level < lot.capacity]
            if not free:
                tally.parking_refused[tally.bin(now)] += group_size
            else:
                lid, lot = free[int(rng.integers(len(free)))]
                yield lot.put(1)
                start = _key(lots[lid][0]["at"])
        if start is None:
            start = _key(origins[int(rng.choice(len(origins), p=weights))]["at"])
        # choose the gate with the shortest current queue, ties broken randomly
        gid = min(gates, key=lambda g: (len(gates[g][1].queue), rng.random()))
        gate, resource = gates[gid]
        yield env.timeout(walk(start, _key(gate["at"]), env.now))
        for _ in range(group_size):
            env.process(admit(gid, gate, resource))
        if car:
            yield env.timeout(rng.lognormal(mu, sigma) + 5)
            for _meta, lot in lots.values():
                if _key(_meta["at"]) == start and lot.level > 0:
                    yield lot.get(1)
                    break

    def admit(gid, gate, resource):
        queued_at = env.now
        with resource.request() as request:
            yield request
            tally.series(tally.wait_sum, gid)[tally.bin(env.now)] += env.now - queued_at
            yield env.timeout(rng.exponential(1 / gate["service_rate_per_min"]))
        tally.series(tally.entries, gid)[tally.bin(env.now)] += 1
        _presence(_key(gate["at"]), queued_at, env.now)
        yield env.timeout(rng.lognormal(mu, sigma))
        tally.series(tally.exits, gid)[tally.bin(env.now)] += 1

    def source():
        car_share, per_car = c["arrivals"]["car_share"], c["arrivals"]["people_per_car"]
        for t in arrival_times(c["arrivals"]["schedule"], duration, rng):
            yield env.timeout(t - env.now)
            car = rng.random() < car_share
            group = max(1, int(rng.poisson(per_car - 1)) + 1) if car else 1
            tally.arrivals[tally.bin(t)] += group
            tally.by_car[tally.bin(t)] += group if car else 0
            env.process(person(group, car, env.now))

    def monitor():
        while env.now < duration:
            b = tally.bin(env.now)
            for gid, (_g, resource) in gates.items():
                q = len(resource.queue)
                tally.series(tally.queue_max, gid)[b] = max(
                    tally.series(tally.queue_max, gid)[b], q
                )
                tally.series(tally.queue_sum, gid)[b] += q
            for lid, (_meta, lot) in lots.items():
                series = tally.series(tally.parking_occupancy, lid)
                series[b] = max(series[b], lot.level)
            yield env.timeout(1)

    env.process(source())
    env.process(monitor())
    env.run(until=duration)
    queued_now = {gid: len(r.queue) + r.count for gid, (_g, r) in gates.items()}
    return {
        "tally": tally,
        "graph": graph,
        "queued_at_end": queued_now,
        "route": route_progression(scenario, tally.bins, bin_min),
    }


def route_progression(scenario: Scenario, bins: int, bin_min: float) -> list[dict]:
    r = scenario.config.get("route")
    if not r:
        return []
    line = LineString(r["coords"])
    rows = []
    for band in r["bands"]:
        for b in range(bins):
            t = (b + 1) * bin_min - band["start_min"]
            head = min(max(t * band["speed_m_per_min"], 0.0), line.length)
            tail = min(max(head - band["length_m"], 0.0), line.length)
            rows.append(
                {
                    "band": band["id"],
                    "bin": b,
                    "head_m": round(head, 1),
                    "tail_m": round(tail, 1),
                    "progress_pct": round(100 * head / line.length, 1),
                    "status": "not_started"
                    if t <= 0
                    else ("finished" if tail >= line.length else "moving"),
                    "segment": _segment(line, tail, head),
                }
            )
    return rows


def _segment(line: LineString, a: float, b: float):
    from shapely.ops import substring

    return substring(line, a, b) if b > a else Point(line.interpolate(b).coords[0])


def h3_cell(scenario: Scenario, xy, resolution: int) -> str:
    lon, lat = scenario.to_lonlat(*xy)
    return h3.latlng_to_cell(lat, lon, resolution)
