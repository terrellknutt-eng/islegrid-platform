"""Register existing licensed frontend boundary metadata in the private local catalog.

This does not import venue records or claim boundary geometries have been loaded
into PostGIS. It registers the real source already used by the frontend.
"""

import json
import os
import subprocess
from datetime import UTC, datetime
from pathlib import Path
from urllib.parse import urlparse
from uuid import NAMESPACE_URL, uuid5

import psycopg
from psycopg.types.json import Jsonb

root = Path(__file__).resolve().parents[1]
source = json.loads((root / "apps/web/lib/geo/caribbean-units.json").read_text())
provenance = source["provenance"]
assert provenance["data_kind"] == "observed" and provenance["crs"] == "EPSG:4326"
env = {**os.environ, "PATH": f"{root / 'node_modules/.bin'}{os.pathsep}{os.environ['PATH']}"}
result = subprocess.run(
    ["node", "scripts/supabase.mjs", "status", "-o", "json"],
    cwd=root,
    env=env,
    text=True,
    capture_output=True,
    check=True,
)
url = json.loads(result.stdout)["DB_URL"]
if urlparse(url).hostname not in {"localhost", "127.0.0.1"} or urlparse(url).port != 54322:
    raise RuntimeError("Only local development Supabase is permitted")
count = 0
with psycopg.connect(url) as connection:
    connection.execute("SELECT pg_advisory_xact_lock(17482012)")
    for unit in source["units"]:
        if unit["context"]:
            continue
        key = str(uuid5(NAMESPACE_URL, f"islegrid:natural-earth-boundary:{unit['id']}"))
        record = {
            "id": key,
            "country_id": unit["id"],
            "country_name": unit["name"],
            "market_status": "active" if unit["id"] == "JAM" else "coming_soon",
            "title": f"{unit['name']} — Natural Earth frontend boundary metadata",
            "data_kind": "observed",
            "verification_status": "pending",
            "source_url": provenance["source_uri"],
            "license": provenance["license"],
            "crs": provenance["crs"],
            "published_version": None,
            "last_updated": datetime.now(UTC).isoformat(),
        }
        cursor = connection.execute(
            "INSERT INTO islegrid_private.admin_datasets(id,record) VALUES (%s,%s) "
            "ON CONFLICT(id) DO NOTHING",
            (key, Jsonb(record)),
        )
        count += cursor.rowcount
print(f"Registered {count} observed boundary catalog entries; existing reviews preserved.")
