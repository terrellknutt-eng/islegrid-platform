# ISLE GRID

ISLE GRID is a local full-stack Caribbean geospatial application under development. The monochrome website, maps and administration portal are implemented; Step 12 local administration integration is complete.

See [project status](docs/PROJECT_STATUS.md) for verified local functionality and [AI workflow](docs/AI_WORKFLOW.md) for agent ownership. Cloudflare deployment is paused; CI remains enabled.

## Requirements

- Node.js **22** and npm **10** (`nvm install && nvm use` if using nvm).
- Python **3.12**, managed by [uv](https://docs.astral.sh/uv/getting-started/installation/) **0.13.10** (the version used in CI).
- Docker Desktop or another Docker-compatible runtime for local Supabase. Start the runtime before database commands. Supabase CLI is installed by npm; no global CLI is needed.

Run every command below from the repository root unless stated otherwise.

## Install

```sh
npm ci
uv python install 3.12
uv sync --locked --all-packages
cp -n apps/web/.env.example apps/web/.env.local
cp -n apps/api/.env.example apps/api/.env
```

The copy commands preserve existing environment files; merge new variables into existing files without replacing configured values. Environment files are ignored. The website and API `/health` work without credentials. The API reads `apps/api/.env` regardless of working directory. Shell environment variables take precedence. Never copy a secret/service-role key into a `NEXT_PUBLIC_*` variable.

`uv run python --version` verifies the workspace interpreter even when `python3.12` is not on the shell PATH. If an old `.venv` points to a temporary interpreter, recreate only that generated environment with `uv venv --clear --python <permanent-python-path> .venv`, then rerun the locked sync.

## Database, storage and authentication

```sh
npm run db:start
npm run db:status
npm run db:migrate
npm run db:test
```

The domain schema covers countries, venues, events, observations, routes, infrastructure and provenance. See the [database migration guide](docs/database-migrations.md) for spatial types, publication policies, migration procedures and `npm run db:seed` (synthetic development fixtures only).

The first start downloads local Supabase containers and applies migrations. PostgreSQL 17 with PostGIS listens on `127.0.0.1:54322`; Supabase API on `http://127.0.0.1:54321`; Studio on `http://127.0.0.1:54323`; development email inbox on `http://127.0.0.1:54324`. Use these services only on a trusted local machine.

The `db:*` commands automatically locate Docker Desktop's bundled CLI on macOS when it is missing from PATH. They do not modify shell configuration. The first container download can take several minutes. `db:status` displays local credentials; do not paste its complete output into logs, issues or source files.

Copy the database URL from `db:status` into `ISLEGRID_DATABASE_URL` in `apps/api/.env`. Copy the local publishable key (or legacy anon key) into `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in `apps/web/.env.local`. The server secret template is reserved for future privileged integrations; no key is required for current health endpoints. Restart processes after environment changes.

Datasets remain private by default. Browser roles have read-only grants on selected tables, with RLS permitting only explicitly reviewed public datasets. Source details, quality reports, API clients, ticket-price observations and traffic aggregates remain server-only. Private `/internal/*` administration endpoints use PostGIS editorial staging and development sessions. Supabase sign-in and private canonical promotion are implemented; storage workflows and deployment are separate work. Managed Supabase uses the same migrations; remote deployment and credentials are intentionally not configured.

```sh
npm run db:stop
```

Stopping preserves local data. Do not use destructive reset commands against shared environments. Canonical SQL lives in `database/migrations`; `supabase/migrations` links to it. Create new files with `npx supabase migration new descriptive_name`, then apply using `npm run db:migrate`.

## Website

Cloudflare publishing is paused. For retained configuration, see [sandbox hosting](docs/sandbox-hosting.md). Build its static frontend with `npm run build:sandbox`.

```sh
npm run dev:web
```

Open **http://127.0.0.1:3000**. Open `/admin` for administration. Set `NEXT_PUBLIC_API_URL` to the local API URL; match its origin in `ISLEGRID_CORS_ORIGINS`. Production build and local serving:

```sh
npm run build
npm run start:web
```

Public environment variables are embedded at build time. Development and builds explicitly use Next.js's supported Webpack mode for compatibility with restricted build environments. MapLibre/deck.gl live in `packages/maps`, ECharts in the web workspace, and Three.js is installed for future use. The current explorer includes licensed Natural Earth boundaries; real venue ingestion remains pending.

## API

In a second terminal:

```sh
npm run dev:api
curl --fail http://127.0.0.1:8000/health
curl --fail http://127.0.0.1:8000/ready
```

Open **http://127.0.0.1:8000/docs** for OpenAPI. `/health` confirms the process is alive; `/ready` checks the configured database and PostGIS, returning 503 if unavailable. To serve without reload:

```sh
uv run --package islegrid-api uvicorn islegrid_api.main:app --host 127.0.0.1 --port 8000
```

Deployment still needs TLS termination, secret management, authorization, rate limits, monitoring and backup policies. Set `ISLEGRID_ENVIRONMENT=production` and explicit CORS origins in a deployed service. Interactive API docs are disabled in production mode.

## Spatial pipeline

```sh
npm run pipeline:synthetic
```

Creates `data/synthetic/demo.geojson`: 12 deterministic, invented points labeled `synthetic`, in EPSG:4326. This ignored local file is not a dataset of real people or assets. Existing files are never overwritten. For a second run, choose a new output:

```sh
uv run --package islegrid-pipelines islegrid-synthetic --output data/synthetic/demo-2.geojson --count 24 --seed 7
```

## Checks

```sh
npm run check
npm run build
npm run lint:python
npm run test:python
# Requires running Docker and Supabase:
npm run db:test
```

`npm run format` formats JS/TS/CSS/Markdown; `uv run ruff format .` formats Python. GitHub Actions runs JS checks/build, Python checks/tests, and local Supabase migration/policy tests. CI uses synthetic data and requires no hosted credentials. Workspace packages are private TypeScript source packages, consumed through Next.js transpilation; they have no separate server to start.

See [current project status](docs/PROJECT_STATUS.md), [architecture](docs/architecture.md), [data governance](docs/data-governance.md), [initial verification results](docs/verification.md), and the mandatory [agent rules](AGENTS.md).

## Local administration persistence

Apply migrations before starting the API. Development uses the configured local PostGIS database; only test mode uses synthetic in-memory fixtures. The configured portal uses Supabase sign-in. Server-managed app metadata assigns administrator/editor/reviewer roles and explicit dataset IDs for non-administrators. Development sessions are disabled in Supabase mode.

```sh
uv run python scripts/test-admin-postgres.py
uv run python scripts/register-local-boundaries.py
```

The first command creates and removes a uniquely named disposable local database, applies all migrations and tests persistence/access control. It does not reset the shared database. The second idempotently registers the existing licensed Natural Earth boundary metadata, pending review; it imports no venue records or PostGIS boundary geometries. Releases are private immutable snapshots. The Quality & Publish promotion form can insert an approved snapshot into a prepared canonical dataset with explicit provenance; it never changes public-access grants.
