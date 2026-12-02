# ISLE GRID project status

Updated: November 30, 2026 (America/Jamaica).

## Frontend handoff

**The foundation is ready for Antigravity to begin frontend development.** The existing monorepo, local database, API and website have been installed and verified. No development setup blockers remain. Read `AGENTS.md`, `docs/architecture.md` and `docs/data-governance.md` before making changes.

This is a development foundation, not a deployed product. The website is still the original placeholder. The API exposes health/readiness endpoints and OpenAPI documentation only; business-data APIs, authentication UI, storage policies and product features remain future work. Browser access to dataset metadata is deliberately denied until reviewed authorization policies exist.

## Installed software and dependencies

| Component                        | Verified version |
| -------------------------------- | ---------------- |
| Node.js                          | 22.23.5          |
| npm                              | 10.9.9           |
| uv                               | 0.13.10          |
| Workspace Python                 | 3.12.16          |
| Docker CLI and engine            | 29.9.3           |
| Supabase CLI (locked dependency) | 3.4.0            |
| Local PostgreSQL                 | 17.12            |
| Local PostGIS                    | 3.3              |

Dependencies were installed with `npm ci` and `uv sync --locked --all-packages`; existing lockfiles and the technology stack were preserved. npm reported zero known vulnerabilities during installation.

The generated `.venv` was recreated against the permanent uv-managed Python installation because it previously pointed into a temporary tooling directory. The `db:*` commands now use `scripts/supabase.mjs`, which locates Docker Desktop's bundled CLI on macOS if the shell PATH does not contain Docker. No global shell configuration was changed.

## Local configuration and running services

`apps/web/.env.local` and `apps/api/.env` were absent and were created from their templates. Only missing or blank connection values were populated from local Supabase; existing nonblank settings were preserved. Both files have owner-only permissions and are ignored by Git. The server secret-key field remains blank because no current endpoint requires privileged Supabase access. No credentials are recorded in this document.

The following services were left running at handoff. They must be restarted after a machine reboot or process shutdown; this setup does not install an automatic startup service.

| Service                    | Local address                      | Verification                               |
| -------------------------- | ---------------------------------- | ------------------------------------------ |
| Website development server | http://127.0.0.1:3000              | HTTP 200; ISLE GRID content                |
| API documentation          | http://127.0.0.1:8000/docs         | HTTP 200; Swagger UI                       |
| API schema                 | http://127.0.0.1:8000/openapi.json | HTTP 200; health route present             |
| API liveness               | http://127.0.0.1:8000/health       | HTTP 200                                   |
| API database readiness     | http://127.0.0.1:8000/ready        | HTTP 200; database/PostGIS query succeeded |
| Supabase Studio            | http://127.0.0.1:54323             | HTTP 200                                   |
| Supabase gateway           | http://127.0.0.1:54321             | Local stack running                        |
| PostgreSQL                 | 127.0.0.1:54322                    | Direct connection and SQL checks passed    |

The web and API development servers were started in background process groups. Their local logs and launcher PID files are `/private/tmp/islegrid-web-dev.log`, `/private/tmp/islegrid-web-dev.pid`, `/private/tmp/islegrid-api-dev.log` and `/private/tmp/islegrid-api-dev.pid`. These are temporary runtime files, not repository artifacts. Check whether ports 3000 and 8000 are occupied before starting duplicate servers. For future foreground sessions, use `npm run dev:web` and `npm run dev:api`, then Ctrl-C to stop. `npm run db:stop` stops the local Supabase stack while preserving data.

## Database verification

- Supabase startup applied `database/migrations/20261130000000_foundation.sql`.
- `npm run db:migrate` completed successfully with no pending migrations.
- A direct database query confirmed migration version `20261130000000` in `supabase_migrations.schema_migrations`.
- PostgreSQL and PostGIS version queries succeeded through the API's configured connection.
- `public.datasets` has RLS enabled, and the provenance enum contains exactly `observed`, `estimated` and `synthetic`.
- All six pgTAP tests passed, covering PostGIS, the metadata table, RLS, denied anonymous/authenticated reads and required synthetic generation methods.

No reset, hosted database operation, restricted dataset import or deployment was performed.

## Automated checks

