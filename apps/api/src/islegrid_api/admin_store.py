"""Transactional private editorial storage; never auto-publishes to public datasets."""

import threading
from uuid import uuid4

import psycopg
from fastapi import HTTPException
from psycopg.types.json import Jsonb

from islegrid_api.access import dataset_scope


class DatabaseLock:
    """Serialize editorial transactions across processes; reload before every operation."""

    def __init__(self, store):
        self.store = store
        self.mutex = threading.RLock()
        self.depth = 0

    def __enter__(self):
        self.mutex.acquire()
        if self.depth:
            self.depth += 1
            return self
        try:
            self.connection = psycopg.connect(self.store.url, connect_timeout=5)
            self.connection.execute("SET LOCAL statement_timeout = '15s'")
            self.connection.execute("SELECT pg_advisory_xact_lock(17482012)")
            self.store.load(self.connection)
            self.depth = 1
            return self
        except Exception:
            if hasattr(self, "connection"):
                self.connection.close()
            self.mutex.release()
            raise HTTPException(503, "Administration database is unavailable") from None

    def __exit__(self, kind, value, traceback):
        self.depth -= 1
        try:
            if self.depth == 0:
                try:
                    if kind is None:
                        self.store.save(self.connection)
                        self.connection.commit()
                    else:
                        self.connection.rollback()
                finally:
                    self.connection.close()
        except psycopg.Error:
            raise HTTPException(503, "Administration transaction failed") from None
        finally:
            self.mutex.release()


class PostgresAdminStore:
    def __init__(self, url, venue_model, dataset_model, release_model, duplicate_finder):
        self.url = url
        self.venue_model = venue_model
        self.dataset_model = dataset_model
        self.release_model = release_model
        self.duplicate_finder = duplicate_finder
        self.venues = {}
        self.datasets = {}
        self.releases = []
        self._lock = DatabaseLock(self)

    def next_venue_id(self, country_id):
        return str(uuid4())

    def find_duplicates(self):
        return self.duplicate_finder(self)

    def load(self, connection):
        self.venues = {
            key: self.venue_model.model_validate(record)
            for key, record in connection.execute(
                "SELECT id, record FROM islegrid_private.admin_venues"
            )
        }
        self.datasets = {
            key: self.dataset_model.model_validate(record)
            for key, record in connection.execute(
                "SELECT id, record FROM islegrid_private.admin_datasets"
            )
        }
        self.releases = [
            self.release_model.model_validate(record)
            for (record,) in connection.execute(
                "SELECT record FROM islegrid_private.admin_releases "
                "ORDER BY record->>'published_at'"
            )
        ]
        scope = dataset_scope.get()
        if scope is not None:
            self.venues = {k: v for k, v in self.venues.items() if v.dataset_id in scope}
            self.datasets = {k: v for k, v in self.datasets.items() if k in scope}
            # Releases may contain several datasets: do not disclose aggregate snapshots.
            self.releases = []
        self.before = {
            "venues": {key: value.model_dump(mode="json") for key, value in self.venues.items()},
            "datasets": {
                key: value.model_dump(mode="json") for key, value in self.datasets.items()
            },
        }
        self.release_keys = {(r.country_id, r.version) for r in self.releases}

    def save(self, connection):
        for entity, records in [("venues", self.venues), ("datasets", self.datasets)]:
            for key, value in records.items():
                scope = dataset_scope.get()
                if (
                    scope is not None
                    and (value.dataset_id if entity == "venues" else key) not in scope
                ):
                    raise HTTPException(403, "Dataset access not granted")
                record = value.model_dump(mode="json")
                old = self.before[entity].get(key)
                if old == record:
                    continue
                if entity == "venues":
                    connection.execute(
                        """INSERT INTO islegrid_private.admin_venues(id,record,geom)
                        VALUES (%s,%s,extensions.st_setsrid(extensions.st_makepoint(%s,%s),4326))
                        ON CONFLICT(id) DO UPDATE SET record=excluded.record,geom=excluded.geom,
                        updated_at=now()""",
                        (key, Jsonb(record), *value.coordinates),
                    )
                else:
                    connection.execute(
                        """INSERT INTO islegrid_private.admin_datasets(id,record) VALUES (%s,%s)
                        ON CONFLICT(id) DO UPDATE SET record=excluded.record""",
                        (key, Jsonb(record)),
                    )
                connection.execute(
                    """INSERT INTO islegrid_private.admin_audit
                    (entity_type,entity_id,previous_record,next_record) VALUES (%s,%s,%s,%s)""",
                    (entity, key, Jsonb(old) if old else None, Jsonb(record)),
                )
        for release in self.releases:
            if (release.country_id, release.version) in self.release_keys:
                continue
            snapshot = [
                v.model_dump(mode="json")
                for v in self.venues.values()
                if v.country_id == release.country_id
                and v.verification_status == "approved"
                and not v.archived
            ]
            connection.execute(
                """INSERT INTO islegrid_private.admin_releases(country_id,version,record,snapshot)
                VALUES (%s,%s,%s,%s)""",
                (
                    release.country_id,
                    release.version,
                    Jsonb(release.model_dump(mode="json")),
                    Jsonb(snapshot),
                ),
            )
