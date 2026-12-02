"""Load the current Jamaica operational snapshot into local PostGIS (idempotent).

One dataset per snapshot, keyed by a UUIDv5 of its inputs, so re-running with unchanged
inputs inserts nothing. The snapshot contains:

* venues: `approved` and `auto_verified` records from the latest venue review
  (status kept as-is; auto records are never stored as `verified`);
* events: sourced Carnival events with both start and end times (the schema requires
  `ends_at`; events without a published end are skipped and counted, never given an
  invented end);
* parking: OSM parking areas (polygons) from the approved release; capacity stays NULL.

Ticket prices are not loaded: `ticket_price_observations.fees_included` is NOT NULL and the
sources do not say whether fees are included. Only loopback databases are accepted.

Usage: uv run python -m islegrid_pipelines.operational_load [--database-url URL]
"""

from __future__ import annotations

import argparse
import hashlib
import json
import uuid
from dataclasses import dataclass, field
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlparse

import pandas as pd
import psycopg
import pyogrio
import shapely

NAMESPACE = uuid.UUID("6f1d2c3b-4a5e-5f60-8a9b-0c1d2e3f4a5b")
DEFAULT_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres"
LOOPBACK = {"127.0.0.1", "localhost", "::1"}
OSM_LICENCE = "ODbL 1.0 (© OpenStreetMap contributors)"
PIPELINE_METHOD = "Acquired and validated by ISLE GRID pipelines"


def _id(*parts: str) -> str:
    return str(uuid.uuid5(NAMESPACE, ":".join(parts)))


def _latest(directory: Path) -> Path:
    return directory / (directory / "LATEST").read_text().strip()


@dataclass
class Snapshot:
    venues: pd.DataFrame
    events: pd.DataFrame
    parking: pd.DataFrame
    country: object
    inputs: dict[str, str]
    skipped: dict[str, int] = field(default_factory=dict)

    @property
    def dataset_id(self) -> str:
        digest = hashlib.sha256(json.dumps(self.inputs, sort_keys=True).encode()).hexdigest()
        return _id("operational-snapshot", "JM", digest)


def read_snapshot(data_dir: Path) -> Snapshot:
    observed = data_dir / "processed" / "observed" / "jm"
    review = _latest(observed / "venue-review")
    venues = pyogrio.read_dataframe(review / "verified_venues.gpkg")
    venues = venues[venues["review_status"].isin(["approved", "auto_verified"])]
    festival = _latest(
        data_dir / "processed" / "estimated" / "jm" / "festivals" / "jamaica-carnival-2026"
    )
    events = pd.read_csv(festival / "events_all.csv", dtype=str, keep_default_na=False)
    has_end = events["ends_at"].str.len() > 0
    release = _latest(data_dir / "release" / "jm")
    gpkg = next(release.glob("*.gpkg"))
    parking = pyogrio.read_dataframe(gpkg, layer="parking_areas")
    country = shapely.union_all(pyogrio.read_dataframe(gpkg, layer="country").geometry.values)
    return Snapshot(
        venues=venues,
        events=events[has_end],
        parking=parking,
        country=country,
        inputs={"review": review.name, "festival": festival.name, "release": release.name},
        skipped={"events_without_published_end": int((~has_end).sum())},
    )


def _check_loopback(url: str) -> None:
    host = urlparse(url).hostname
    if host not in LOOPBACK:
        raise SystemExit(f"refusing non-loopback database host: {host}")