| Check                    | Result                                                     |
| ------------------------ | ---------------------------------------------------------- |
| TypeScript tests         | 4 passed                                                   |
| Python tests             | 8 passed                                                   |
| Database pgTAP tests     | 6 passed                                                   |
| ESLint                   | Passed                                                     |
| TypeScript checks        | Passed                                                     |
| Prettier                 | Passed                                                     |
| Ruff lint and formatting | Passed                                                     |
| Local HTTP checks        | Website, docs, schema, health, readiness and Studio passed |

The production build was not rerun during this setup completion, as requested. The successful initial Webpack build remains documented in `docs/verification.md`. GitHub Actions was not triggered; the checks above were executed locally. No Git commit was created.

## Step 18: Mapping SDK (2026-12-01, branch `codex/mapping-sdk`)

**Completed**

- **`@islegrid/sdk` 0.2.0** (interface version 1.0) adds `createIsleGridClient`, which wraps the existing `/v1` client and refuses API keys in browser runtimes. It also adds layer contracts, `fetchLayer` (which never throws and returns `loading`, `ready`, `empty`, `restricted`, `unavailable` or `error`), GeoJSON helpers that preserve `data_kind`, and themes: `islegrid`, `jamaicahub`, and custom colours (for example CaribbeanHub).
- **`@islegrid/maps` 0.2.0** adds:
  - `./react`: `IsleGridMap`, `VenueMap`, `VenueLayout3D`, `EventHeatmap`, `CarnivalRouteMap`, `ParkingMap`, `SpatialAnalyticsMap`.
  - `./embed`: `mountIsleGridMap`, the `<islegrid-map>` custom element and `configureIsleGridMaps`.

  All of them share one MapLibre renderer. Existing exports are unchanged.

- **Packaging:** `npm run sdk:pack` builds ESM and `.d.ts` files and writes npm tarballs. Both tarballs installed cleanly into an empty project.
- **Isolated demo:** `examples/sdk-demo` (`npm run sdk:demo`) has the web component, the iframe embed and all seven React components. It was verified in a browser against the local API: the 12 verified venues render, labeled `estimated`.
- **Docs:** [docs/mapping-sdk.md](mapping-sdk.md).

**Checks:** `npm run check` passed (lint, typecheck, 38 TypeScript tests including 9 new SDK tests, Prettier), and `npm run build` passed. No Python or backend code changed.

**Pending and limitations**

- **Backend gaps** (documented in `docs/mapping-sdk.md`, not implemented):
  - `/v1/venues/{id}/layout` lacks layout geometry, so `VenueLayout3D` uses a 2D fallback or iframe mode.
  - `/v1/events` requires a key.
  - Parking and Carnival routes return no Jamaica features.
  - `/venues/3d` doesn't read `venueId`, `theme` or `embed` parameters.
- **Not published:** nothing is on an npm registry, and Cloudflare deployment stays postponed.
- **MapLibre worker:** each host must serve the MapLibre worker file and set `workerUrl`, as the website does with `/maplibre-worker.js`.
- **Docs:** `CLAUDE.md` and `docs/AI_WORKFLOW.md` don't exist in the repository.

**Next:** Step 19, the cofounder architecture request. Then Step 20: integrate one JamaicaHub event map using `VenueMap`, behind a feature flag.

## Data inventory audit (2026-12-01)

A read-only audit was completed: see [DATA_INVENTORY.md](DATA_INVENTORY.md) and [data-remediation-manifest.json](data-remediation-manifest.json). It found:

- **Release-ready:** boundaries, OSM roads and places, WorldPop and the Carnival 2026 retrospective.
- **Venues:** the 12 pilot venues need human verification, because they were checked by automated web research only.
- **Must stay unavailable:** events, crowds, prices, capacity, routes and gates.
- **Problems to fix:**
  - the `/v1` catalog mislabels the entertainment dataset as synthetic, and gives the ADM1 licence as CC BY 4.0 (the source states CC BY-SA 2.0, derived from OSM);
  - the intelligence API falls back to synthetic output;
  - the admin fixtures use real place names.

**Blocker:** the local database was offline, so live counts are unverified. No data was modified.

## Data label and fallback fixes (2026-12-01, branch `codex/fix-data-labels`)

