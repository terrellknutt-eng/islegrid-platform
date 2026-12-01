# ISLE GRID data inventory and audit

Audit date: 2026-12-01, against `main` at `b87f018`. The audit was **read-only**: no data, database or frontend was modified. Proposed actions are listed in [data-remediation-manifest.json](data-remediation-manifest.json), which is machine-readable with paths, counts and keep/quarantine/remove/fix actions.

This audit followed `AGENTS.md` and `docs/data-governance.md`. `CLAUDE.md` and `docs/AI_WORKFLOW.md` do not exist in the repository.

## 1. Summary

| Class                    | Datasets               | Key point                                                                                                     |
| ------------------------ | ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| Authoritative reference  | 4                      | Boundaries (geoBoundaries JM ADM0/ADM1 and HT ADM0; Natural Earth for display)                                |
| Observed (crowd-sourced) | 5 local extracts       | OpenStreetMap via Geofabrik (ODbL) and OurAirports                                                            |
| Real-derived estimate    | 3                      | WorldPop 2020, Jamaica Carnival 2026 analysis, entertainment intelligence (12 venues, 0 events)               |
| Candidate / unverified   | 2,737 venue candidates | JM 564 (12 automated-verified), DO 1,057, HT 879, BS 237                                                      |
| Synthetic / demo         | 10 sources             | Simulation demo, API constants, admin fixtures, workbench fixtures, mock explorer API, 3D demo venue, DB seed |
| Unknown                  | 1                      | Live database contents. The database was offline, so they could not be checked.                               |

Only boundaries, OSM roads and places, WorldPop (labeled estimated) and the Carnival 2026 retrospective are ready for a first release. The 12 venues become releasable only after human verification. Every event-, crowd-, price- and capacity-based analysis must stay unavailable.

## 2. Local data assets (`data/`, git-ignored; 389 MB raw, 123 MB processed)

Every raw download has a manifest with URL, licence, SHA-256, size and acquisition time (all acquired 2026-11-30).

| Source                                                                               | Class         | Licence                                     | Coverage / time                              | SHA-256                        | Records                         | Verification                                 | Action                                            |
| ------------------------------------------------------------------------------------ | ------------- | ------------------------------------------- | -------------------------------------------- | ------------------------------ | ------------------------------- | -------------------------------------------- | ------------------------------------------------- |
| geoBoundaries JAM ADM0                                                               | Reference     | Public Domain                               | Jamaica outline, 2014                        | `f68c92adbe67`                 | 1                               | QC passed                                    | Keep                                              |
| geoBoundaries JAM ADM1                                                               | Reference     | **CC BY-SA 2.0 stated; OSM-derived (ODbL)** | 14 parishes, 2011                            | `4bc230ff945b`                 | 14                              | QC passed; ISO codes match                   | Fix licence label                                 |
| geoBoundaries HTI ADM0                                                               | Reference     | ODbL 1.0                                    | Haiti outline                                | `58bf57fa6bfb`                 | 1                               | —                                            | Keep internal                                     |
| Natural Earth map units (`apps/web/lib/geo/caribbean-units.json`)                    | Reference     | Public domain                               | 30 Caribbean units, 1:10m, simplified 0.003° | `57da82be755f`                 | 30                              | Committed                                    | Keep (display only)                               |
| OSM Jamaica, pinned 2026-11-01 (PBF)                                                 | Observed      | ODbL 1.0                                    | Jamaica                                      | `4349f8c22d66`                 | 63,439 roads; 2,391 places      | QC "needs review" (1 upstream duplicate way) | Keep                                              |
| OSM Jamaica, latest 2026-11-29 (PBF)                                                 | Observed      | ODbL 1.0                                    | Jamaica                                      | `1018af01d632`                 | Source of the venue candidates  | MD5 verified                                 | Keep                                              |
| OSM Jamaica Shapefile and GeoPackage                                                 | Observed      | ODbL 1.0                                    | Same content as the PBF                      | `795b770d35af`, `512e7ce8e7e9` | 63,391 roads; 2,568 POIs        | Format tests only                            | **Remove local copies** (~205 MB; manifests kept) |
| OSM Bahamas, Haiti and Dominican Republic                                            | Observed      | ODbL 1.0                                    | 2026-11-29 snapshots                         | `536cfeb1f661`, `a7cfa23fc0d8` | Candidates only                 | —                                            | Keep internal                                     |
| OurAirports (JM rows)                                                                | Observed      | Unlicense                                   | Pinned commit                                | `50cce6903579`                 | 27                              | QC passed                                    | Keep (unused)                                     |
| WorldPop 2020, JAM, 100 m                                                            | **Estimate**  | CC BY 4.0                                   | Unconstrained, not UN-adjusted               | `f768e63ffc59`                 | 1,357,749 cells; ~2.78 M people | QC passed                                    | Keep, labeled estimated                           |
| Jamaica venue candidates (latest build)                                              | Candidate     | ODbL 1.0                                    | Jamaica                                      | build `i22b6b3fa`              | 564                             | 552 unverified; 12 automated                 | Keep internal                                     |
| BS / DO / HT venue candidates                                                        | Candidate     | ODbL 1.0                                    | —                                            | —                              | 237 / 1,057 / 879               | 0 verified                                   | Keep internal                                     |
| Superseded builds (3 JM, 1 each BS/DO/HT, 3 Carnival runs, 1 empty intelligence run) | —             | —                                           | —                                            | —                              | —                               | Stale                                        | **Remove**                                        |
| Entertainment intelligence `7dd0c90bdf`                                              | Estimate      | Derived                                     | Jamaica                                      | —                              | 12 venues, 0 events             | —                                            | Keep internal                                     |
| Jamaica Carnival 2026 `20261201T053433Z`                                             | Estimate      | Cited press/JCF facts + ODbL + CC BY        | 11–12 Apr 2026                               | —                              | 3 events, 6 closures, 0 routes  | Sourced                                      | Keep                                              |
| Synthetic mobility demo                                                              | **Synthetic** | —                                           | Invented site at 0°N 0°E                     | seed 20261201                  | Aggregates only                 | QC passed                                    | Keep (demo)                                       |

