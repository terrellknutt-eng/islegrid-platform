# ISLE GRID Data Policy (Revision 03 — Mandatory)

This policy is binding across the entire repository, every runtime surface, and every AI coding agent (Codex, Claude Code, Antigravity). It supersedes any legacy demonstration or synthetic-fallback instructions from earlier build steps and works alongside [data governance](data-governance.md) and the [pre-integration release gate](RELEASE_GATE.md).

## 1. Real-Data Publication Standard

- **Public and normal operational data MUST be real, source-backed, approved, and legally redistributable.**
- Every published venue, boundary, route, event listing, parking record, and dataset must carry verifiable provenance, license/redistribution rights, CRS (`EPSG:4326` interchange; documented projected CRS such as `EPSG:3448` for Jamaica distance/area calculations), collection/verification date, and approval status.
- **Record lifecycle separation:** Keep `candidate`, `auto_verified`, `approved`, `needs_human_review`, `rejected`, and `quarantined` records strictly separated. During development, `approved` (human) and `auto_verified` (automated, source-backed) records may cross the server-side publication boundary into APIs, exports, caches, tiles and SDK feeds. Partner integrations and the final commercial release still require `approved`.
- **Automated evidence-based verification (Revision 03, 2026-12-02):** a record is `auto_verified` when it scores at least 0.7 on identity, licensed provenance, category and independent evidence, and has no coordinate, duplicate or status conflict. It must carry its confidence, method, reasons, source references, collection date and coordinate accuracy, and be labeled "automatically verified (source-backed)", never "human-approved". Conflicts go to `needs_human_review`; weak or unprovenanced records stay `candidate` and are never shown as verified. Unverifiable records never stop the pipeline.
- **Human review is reserved for** unresolved evidence conflicts, restricted information, safety-critical layouts and the final commercial release.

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
- **Safety-critical venue geometry** (interior layouts, capacities, entrances, accessibility routes, and emergency exits) MUST NOT be published unless backed by verified, operator-approved venue plans. **Exterior 3D context** may use licensed public footprints (e.g. OSM, ODbL) without operator permission. Where no measured height exists, heights are estimated by building type, labeled `height_source = estimated_by_building_type`, and are for illustrative visualization only, never navigation. If only a verified point coordinate exists, show the 2D location with layout marked unavailable.

## 5. Product, Design & Operational Guardrails

- **Preserve all original features and the monochrome design system:** Reduce visual density through progressive disclosure (tabs, dropdowns, collapsible panels, drawers), never by deleting capabilities or dropping provenance/methodology details.
- **Multi-agent discipline:** Maintain one editor per shared checkout, or use separate Git worktrees with explicit non-overlapping file ownership and serialized merges.
- **Deployment restraint:** Cloudflare Pages deployment remains postponed until the [release gate](RELEASE_GATE.md) passes; retain CI and local verification workflows (`localhost` + local PostGIS). Never commit credentials, personal location traces, or restricted datasets.