- **Parish licence:** `/v1/datasets` now gives the parish (ADM1) licence as CC BY-SA 2.0, as published by geoBoundaries, and notes the upstream OpenStreetMap ODbL 1.0. It was CC BY 4.0, which was wrong.
- **Entertainment label:** `jm-entertainment-intelligence` now defaults to `estimated`, with real sources and licences. The catalog takes its label from the run actually being served, so it can't call real data synthetic, or synthetic data real.
- **Synthetic fallback:** the intelligence and festival APIs no longer fall back to `data/synthetic` silently. Synthetic demos are served only with `ISLEGRID_ALLOW_SYNTHETIC_DEMO=1`, and never when `ISLEGRID_ENVIRONMENT=production`. Without the opt-in, a missing real run returns 503.

**Checks:** Python lint and tests passed, with the database tests skipped because the database is offline. New tests cover the default-off fallback, blocking in production, and the catalog labels.

## Venue verification review (2026-12-01, branch `codex/venue-verification`)

- **New command:** `islegrid-venues review` produces a field-level evidence ledger (source, method, date, licence, reviewer, accuracy and limitations, URL reachability), review flags and a restricted QGIS GeoPackage/CSV review queue with merge proposals. See [venue-verification.md](venue-verification.md).
- **Policy:** only a named human reviewer can approve. The loader and intelligence engine now require `human_verified`, so the 12 automated pilot venues are excluded until a person reviews them. The venue pipeline version was bumped to `2026.12.01`.
- **Jamaica result:** 0 approved, 15 pending human review, 549 candidates; 27 merge proposals; all 16 evidence URLs reachable. The local intelligence run now has 0 venues.

**Next:** a human reviewer completes `review_decisions.csv`, confirming coordinates on imagery or in the field, then re-runs `review`, `build` and `islegrid-intelligence`.

## Synthetic Mobility Simulation Page & API (2026-12-01, branch `codex/simulation-page`, merged to `main`)

**Completed**

- **Demo simulation output:** Generated via `npm run simulate:demo` into `data/synthetic/simulations/demo-festival/seed20261201-e0ed49e351/` (unmodified engine; QC passed; 32 time bins of 15 min on an invented site near `0.010°N, 0.010°E`). Simulation data is kept strictly out of the database.
- **FastAPI router (`apps/api/src/islegrid_api/simulation.py`):** Added `GET /simulation/runs`, `GET /simulation/runs/latest`, `GET /simulation/runs/{run_id}`, and `GET /simulation/runs/{run_id}/download/{filename}`. Reads only from `data/synthetic/simulations/`, validates `run_id` against existing run directories (blocking path traversal), returns `503` with a helpful message when no run exists, and refuses any JSON or GeoJSON artifact whose `data_kind` is not `SYNTHETIC`. Covered by `tests/python/test_simulation_api.py`.
- **SDK client (`packages/sdk/src/simulation.ts`):** Added additive `createSimulationClient` and typed simulation response interfaces exported from `@islegrid/sdk` without modifying existing contracts. Covered by `tests/typescript/simulation-sdk.test.ts`.
- **Website route (`/simulation`):** Built in the monochrome design system (`apps/web/app/simulation/page.tsx` and `apps/web/components/simulation/*`) reusing `@islegrid/maps` (MapLibre + deck.gl with `/maplibre-worker.js`) and `EChartCanvas`.

## Real-data release (2026-12-01, branch `codex/real-data-release`)

**Built:** `islegrid-release` assembles an approved, real-data-only Jamaica release with a QGIS GeoPackage, a manifest (licences, versions, checksums, attribution, limitations) and a QA report. OSM buildings (1,023,484) and parking (380 areas, 22 points) were added from the existing pinned Geofabrik extract; the ingest pipeline version is now 2026.12.01.

**QA:** all base layers passed (0 invalid, 0 empty, 0 duplicate IDs).

**Quarantine:** 21 superseded or unsupported outputs were moved to `data/quarantine`, including the 0-venue intelligence run. Its metrics are `unavailable`.

See [REAL_DATA_RELEASE.md](REAL_DATA_RELEASE.md) for the Codex handoff.

## R05: Server-side real-data publication enforcement (2026-12-01, `main`)

**Completed**