**Exposure:**

- The website and API read processed outputs from disk. The **running local API** reads data from another worktree (`~/.codex/worktrees/isle-sandbox/islegrid-platform/data`). That copy still contains the deleted synthetic intelligence demo (80 invented venues, 900 events), and the API falls back to it whenever no complete real run exists.

## 3. Committed fixtures, seeds and hardcoded data

| Location                                               | Class                        | Content                                                                                                                                                                                 | Exposure                                                                         | Action                                            |
| ------------------------------------------------------ | ---------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------- |
| `apps/api/src/islegrid_api/v1.py` catalog              | Mixed                        | 6 hardcoded dataset entries. **`jm-entertainment-intelligence` says `synthetic` / "seeded demo" but serves 12 real venues. `jm-admin-boundaries-adm1` says CC BY 4.0, which is wrong.** | Public `/v1/datasets`                                                            | Fix labels                                        |
| `v1.py` constants                                      | Synthetic                    | `SYNTHETIC_FOOT_TRAFFIC_AGGREGATES`, `SYNTHETIC_GATE_AGGREGATES`, `DEMO_VENUE_LAYOUT_3D`                                                                                                | `/v1/analytics/foot-traffic`, `/v1/gates` (restricted), `/v1/venues/{id}/layout` | Quarantine behind a demo flag                     |
| `apps/api/src/islegrid_api/intelligence.py`            | Synthetic fallback           | Falls back to `data/synthetic/jm/intelligence`                                                                                                                                          | `/intelligence` page                                                             | Quarantine (remove fallback)                      |
| `apps/api/src/islegrid_api/internal.py`                | Synthetic                    | 5 in-memory admin venues labeled synthetic but named after **real places** (e.g. "Ocho Rios Cruise Terminal Plaza (Candidate)"), with example.org sources                               | `/admin`                                                                         | Replace (fictional names, or the real repository) |
| `apps/web/lib/workbench/datasets.ts`                   | Synthetic                    | Seeded fixtures `jam-synthetic-activity` (seed 20261130) and `jam-restricted-fixture` (seed 991042)                                                                                     | Data workbench                                                                   | Quarantine                                        |
| `apps/web/lib/explorer/mock-api.ts`, `config.ts`       | Mock                         | Mock `/v1/countries` responses; onboarding datasets with no update date                                                                                                                 | Country explorer                                                                 | Replace with `/v1`                                |
| `packages/maps/src/venue-3d.ts` `FICTIONAL_DEMO_VENUE` | Synthetic                    | Procedural venue, labeled fictional                                                                                                                                                     | `/venues/3d`, SDK                                                                | Keep (demo)                                       |
| `database/seeds/development.sql`                       | Synthetic                    | One synthetic row in each of 20 tables (country `ZZ`, currency `XXX`)                                                                                                                   | Local database if seeded                                                         | Keep internal; never run outside dev              |
| `pipelines/festivals/jamaica_carnival_2026/*.csv`      | Observed (secondary sources) | 3 events and 6 closures, each with a source URL                                                                                                                                         | Carnival API and page                                                            | Keep                                              |
| `pipelines/venues/research/jamaica_pilot_2026-11.csv`  | Candidate                    | 20 researched venues, each with an evidence URL                                                                                                                                         | Venue build                                                                      | Keep; needs human review                          |

