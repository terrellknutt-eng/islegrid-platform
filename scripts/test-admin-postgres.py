"""Run persistence tests in a newly created disposable database, never reset local data."""

import json
import os
import subprocess
from pathlib import Path
from uuid import uuid4

import psycopg
from psycopg import sql
from psycopg.conninfo import conninfo_to_dict, make_conninfo

root = Path(__file__).resolve().parents[1]
env = {**os.environ, "PATH": f"{root / 'node_modules/.bin'}{os.pathsep}{os.environ['PATH']}"}
result = subprocess.run(
    ["node", "scripts/supabase.mjs", "status", "-o", "json"],
    cwd=root,
    env=env,
    capture_output=True,
    text=True,
    check=True,
)
url = json.loads(result.stdout)["DB_URL"]
options = conninfo_to_dict(url)
if options.get("host") not in {"127.0.0.1", "localhost"} or options.get("port") != "54322":
    raise RuntimeError("Only local development Supabase is permitted")
name = "islegrid_test_" + uuid4().hex
with psycopg.connect(url, autocommit=True) as admin:
    admin.execute(sql.SQL("CREATE DATABASE {}").format(sql.Identifier(name)))
    try:
        target = make_conninfo(url, dbname=name)
        with psycopg.connect(target, autocommit=True) as connection:
            for migration in sorted((root / "database/migrations").glob("*.sql")):
                connection.execute(migration.read_text())
        result = subprocess.run(
            [str(root / ".venv/bin/pytest"), "tests/python/test_admin_postgres.py"],
            cwd=root,
            env={**env, "ISLEGRID_TEST_DATABASE_URL": target},
        )
    finally:
        admin.execute(sql.SQL("DROP DATABASE {} WITH (FORCE)").format(sql.Identifier(name)))
raise SystemExit(result.returncode)