- **Shared eligibility policy (`apps/api/src/islegrid_api/eligibility.py`):** Added `resolve_data_root`, `evaluate_record_eligibility`, `filter_eligible_records`, `is_eligible_run_analysis`, and `build_typed_unavailable_payload`. Requires `approved` status, valid provenance (`observed`, or `estimated` with documented method, units, and lineage), non-placeholder source URLs, allowed license/access, and valid WGS84 coordinates.
- **Public & partner API enforcement (`v1.py`, `intelligence.py`, `festivals.py`, `main.py`, `config.py`):**
  - Removed all synthetic runtime constants (`DEMO_VENUE_LAYOUT_3D`, `SYNTHETIC_FOOT_TRAFFIC_AGGREGATES`, `SYNTHETIC_GATE_AGGREGATES`) and disabled synthetic intelligence/festival fallbacks across all environments (`synthetic_demo_allowed()` returns `False`).
  - Bumped `CATALOG_VERSION` to `2026.12.01-r05` to invalidate prior ETags/caches and applied `Cache-Control: no-store` / `private, no-store` on unavailable responses.
  - `/v1/venues` (when no approved run exists), `/v1/analytics/hotspots`, `/v1/analytics/foot-traffic`, and `/v1/gates` now return typed `status: "unavailable"` with empty `items: []` instead of invented zeros or synthetic counts; `/v1/venues/{venue_id}/layout` returns `404` (`venue_layout_not_available`).
  - Gated `create_simulation_router()` so it mounts only in `test` or non-production with `ISLEGRID_ENABLE_SIMULATION_ROUTER=1`.
  - Added `ISLEGRID_DATA_DIR` (`resolve_data_root`) to prevent stale worktree data reads.
- **Internal admin store & seeding (`internal.py`, `scripts/seed-development.py`):**
  - Disabled synthetic venue/dataset/release seeding in `InternalStore` outside `environment == "test"` and enforced `evaluate_record_eligibility` in `publish_release` to block publishing synthetic or placeholder-source records outside `test`.
  - Gated `scripts/seed-development.py` behind `--allow-test-seed` or `ISLEGRID_ALLOW_TEST_SEED=1`.
- **Web workbench & explorer (`apps/web/lib/workbench/datasets.ts`, `data-workbench.tsx`, `apps/web/lib/explorer/config.ts`):** Removed `jam-synthetic-activity`, `jam-restricted-fixture`, and `jam-synthetic-demo-points` from runtime catalogs, leaving only observed reference data.
- **Supabase / PostGIS RLS (`database/migrations/20261201000000_publication_eligibility.sql`):** Added additive migration enforcing `data_kind in ('observed', 'estimated')` on public datasets (`datasets_no_public_synthetic`) and tightening `published_read` RLS policies across `public.datasets` and all 13 public-readable geospatial tables to require `verification_status = 'verified'` and non-synthetic `data_kind`, keeping unverified/disputed candidates restricted to `service_role`.
- **SDK contracts (`packages/sdk/src/v1.ts`):** Added typed `status?: 'ok' | 'unavailable'`, `reason?`, and `unavailable_metrics?` fields on `V1CollectionResponse`, `V1ItemResponse`, and `V1GeoJsonCollection`.
- **Reversible cleanup script (`scripts/cleanup-non-approved-data.py`):** Dry-run scan confirmed `0` synthetic runtime artifacts in `data/` and `1` stale static export (`apps/web/out`, 5.77 MB); applied reversible backup to `/Users/terrellknutt/Desktop/islegrid-backup/r05-cleanup-20261202T044551Z/MANIFEST.json` (`raw_evidence_touched: false`).

**Blockers & unrun checks**

- `.venv/bin/python` symlinks outside the sandboxed workspace, so `npm run lint:python`, `npm run test:python`, and `npm run db:test` could not run inside the agent shell and must be executed in a local terminal.
- Local PostgreSQL/Supabase was not running during R05; no destructive DB migrations were executed.

## Frontend UX Architecture & Real-Data Alignment (2026-12-02)

