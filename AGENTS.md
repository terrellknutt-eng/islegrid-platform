# ISLE GRID engineering rules

ISLE GRID is an independent Caribbean geospatial data and intelligence company.
This file applies to the entire repository and every AI coding agent working here.

**Mandatory references:** Read [docs/DATA_POLICY.md](docs/DATA_POLICY.md), [docs/RELEASE_GATE.md](docs/RELEASE_GATE.md), and [docs/PROJECT_STATUS.md](docs/PROJECT_STATUS.md) (plus `CLAUDE.md` and `docs/AI_WORKFLOW.md` if present) before editing.

## Architecture

- `apps/web`: Next.js App Router, TypeScript, Tailwind CSS. Keep the initial site a foundation until product work is requested.
- `apps/api`: FastAPI; configuration through validated settings, PostgreSQL through psycopg, managed services through Supabase.
- `packages/maps`: MapLibre GL JS and deck.gl helpers. Load WebGL only on the client; Three.js is reserved for future 3D work.
- `packages/sdk`: framework-independent, typed HTTP contracts and clients. Never import server secrets or browser-only modules.
- `pipelines`: installable Python package for offline spatial processing using GeoPandas, Pandas, Shapely, Rasterio and NumPy.
- `database/migrations`: canonical, ordered SQL migrations. `supabase/migrations` is a symlink to this directory; do not duplicate migrations.
- `data/raw`, `data/processed`, `data/synthetic`: ignored local data, separated by lifecycle and provenance. Consult `docs/data-governance.md`.
- `gis`: GIS workflows and project guidance; `docs`: architecture and operations; `tests`: Python and TypeScript tests.
- Apache ECharts is available in the web workspace for future analytics.

## Development

1. Read repository documentation and applicable nested instructions before changes. Preserve unrelated user changes.
2. Use Node 22, npm workspaces and the committed `package-lock.json`; use Python 3.12, uv workspaces and the committed `uv.lock`. Install with `npm ci` and `uv sync --locked --all-packages`.
3. Keep TypeScript strict. Keep dependencies in their owning workspace. Commit lockfile updates with dependency changes.
4. Keep UI, API, SDK, map rendering and offline processing boundaries explicit. Do not introduce infrastructure or product features speculatively.
5. Validate external inputs. Use parameterized SQL, bounded requests and explicit CORS origins. Never log credentials, tokens, precise personal locations or sensitive payloads.
6. Browser code may only use Supabase publishable/anon keys. Secret/service-role keys bypass RLS and must remain server-only. Authorization is required before any business-data endpoint ships; health endpoints are the only public API in this scaffold.
7. New database tables require RLS, least-privilege grants and tested policies. Never edit an applied migration; add another. Never reset or migrate a remote database without explicit authorization.
8. Use small, reviewable changes and `codex/` branches when creating a branch. Maintain one editor per shared checkout, or use separate Git worktrees with non-overlapping file ownership and serialized merges. Do not commit or push unless requested. Never change global Git configuration.
9. Preserve all original features and the monochrome design system; compact the UI through progressive disclosure (tabs, dropdowns, collapsible panels, drawers), never by removing features or provenance.
10. Keep Cloudflare Pages deployment postponed until [docs/RELEASE_GATE.md](docs/RELEASE_GATE.md) passes; retain CI and local verification (`localhost` + local PostGIS).
11. Run `npm run check`, `npm run build`, `npm run lint:python`, and `npm run test:python` for relevant changes. For schema changes run `npm run db:test` on local Supabase. Report checks that cannot run; never describe unrun checks as passing.
12. Add meaningful behavior tests for new logic and regression tests for fixes. Update setup docs and `.env.example` templates when configuration changes.

## Non-negotiable data rules

Full binding policy: [docs/DATA_POLICY.md](docs/DATA_POLICY.md) (Revision 03).

- **Real, source-backed operational data (automated verification):** Routine geographic records may be published when either human-`approved` or `auto_verified` (automated evidence score >= 0.7 on identity, licensed provenance, category, and independent evidence, with no coordinate/duplicate/status conflict). `auto_verified` records MUST be labeled `"automatically verified (source-backed)"` with confidence and method — never `"human-approved"`. Human review is reserved for unresolved evidence conflicts (`needs_human_review`), restricted data, safety-critical interior layouts, and final commercial release.
- **No fake, mock, demo, or synthetic runtime data:** Never generate, silently fall back to, publish, or reclassify fake, mock, demo, or synthetic data in public UI, admin operational records, runtime seeds, API responses, exports, caches, tiles, package builds, or partner/JamaicaHub feeds.
- **Isolated test fixtures only:** Deterministic synthetic fixtures are restricted to isolated test paths and must be excluded from runtime, package builds, static exports, and integration feeds.
- **Honest nulls, exterior 3D context & unavailable states:** Unknown attributes remain `null`; missing optional attributes must not disable unrelated venue map features; uncollected metrics display `unavailable`, never `0` unless measured. Safety-critical interior layouts (capacities, entrances, accessibility routes, emergency exits) require verified, operator-approved plans; illustrative 3D exterior context may use licensed public footprints (e.g. OSM ODbL) with heights explicitly labeled `height_source = estimated_by_building_type`.
- **Provenance & lineage:** Every dataset declares exactly one of `observed`, `estimated`, or isolated `synthetic`, with source URI, license, CRS (`EPSG:4326` interchange; documented projected CRS for distance/area), timestamps, verification evidence, and status (`candidate`, `auto_verified`, `approved`, `needs_human_review`, `rejected`, `quarantined`). Synthetic data never becomes observed through processing.
- **Secrets & privacy:** Never commit credentials, personal location data, or restricted datasets, even as fixtures, screenshots, logs, notebooks, or Git LFS objects. Inspect `git diff --cached` before any authorized commit.
