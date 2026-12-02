# ISLE GRID Data Policy (Revision 02 — Mandatory)

This policy is binding across the entire repository, every runtime surface, and every AI coding agent (Codex, Claude Code, Antigravity). It supersedes any legacy demonstration or synthetic-fallback instructions from earlier build steps and works alongside [data governance](data-governance.md) and the [pre-integration release gate](RELEASE_GATE.md).

## 1. Real-Data Publication Standard

- **Public and normal operational data MUST be real, source-backed, approved, and legally redistributable.**
- Every published venue, boundary, route, event listing, parking record, and dataset must carry verifiable provenance, license/redistribution rights, CRS (`EPSG:4326` interchange; documented projected CRS such as `EPSG:3448` for Jamaica distance/area calculations), collection/verification date, and approval status.
- **Record lifecycle separation:** Keep `candidate`, `approved`, `rejected`, and `quarantined` records strictly separated. Only `approved` records may cross the server-side publication boundary into public APIs, exports, caches, tiles, SDK feeds, or partner integrations.

## 2. Permitted Estimates

- **Estimated metrics are allowed ONLY when derived from approved real inputs** using a documented, reproducible method.
- Every estimated output must explicitly declare:
  - `data_kind: "estimated"`
  - Input lineage (approved real sources)
  - Method / parameters and spatial/temporal units
  - Geographic and temporal coverage
  - Known limitations, sample bias, and uncertainty
- Never infer attendance, crowd counts, or foot traffic from event listings, and never infer spending from ticket prices.

## 3. Prohibition on Synthetic, Mock, Sample, or Demo Runtime Data

- **Never generate, silently fall back to, publish, or reclassify fake, mock, demo, or synthetic data** in:
  - Public web routes and dashboards
  - Admin operational databases and publishing workflows
  - Runtime database seeds
  - API responses (`/v1/*`, `/intelligence/*`, `/festivals/*`, `/internal/*`)
  - Exports (CSV, GeoJSON, GeoPackage, GeoTIFF), caches, or map tiles
  - Published `@islegrid/sdk` / `@islegrid/maps` packages and public integration examples
  - JamaicaHub / CaribbeanHub or other partner feeds
- **Isolated test fixtures only:** Deterministic synthetic fixtures are permitted solely inside isolated test paths (`tests/` or explicit test-only harnesses) and must be excluded from runtime servers, static exports, package builds, and integration feeds. Existing simulation engines remain archived/isolated for research and unit testing unless fed authorized real observations.

## 4. Honesty on Missing Evidence & Safety-Critical Geometry

- **Unknown attributes remain `null`** (never guessed, interpolated, or backfilled with placeholder text).
- **Missing or uncollected metrics display `unavailable`** with the required acquisition/verification evidence — **never `0`** unless zero was actually measured.
- **Safety-critical venue geometry** (3D building heights, interior layouts, capacities, entrances, accessibility routes, and emergency exits) MUST NOT be published for real navigation unless backed by verified, operator-approved venue plans. If only a verified point coordinate exists, show the 2D location with layout marked unavailable.

## 5. Product, Design & Operational Guardrails

- **Preserve all original features and the monochrome design system:** Reduce visual density through progressive disclosure (tabs, dropdowns, collapsible panels, drawers), never by deleting capabilities or dropping provenance/methodology details.
- **Multi-agent discipline:** Maintain one editor per shared checkout, or use separate Git worktrees with explicit non-overlapping file ownership and serialized merges.
- **Deployment restraint:** Cloudflare Pages deployment remains postponed until the [release gate](RELEASE_GATE.md) passes; retain CI and local verification workflows (`localhost` + local PostGIS). Never commit credentials, personal location traces, or restricted datasets.