- **Shared monochrome UX primitives (`apps/web/components/`):** Added `AppHeader` (unified responsive header + full-viewport keyboard-accessible mobile drawer), `FilterChipsBar` (active filter chips + one-click reset), `SubTabs` (WAI-ARIA keyboard-navigable sub-tabs), `SideDrawer` (`Escape`/backdrop dismiss), and `PaginationBar` (`10/25/50` rows per page).
- **Real-data compliance across all public and admin routes (`docs/DATA_POLICY.md`):**
  - `/venues/3d` (`venue-3d-explorer.tsx`): Removed hardcoded `FICTIONAL_DEMO_VENUE`. Queries real approved venues from `/v1/venues` and `/v1/venues/{venue_id}/layout`, displaying verified 2D metadata (if present) and an honest **3D layout unavailable** evidence checklist when no operator-approved 3D plan exists.
  - `/explore` (`country-explorer-workspace.tsx`, `country-dashboard.tsx`, `country-selector.tsx`): Removed `createMockExplorerClient` runtime import and the `"Mock API response state"` switcher; uses `createLiveExplorerClient()` exclusively (observed Natural Earth 1:10m boundaries only when API is unreachable) and added searchable market filtering.
  - `/admin` (`admin-console.tsx`): Removed `SAMPLE_CSV` / `SAMPLE_GEOJSON` fixture rows, `example.org/islegrid-fixture` defaults, and the `synthetic` provenance option from operational venue/upload forms (defaults to `observed` with header-only templates).
  - `/data`, `/intelligence`, `/carnival`, `/simulation`: Adopted unified `AppHeader`, active `FilterChipsBar` + unified reset, `Source & license` provenance `SideDrawer`, paginated `AttributeTable`, and chart group `SubTabs` on `/simulation`.
- **Checks:** `npm run format`, `npm run check` (ESLint 0 warnings, strict TypeScript, Vitest, Prettier), and `npm run build` (Next.js static build across all 11 routes) passed. Desktop (`1440×900`), mobile (`390×844` including mobile drawer open/close via `Escape`), and keyboard flows were verified in the browser. No deployment performed.

## Isometric 3D Venue Mapping Experience (2026-12-02)

- **Component (`apps/web/components/venues/isometric-venue-map.tsx`) & Route (`/venues/3d`):**
  - Built a commercial-grade, embeddable isometric 3D architectural venue map powered by MapLibre GL JS (`pitch: 56°`, `bearing: -32°`, narrow telephoto `26°` vertical FOV) consuming Claude Code's real `venue-exteriors-3d` OpenStreetMap footprints (`GET /v1/venues` and `GET /v1/venues/{venue_id}/layout`) and opportunistic `/v1/analytics/hotspots` heatmap layers.
  - Features clean white and light-grey extruded buildings with directional lighting, soft architectural ground shadows, surrounding street context, smooth camera transitions (`easeTo`), clickable building details (area m², disclosed estimated height, ODbL 1.0 license), minimal floating controls (`+`/`−`, `3D`/`2D`, `↻ Rotate 45°`, `⌖ Reset`, `⛶ Fullscreen`), expandable `Layers` popover, and a `Brand & Embed` white-label popover (`ISLE GRID` light architectural, `ISLE GRID Dark`, `JamaicaHub`, and `Custom Client` with live accent picker and copyable `<islegrid-map>` embed snippet).
  - Unavailable interior and safety-critical layers are hidden gracefully without disabling the map or flooding the canvas with warnings; height estimation and ODbL 1.0 attribution remain cleanly disclosed in a compact bottom-left pill and expandable provenance panel.

## Layout De-Congestion & Seamless Dot-Matrix Country Morph (2026-12-02, branch `codex/ui-polish-and-dot-morph`)

- **Seamless dot-matrix country morph (`apps/web/lib/geo/dot-matrix-engine.ts`, `apps/web/components/hero.tsx`):**
  - Restored particle-to-particle country morphing on the homepage Hero by transitioning `DotMatrixEngine` between each featured Caribbean territory's real bounding box (`focus: true`), and refined `morphTo()` so denser target silhouettes spawn from spatially corresponding dots in the previous country instead of popping in from opacity zero.
  - Preserved `prefers-reduced-motion` support, `Play` / `Pause`, manual territory selection indicators, and added a subtle `Full region` / `Country morph` toggle.
- **Cross-site congestion reduction (zero feature removal):**
  - **Datasets (`/data`):** Simplified `AttributeTable` to 5 high-priority columns (`Feature`, `Region`, `Category`, `Metric`, `Provenance`) with expandable inline record details (`Record ID`, `Date`, `Coordinates EPSG:4326`, `Notes`) and pagination.
  - **Intelligence (`/intelligence`):** Organized the workspace below the visible provenance banner, 7 view tabs, and filter chips into 3 calm `SubTabs` (`Map & Spatial View`, `Analytical Charts`, `Tables, Definitions & Exports`).
  - **Carnival (`/carnival`):** Organized the workspace below the visible provenance banner, filters, and KPI strip into 3 focused `SubTabs` (`Map & Corridor Layers`, `Catchments, Parking & Overlap`, `Provenance & Exports`).
  - **Simulation (`/simulation`):** Grouped the 4 bottom technical panels into 3 `SubTabs` (`QC Checks & Calibration`, `Scenario Parameters`, `Permitted Downloads`) while keeping the permanent synthetic banner visible at the top and on every map and chart card.
  - **Admin (`/admin`):** Added `FilterChipsBar` with one-click reset to the Venues & Pins directory.