def load(snapshot: Snapshot, connection: psycopg.Connection) -> dict:
    ds = snapshot.dataset_id
    now = datetime.now(UTC)
    counts = {"dataset_id": ds, **snapshot.skipped}
    with connection.transaction():
        connection.execute("SET LOCAL statement_timeout = '300s'")
        if connection.execute("select 1 from public.datasets where id = %s", (ds,)).fetchone():
            return {**counts, "already_loaded": True}
        connection.execute(
            """insert into public.datasets (id, name, data_kind, source, license, method,
                   observed_at, crs)
               values (%s, %s, 'observed', %s, %s, %s, %s, 'EPSG:4326')""",
            (
                ds,
                f"Jamaica operational snapshot {snapshot.inputs['review']}",
                "OpenStreetMap (Geofabrik); JCF advisories; promoter listings",
                f"{OSM_LICENCE}; event facts cited from public sources",
                "Venues: automated evidence scoring (rev 03) or human approval; events: "
                f"sourced listings; parking: OSM polygons. Inputs {json.dumps(snapshot.inputs)}",
                now,
            ),
        )
        osm = _id(ds, "source", "osm")
        sources = [
            (osm, "OpenStreetMap via Geofabrik", "https://download.geofabrik.de/", OSM_LICENCE)
        ]
        for url in sorted(set(snapshot.events["source_url"])):
            sources.append(
                (
                    _id(ds, "source", url),
                    f"Event listing source {url}",
                    url,
                    "Facts cited; text not reused",
                )
            )
        connection.cursor().executemany(
            """insert into public.dataset_sources (id, dataset_id, data_kind, name, source_uri,
                   license, retrieved_at, method)
               values (%s, %s, 'observed', %s, %s, %s, %s, %s)""",
            [(s[0], ds, s[1], s[2], s[3], now, PIPELINE_METHOD) for s in sources],
        )
        country = _id(ds, "country", "JM")
        connection.execute(
            """insert into public.countries (id, dataset_id, source_id, data_kind, observed_at,
                   confidence, verification_status, method, code, name, geom)
               values (%s, %s, %s, 'observed', %s, 1, 'unverified',
                       'geoBoundaries ADM0 via release', 'JM', 'Jamaica',
                       extensions.st_multi(extensions.st_geomfromwkb(%s, 4326)))""",
            (country, ds, osm, now, shapely.to_wkb(snapshot.country)),
        )
        venue_rows = []
        for v in snapshot.venues.itertuples():
            observed_at = v.collected_on or v.last_verified_on or now.date().isoformat()
            human = v.review_status == "approved"
            venue_rows.append(
                (
                    _id(ds, "venue", v.candidate_id),
                    ds,
                    osm,
                    observed_at,
                    float(v.verification_confidence or 0),
                    "verified" if human else "auto_verified",
                    v.reviewed_on if human else None,
                    "human review" if human else v.verification_method,
                    f"{v.verification_method}; sources {v.source_refs}",
                    country,
                    v.name,
                    v.category or "venue",
                    float(v.verification_confidence or 0),
                    v.verification_label,
                    shapely.to_wkb(v.geometry),
                )
            )
        connection.cursor().executemany(
            """insert into public.venues (id, dataset_id, source_id, data_kind, observed_at,
                   confidence, verification_status, verified_at, verification_method, method,
                   country_id, name, venue_type, verification_confidence, verification_label, geom)
               values (%s, %s, %s, 'observed', %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s,
                       extensions.st_geomfromwkb(%s, 4326))
               on conflict (id) do nothing""",
            venue_rows,
        )
        event_rows = [
            (
                _id(ds, "event", e["event_id"]),
                ds,
                _id(ds, "source", e["source_url"]),
                now,
                "auto_verified",
                f"Sourced listing {e['event_id']} ({e['event_type']}); {e['notes']}"[:2000],
                country,
                e["name"],
                e["starts_at"],
                e["ends_at"],
            )
            for e in snapshot.events.to_dict("records")
        ]
        connection.cursor().executemany(
            """insert into public.events (id, dataset_id, source_id, data_kind, observed_at,
                   confidence, verification_status, verification_method, method, country_id,
                   name, starts_at, ends_at, time_zone)
               values (%s, %s, %s, 'observed', %s, 0.7, %s, 'automated source check', %s, %s,
                       %s, %s, %s, 'America/Jamaica')
               on conflict (id) do nothing""",
            event_rows,
        )
        parking_rows = [
            (
                _id(ds, "parking", str(p.source_feature_id)),
                ds,
                osm,
                p.observed_at or now,
                f"OSM {p.source_feature_id}",
                p.name
                if isinstance(p.name, str) and p.name.strip()
                else f"Unnamed parking area (OSM {p.source_feature_id})",
                shapely.to_wkb(shapely.force_2d(p.geometry)),
            )
            for p in snapshot.parking.itertuples()
            if p.geometry is not None and p.geometry.is_valid
        ]
        connection.cursor().executemany(
            """insert into public.parking_locations (id, dataset_id, source_id, data_kind,
                   observed_at, confidence, verification_status, method, name, geom)
               values (%s, %s, %s, 'observed', %s, 0.7, 'auto_verified', %s, %s,
                       extensions.st_multi(extensions.st_geomfromwkb(%s, 4326)))
               on conflict (id) do nothing""",
            parking_rows,
        )
        counts |= {
            "venues": len(venue_rows),
            "events": len(event_rows),
            "parking_areas": len(parking_rows),
            "already_loaded": False,
        }
    return counts


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--database-url", default=DEFAULT_URL)
    parser.add_argument("--data-dir", type=Path, default=Path("data"))
    args = parser.parse_args(argv)
    _check_loopback(args.database_url)
    snapshot = read_snapshot(args.data_dir)
    with psycopg.connect(args.database_url, connect_timeout=5) as connection:
        print(json.dumps(load(snapshot, connection)))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