No tiles, MBTiles or PMTiles exist. The map basemap is tile-free.

## 4. Venue data quality (Jamaica latest build)

| Check                                       | Result                                                                                                                                              |
| ------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| Duplicate candidate IDs                     | 0 (BS, DO and HT also 0)                                                                                                                            |
| One OSM feature in two candidates           | 0                                                                                                                                                   |
| Null, empty or (0,0) coordinates            | 0                                                                                                                                                   |
| Geometry vs `longitude`/`latitude` mismatch | 0                                                                                                                                                   |
| Outside the OSM national boundary           | 0                                                                                                                                                   |
| Outside the geoBoundaries **land** outline  | **30** (coastal or offshore; the land outline excludes the cays)                                                                                    |
| Unnamed                                     | 135                                                                                                                                                 |
| Merge pairs awaiting review                 | 27                                                                                                                                                  |
| Hurricane damage or closure tags            | 23                                                                                                                                                  |
| Capacity                                    | 0 verified. 1 OSM value, unverified and never loaded.                                                                                               |
| Prices                                      | None (no price fields)                                                                                                                              |
| Stale verification (more than 365 days)     | 0. All 12 were verified 2026-11-30.                                                                                                                 |
| **Verification method**                     | **All 12 "verified" venues were checked by automated web research (Claude), not a person**                                                          |
| **Geometry provenance**                     | 6 verified venues have `location_method = manual`, but their coordinates were **copied from OSM**, not surveyed. The label overstates verification. |
| Category fit                                | 3 verified venues (National Stadium, Trelawny Stadium, Catherine Hall) are flagged `confirm_entertainment_use`                                      |
| Unverified geometry                         | All 352 OSM building footprints are unverified                                                                                                      |

## 5. First release

**Suitable**, with licence and attribution displayed:

1. Jamaica national and parish boundaries. The parish licence must be corrected first.
2. Natural Earth outlines, for display only.
3. OSM roads and places, with ODbL attribution.
4. WorldPop 2020, labeled as an estimate.
5. The Jamaica Carnival 2026 retrospective: dates, official closures, and corridor buffer counts.
6. The 12 pilot venues, **only after human verification**.

**Must remain unavailable:**

- attendance, crowds and foot traffic;
- gate throughput and queues;
- ticket price geography;
- event frequency, seasonality, genre, competition and utilization (0 events);
- the Road March route;
- venue capacity;
- economic activity;
- real 3D layouts and emergency exits;
- the parking layer (empty).

## 6. Blockers and exact next steps

1. **Database offline (B1).** Start Docker Desktop, then run `npm run db:start`. Run read-only counts per table (`select data_kind, count(*) from public.<table> group by 1`) to confirm whether only the synthetic seed is loaded. No approved venue or boundary bundle has ever been committed: earlier loads ran in rolled-back transactions.
2. **Human verification (B2).** A named reviewer re-checks the 12 venues and replaces `verified_by`. Set `location_method` from verified sources, or keep the OSM coordinates and note that.
3. **Licences (B3).** Correct the ADM1 licence in `v1.py`. Decide whether CC BY-SA 2.0 / ODbL share-alike terms are acceptable for the commercial API.
4. **Events (B4).** Collect sourced Jamaica events with the event template before enabling any event analytics.
5. **Single data source (B5).** Remove the synthetic fallback in `intelligence.py`. Fix the `v1.py` entertainment label. Point all services at one data directory, and delete the stale synthetic demo in the other worktree.
6. **Cleanup** (after approval): remove the superseded builds and runs and the duplicate OSM Shapefile/GeoPackage copies listed in the manifest (~205 MB).
7. **Release gating:** quarantine the synthetic API constants and the workbench and explorer fixtures behind an explicit demo mode before any public deployment.