- **Scope:** Frontend-only in isolated worktree (`codex/ui-polish-and-dot-morph`); not merged to `main`, not pushed to `main`, and not deployed.

## Venue 3D layout pilot (2026-12-02): stopped, layout unavailable

- **Precondition not met:** the pilot needs one approved Jamaican venue with written operator permission. The latest review (`data/processed/observed/jm/venue-review/20261202T043756Z`) has 0 approved venues, 15 pending human review and 549 candidates. No operator permission, licensed footprint, surveyed dimensions, elevations, site or floor plans, or approved facility, parking or access data is on file.
- **Result:** nothing was selected, acquired, extruded or exported. No geometry was inferred, and no concept images were used. No Blender model was made. No 2D venue can be delivered either, because none is approved. Every venue's layout status stays **unavailable**, which matches `/v1/venues/{id}/layout` and the `/venues/3d` page.
- **Unblock:**
  1. A named reviewer approves a venue in `review_decisions.csv`.
  2. The venue's operator gives written permission and supplies plans or surveyed dimensions.
  3. The pilot then validates them in QGIS (EPSG:4326 anchor, EPSG:3448 local metric) and exports them through the venue pipeline, with an operator review sheet.
- **Checks:** no new geometry was produced. The existing geometry tests pass: Python venue/geometry/layout tests 22 passed, and `tests/typescript/venue-3d.test.ts` 6 passed. The TypeScript test was run against the uncommitted working tree. No frontend files were edited and nothing was deployed.

## Automated verification and 3D exteriors (2026-12-02, development policy rev. 03)

- **Policy change:** routine venue approval is now automated and evidence-based ([DATA_POLICY.md](DATA_POLICY.md) rev. 03). Human review is only for evidence conflicts, restricted information, safety-critical layouts and the final commercial release.
- **Jamaica review `20261202T075128Z`** (564 records): **340 `auto_verified`** (confidence 0.75–0.95, mean 0.77), 64 `needs_human_review` (coordinate, duplicate or status conflicts), 160 `candidate`, 0 human-approved. Outputs are `verified_venues.gpkg` / `.geojson` and the full queue with confidence, method, reasons, collection date and coordinate accuracy (OSM point ±30 m).
- **Intelligence `129647c4fc-e2026.11.30`** (estimated): 340 venues, 21 DBSCAN clusters, 208 H3 cells (res 8), KDE peak 4.28 venues/km², parish accessibility. Event, price and seasonality metrics stay **unavailable**: there are 0 sourced event listings.
- **3D exteriors `20261202T075233Z`:** Catherine Hall Sports Complex, Trelawny Stadium, National Stadium, Montego Bay Convention Centre and New Mas Camp. Each has real OSM footprints, roads and parking within 250 m, a WGS84 anchor and EPSG:3448 local coordinates, a manifest and an operator review sheet. All heights are **estimated by building type** (no measured heights in the source). The venue's own footprint was matched for 2 of 5. For the stadiums, the venue point lies more than 25 m from any footprint, so no footprint is matched to them. Interiors, gates, exits, capacity and occupancy stay unavailable.
- **Automation:** `uv run islegrid-venues build --country JM`, then `uv run islegrid-venues review --country JM --check-urls`, `uv run islegrid-intelligence` and `uv run islegrid-venues exterior3d`.
- **Checks:** all Python tests pass except `test_intelligence_api.py::test_entertainment_intelligence_endpoint_and_filters`, an API test that was already failing (see the handoff). Ruff passes.
- **Handoff to Codex/Gemini:**
  1. The API should serve `venue-review/LATEST/verified_venues.geojson` and show `verification_label` and `verification_confidence`, never the word "approved" for auto records.
  2. Mount `venue-exteriors-3d/LATEST/buildings_3d.geojson` as a MapLibre `fill-extrusion` on `height_m`, with an "estimated height" legend.
  3. Update the API eligibility gate to accept `auto_verified`.
  4. Fix the stale API test.
  5. `islegrid-venues load` (PostGIS) still loads human-approved records only; extend it once Docker or Supabase is running.

