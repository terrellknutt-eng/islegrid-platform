"""Apply synthetic fixtures only to this project's running local Supabase stack."""

import json
import os
import subprocess
from pathlib import Path
from urllib.parse import urlparse

import psycopg

ROOT = Path(__file__).resolve().parents[1]


def main() -> None:
    # No URL argument or environment override: never target a hosted database.
    env = {**os.environ, "PATH": f"{ROOT / 'node_modules/.bin'}{os.pathsep}{os.environ['PATH']}"}
    result = subprocess.run(
        ["node", "scripts/supabase.mjs", "status", "-o", "json"],
        cwd=ROOT,
        env=env,
        capture_output=True,
        text=True,
        check=True,
    )
    url = json.loads(result.stdout)["DB_URL"]
    target = urlparse(url)
    if target.hostname not in {"127.0.0.1", "localhost"} or target.port != 54322:
        raise RuntimeError("Refusing to seed a nonlocal or unexpected database")
    with psycopg.connect(url, connect_timeout=5) as connection:
        with connection.transaction():
            connection.execute("SET LOCAL statement_timeout = '30s'")
            connection.execute((ROOT / "database/seeds/development.sql").read_text())
    print("Synthetic development fixtures applied locally; existing IDs were preserved.")


if __name__ == "__main__":
    main()
