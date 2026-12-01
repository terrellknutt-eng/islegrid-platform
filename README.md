# ISLE GRID

Production-oriented monorepo foundation for independent Caribbean geospatial data and intelligence. This is a verified scaffold, not a production deployment or completed website.

Local setup is complete as of November 30, 2026: Supabase/PostGIS, migration verification, all 18 automated tests, and website/API HTTP checks passed. The foundation is ready for Antigravity frontend development. See [project status](docs/PROJECT_STATUS.md) for the running services, setup fixes and handoff boundaries.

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

The copy commands preserve existing environment files; merge new variables into existing files without replacing configured values. Environment files are ignored. The web placeholder and API `/health` work without credentials. The API reads `apps/api/.env` regardless of working directory. Shell environment variables take precedence. Never copy a secret/service-role key into a `NEXT_PUBLIC_*` variable.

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

Datasets remain private by default. Browser roles have read-only grants on selected tables, with RLS permitting only explicitly reviewed public datasets. Source details, quality reports, API clients, ticket-price observations and traffic aggregates remain server-only. There are no business-data API endpoints, storage buckets or sign-up flows. Managed Supabase uses the same migrations; remote deployment and credentials are intentionally not configured.

```sh
npm run db:stop
```

Stopping preserves local data. Do not use destructive reset commands against shared environments. Canonical SQL lives in `database/migrations`; `supabase/migrations` links to it. Create new files with `npx supabase migration new descriptive_name`, then apply using `npm run db:migrate`.

## Mapping SDK

`@islegrid/sdk` (TypeScript API client) and `@islegrid/maps` (React components, `<islegrid-map>` web component, iframe embed). Try them in the isolated demo with `npm run sdk:demo`, and build installable tarballs with `npm run sdk:pack`. See [docs/mapping-sdk.md](docs/mapping-sdk.md).

## Website

For the public Cloudflare Pages sandbox and automatic updates from `main`, see [sandbox hosting](docs/sandbox-hosting.md). Build its static frontend with `npm run build:sandbox`.

```sh
npm run dev:web
```

Open **http://127.0.0.1:3000**. The page is intentionally minimal and makes no external service calls. Production build and local serving:

```sh
npm run build
npm run start:web
```

Public environment variables are embedded at build time. Development and builds explicitly use Next.js's supported Webpack mode for compatibility with restricted build environments. MapLibre/deck.gl live in `packages/maps`, ECharts in the web workspace, and Three.js is installed for future use. No map tiles, third-party tracking or 3D scene is loaded by the placeholder.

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

## Spatial pipelines

### Jamaica source ingestion

```sh
npm run pipeline:jamaica
```

Downloads the enabled public Jamaica sources (about 60 MB) from the catalog in `pipelines/catalog/jamaica.toml`:

- **GeoJSON:** geoBoundaries national and parish boundaries.
- **OSM PBF:** an OpenStreetMap extract.
- **CSV:** OurAirports airports.
- **GeoTIFF:** WorldPop population estimates.

Shapefile and GeoPackage sources are listed but disabled by default. Each source keeps an immutable, checksummed raw copy and a manifest in ignored `data/raw`, and produces cleaned EPSG:4326 outputs with quality reports in `data/processed`. Approved bundles can then be loaded into local PostGIS. See [docs/data-pipelines.md](docs/data-pipelines.md) for sources, licenses, stages, approval and tests.

### Caribbean entertainment venue candidates

```sh
npm run venues:jamaica
```

Builds `jamaica_venue_candidates.csv` and `.geojson`, a verification queue, a merge-review list, a QGIS GeoPackage and a quality report. It reads the latest Geofabrik OpenStreetMap extract using configurable tag rules, deduplicates by name similarity and distance, and supports manually verified records. Only verified, approved records can be loaded into local PostGIS. `npm run venues:caribbean` builds all configured territories. See [docs/venue-repository.md](docs/venue-repository.md).

### Entertainment spatial intelligence

```sh
npm run intelligence:demo
```

Venue density, kernel density, H3, DBSCAN, parish and community distribution, event timing, ticket price geography, genre clusters, competition, population-weighted accessibility, road proximity, catchments and listing-based utilization. The engine uses verified venues and events only (`npm run intelligence:jamaica`). The demo uses clearly labeled synthetic records. An event listing is not evidence of a crowd. See [docs/entertainment-intelligence.md](docs/entertainment-intelligence.md).

### Festival spatial intelligence (Jamaica Carnival 2026 and others)

```sh
npm run festival:jamaica-carnival
```

A reusable module for carnivals and festivals. It ingests sourced events, official road closures and verified routes. It then analyses corridor buffers, venue access (straight-line and road-network distance reported separately), sponsor catchments, event timing and overlap. Routes, spending, attendance and crowds are never invented. See [docs/festival-intelligence.md](docs/festival-intelligence.md).

### Synthetic foot traffic and mobility simulation

```sh
npm run simulate:demo
```

A reproducible SimPy simulation of arrivals, path flows, gate queues, parking and parade progression. Outputs are written to `data/synthetic/simulations/`, labeled SYNTHETIC and aggregated only. They are never real counts. See [docs/synthetic-mobility.md](docs/synthetic-mobility.md) for configuration and calibration.

### Synthetic demo points

```sh
npm run pipeline:synthetic
```

Creates `data/synthetic/demo.geojson`: 12 deterministic, invented points labeled `synthetic`, in EPSG:4326. This ignored local file is not a dataset of real people or assets. Existing files are never overwritten. For a second run, choose a new output:

```sh
uv run --package islegrid-pipelines islegrid-synthetic --output data/synthetic/demo-2.geojson --count 24 --seed 7
```

### Python GIS stack

uv is the only Python environment manager; do not create conda or pip virtualenvs alongside `.venv`. Dependencies live with the package that uses them:

| Where                                      | Packages                                                                                                          |
| ------------------------------------------ | ----------------------------------------------------------------------------------------------------------------- |
| `pipelines` (`islegrid-pipelines`)         | GeoPandas, Pandas, NumPy, Shapely, Rasterio, SciPy, scikit-learn, SQLAlchemy, psycopg, requests, OSMnx, H3, SimPy |
| Transitive through GeoPandas (locked)      | PyProj, pyogrio                                                                                                   |
| `apps/api` (`islegrid-api`)                | psycopg (plus FastAPI and Supabase)                                                                               |
| Root `notebooks` dependency group (opt-in) | JupyterLab, Matplotlib                                                                                            |

`uv sync --locked --all-packages` installs everything except the `notebooks` group, which keeps CI and API installs lean. For exploratory work:

```sh
uv sync --locked --all-packages --group notebooks
uv run --group notebooks jupyter lab
```

Notebooks must follow `docs/data-governance.md`; never commit outputs containing restricted or personal location data.

To add a dependency, target the owning package and commit `uv.lock` with the change:

```sh
uv add --package islegrid-pipelines "<name>>=X.Y,<N"
uv lock --check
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