## Backend: Carnival evidence, 2027 projection and foot-traffic import path (2026-12-02, Claude)

- **Carnival 2026:**
  - **Events:** 50 sourced events, 20 mapped and 43 with listed prices.
  - **Closures:** 17 JCF closure segments with time windows. They are historical (12 Apr 2026), not routes, and no route geometry exists.
  - **Run:** `20261202T124925Z`, served by `/intelligence/festivals/jamaica-carnival-2026` and `/v1/events`.
- **Carnival 2027:**
  - **Confirmed:** Road March on 4 Apr 2027.
  - **Projection:** 49 projected events (estimated), peak 3 Apr 2027. It is served by the new endpoint `/intelligence/festivals/jamaica-carnival-2027/projection`.
  - **Refresh:** `npm run festival:project-2027`.
- **Parking fix:** `/v1/parking` read a layer that does not exist, so it returned 0. It now returns the 211 OSM parking features.
- **Foot traffic:** still unavailable, because no real counts exist. A validated import path is in place: `npm run mobility:validate`.
- **Details:** schemas, the screen audit, blockers and commands are in [BACKEND_HANDOFF.md](BACKEND_HANDOFF.md).
- **Tests:** 111 Python tests pass.
- **PostGIS:** loaded into local Supabase with `npm run db:load-operational`: 340 venues, 39 events and 380 parking areas. The load is idempotent and limited to loopback databases. Ticket prices and the 11 events without a published end time were not loaded.
  - **Visibility:** the `anon` role sees nothing until the dataset is published.
  - **Schema drift:** the local database also has two migrations from another branch; see [BACKEND_HANDOFF.md](BACKEND_HANDOFF.md) §8.
- **Next:** switch `/v1/venues`, `/v1/events` and `/v1/parking` to read from PostGIS (Codex), and add base-map overview layers.

## Frontend Real-Data Continuation & Public Simulation Retirement (2026-12-02, branch `codex/real-data-frontend`)

- **Public simulation retired from normal user journeys:**
  - Removed `/simulation` from `AppHeader`, `SiteHeader`, `SiteFooter`, homepage workspace directory, and Mobility card.
  - Replaced `apps/web/app/simulation/page.tsx` with a calm retired-route page directing users to verified observed/estimated workspaces (`/intelligence`, `/carnival`, `/venues/3d`, `/data`); kept SDK types and isolated tests intact.
  - Updated homepage `FactStrip` and `PROVENANCE` copy to drop `synthetic` (`Observed and estimated — source-backed on every record`).
- **Carnival 2026 historical status & 2027 projection (`carnival-workspace.tsx`):**
  - Explicitly badged Carnival 2026 closures as **Historical · 12 Apr 2026 closures expired** (never active) and disclosed foot-traffic measurements as `unavailable`.
  - Connected `GET /intelligence/festivals/jamaica-carnival-2027/projection` into a collapsible **Carnival 2027 outlook (Projected, not announced)** card (confirmed Road March `2027-04-04`, 49 projected events, peak `2027-04-03`).
- **3D Venues & Entertainment Intelligence honest labeling & zoom-dependent detail (`isometric-venue-map.tsx`, `entertainment-dashboard.tsx`):**
  - Added zoom-dependent visibility thresholds (`arch-admin-boundaries-line` `0–14.5`, `osm-streets-layer` `minzoom: 10`, `arch-buildings-3d` / shadows / outlines `minzoom: 14`) so Jamaica stays legible from regional zoom down to street level without loading national buildings at once.
  - Renamed heatmap controls to **Venue density (H3 res 8)** (never "live crowds"); handled missing heights as flat `0.4 m` footprints and WebGL failures with a 2D coordinate fallback card.
  - Updated `/intelligence` KPIs to display `Unavailable` when `event_listings === 0` or `median_price_jmd === null` instead of `0`.
- **Dataset Workbench (`/data` — `data-workbench.tsx`):** Wired live `GET /v1/venues?country=JM&limit=200` and `GET /v1/parking?country=JM&limit=200` layers alongside observed Natural Earth 1:10m boundaries with graceful loading/unavailable status.
- **Checks & Live Browser QA (`1440×900` on `http://127.0.0.1:3000`):**
  - `npm run format`, `npm run check` (`eslint --max-warnings 0`, strict TypeScript across all workspaces, Vitest, Prettier), and `npm run build` (all 11 Next.js routes) passed.
  - Live browser verification confirmed zero console errors across `/`, `/data`, `/carnival`, `/intelligence`, `/venues/3d`, and `/simulation`:
    - `/` — No `Simulation` link in header, footer, or directory; `FactStrip` shows `2 classes (Observed and estimated)`; Hero dot-matrix morph verified (`Jamaica` → `Cuba`).
    - `/data` — `Jamaica Venues (200) [observed]` loaded live (`200 / 200 features`, auto-filtered to `Country: Jamaica`); `/v1/parking` returned 0 on the already-running pre-`e0cb823` local FastAPI process (handled gracefully).
    - `/carnival` — `Historical · 12 Apr 2026 closures expired` badge, `Foot-traffic measurements are unavailable` notice, and all 3 workspace sub-tabs verified; `/intelligence/festivals/jamaica-carnival-2027/projection` returned `404` on the pre-`e0cb823` local API process (handled gracefully).
    - `/intelligence` — `340` auto-verified venues loaded; `Event listings` and `Median price` display `Unavailable` (not `0`); `Venue density · Res 8` labeled honestly.
    - `/venues/3d` — Isometric 3D map verified with `Venue density` pill, `Venue density (H3 res 8)` and `Admin boundaries (1:10m)` inside `Layers +`, and zoom-dependent visibility thresholds.
    - `/simulation` — Calm retired-route notice verified with links to real-data workspaces.
- **Scope:** Frontend-only on isolated branch `codex/real-data-frontend` (worktree `/Users/terrellknutt/Desktop/islegrid-platform-real-data`); not merged to `main`, not pushed, not deployed.

## Integration & Release Verification (`2026-12-02`, branch `codex/release-integration-20261202`)

- **Reconciliation:** Created scoped integration branch `codex/release-integration-20261202` combining Claude's backend/data release (`e0cb823`, [BACKEND_HANDOFF.md](BACKEND_HANDOFF.md)), `@islegrid/sdk` & `@islegrid/maps` `0.3.0` packaging (`080c26e`), 3D map style-reset/nav fixes (`9708d22`), and Antigravity's real-data frontend & simulation retirement (`4a24299`, `codex/real-data-frontend`). Preserved all work without merging or pushing `main`.
- **Simulation removal & deprecation:** Replaced fictional `SYN-JM-DEMO-001` in `examples/sdk-demo/react.tsx` with real `auto_verified` venue `684fc404-9f72-5f1b-8989-c9776dac642b` (Montego Bay Convention Centre), marked `createSimulationClient` (`packages/sdk/src/simulation.ts`) `@deprecated` (excluded from `0.3.0` tarballs; `/simulation/*` unmounted in production), and confirmed `/simulation` renders a retired-route notice with zero nav links.
- **Checks run on integration branch:** `npm run sdk:pack` (`0.3.0` tarballs verified clean of fixtures), `node scripts/verify-host-app.mjs` (`HOST_VERIFY_PASS`), `python3 -m py_compile apps/api/src/islegrid_api/v1.py`, `npm run format`, `npm run check` (ESLint 0 warnings, `tsc` 3 workspaces, Vitest 8 files / 41 tests, Prettier), and `npm run build` (11/11 routes).
- **Untested / sandbox-blocked (run locally):** Live post-`e0cb823` FastAPI (`127.0.0.1:8000`) + Next.js (`127.0.0.1:3000`) E2E browser check (including mobile viewport), `npm run lint:python`, `npm run test:python` (111 passed on `e0cb823` per Claude handoff), and `npm run db:test` on local Supabase.
- **Track verdicts:** Recorded in [RELEASE_GATE.md](RELEASE_GATE.md) — Public geography & exterior maps **PASS** (code/artifacts) / **BLOCKED** (PostGIS API cutover, live local re-check, and commercial human sign-off); Restricted event layouts **BLOCKED** (no operator-approved plans); Foot-traffic/live measurements **BLOCKED** (no licensed counts; non-blocking for public geography).
