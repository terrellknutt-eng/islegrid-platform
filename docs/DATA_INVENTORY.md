# ISLE GRID data inventory and audit (revision 2)

Audit date: 2026-12-01, against `main` at `e222b3b` (after R03 venue verification, R04 real-data release and R05 server-side eligibility). The audit was **read-only**: no data, database or frontend was modified. It follows [DATA_POLICY.md](DATA_POLICY.md) and [RELEASE_GATE.md](RELEASE_GATE.md). Proposed actions are in [data-remediation-manifest.json](data-remediation-manifest.json).

`CLAUDE.md` and `docs/AI_WORKFLOW.md` do not exist.

## 1. Summary

| Class                         | Count             | Status                                                                                              |
| ----------------------------- | ----------------- | --------------------------------------------------------------------------------------------------- |
| Authoritative reference       | 4                 | Boundaries in the release; Natural Earth for display                                                |
| Observed (OSM, OurAirports)   | 6 extracts/layers | Roads, places, buildings (1,023,484) and parking released with ODbL attribution                     |
| Real-derived estimate         | 2                 | WorldPop 2020 and Carnival 2026 retrospective in the release                                        |
| Candidate / unverified venues | 2,737             | JM 564 (0 approved, 15 pending human review, 549 candidates); DO 1,057, HT 879, BS 237 (0 verified) |
| Synthetic / demo              | 7 surfaces        | 3 gated or test-only; **4 still reach runtime or packages** (section 3)                             |
| Unknown                       | 1                 | Live database contents (database offline)                                                           |

**Ready for the first release:**

- the Jamaica boundaries, once the ADM1 licence review is done;
- OSM roads, places, buildings and parking;
- WorldPop, labeled estimated;
- the Carnival 2026 retrospective.

**Must stay unavailable:** every venue-, event-, price-, crowd-, spending-, route- and capacity-dependent metric.

## 2. Local data (`data/`, git-ignored)

| Area                                  |   Size | Contents                                                                                                                                                                                  |
| ------------------------------------- | -----: | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `raw/`                                | 389 MB | 11 manifests (URL, licence, SHA-256, size, acquisition time); all acquired 2026-11-30 and unchanged                                                                                       |
| `processed/`                          | 505 MB | Current pipeline 2026.12.01 outputs; latest venue builds (JM, BS, DO, HT); venue review `20261201T195237Z`; Carnival run `20261201T200421Z`. **No intelligence run** (0 approved venues). |
| `release/jm/20261201T200437Z`         | 487 MB | `islegrid_jamaica_release.gpkg` (10 layers), WorldPop GeoTIFF, Carnival CSV/JSON, `release_manifest.json` (per-file SHA-256), `qa_report.*`                                               |
| `quarantine/20261201T200437Z`         | 111 MB | 21 superseded or unsupported outputs, each with a reason. Includes the 0-venue intelligence run.                                                                                          |
| `synthetic/simulations/demo-festival` |  92 KB | Seeded simulation demo (SYNTHETIC). The API router serving it is off by default and never mounted in production.                                                                          |

### Datasets

| Dataset                                                           | Class     | Licence                                           | Coverage / date   | Version                            |                               Records | Verification                                      | Exposure                         |
| ----------------------------------------------------------------- | --------- | ------------------------------------------------- | ----------------- | ---------------------------------- | ------------------------------------: | ------------------------------------------------- | -------------------------------- |
| geoBoundaries JAM ADM0                                            | Reference | Public Domain                                     | 2014              | `f68c92ad`                         |                                     1 | QA passed                                         | Release                          |
| geoBoundaries JAM ADM1                                            | Reference | **CC BY-SA 2.0 as published; OSM-derived (ODbL)** | 2011              | `4bc230ff`                         |                                    14 | QA passed                                         | Release (licence review pending) |
| geoBoundaries HTI ADM0                                            | Reference | ODbL 1.0                                          | —                 | `58bf57fa`                         |                                     1 | —                                                 | Internal (country assignment)    |
| Natural Earth map units (`apps/web/lib/geo/caribbean-units.json`) | Reference | Public domain                                     | 1:10m, simplified | `57da82be`                         |                                    30 | Committed                                         | Web (display)                    |
| OSM Jamaica (Geofabrik 2026-11-01 PBF)                            | Observed  | ODbL 1.0                                          | Jamaica           | `4349f8c2`                         |            63,439 roads; 2,391 places | QA passed (1 upstream duplicate way)              | Release                          |
| OSM Jamaica (Geofabrik 2026-11-01 GeoPackage)                     | Observed  | ODbL 1.0                                          | Jamaica           | `512e7ce8`                         | 1,023,484 buildings; 380 + 22 parking | QA passed (47 duplicate footprints flagged)       | Release                          |
| OSM Jamaica / BS / Hispaniola latest (2026-11-29)                 | Observed  | ODbL 1.0                                          | —                 | `1018af01`, `536cfeb1`, `a7cfa23f` |                      Venue candidates | MD5 verified                                      | Internal                         |
| OurAirports JM                                                    | Observed  | Unlicense                                         | Pinned commit     | `50cce690`                         |                                    27 | QA passed                                         | Internal (old pipeline version)  |
| WorldPop 2020 JAM                                                 | Estimate  | CC BY 4.0                                         | Unconstrained     | `f768e63f`                         |                        ~2.78 M people | QA passed                                         | Release (estimated)              |
| Carnival 2026 retrospective                                       | Estimate  | Cited JCF/press facts; ODbL; CC BY 4.0            | 11–12 Apr 2026    | run `20261201T200421Z`             |        3 events, 6 closures, 0 routes | Sourced                                           | Release, `/festivals`            |
| Venue candidates JM                                               | Candidate | ODbL 1.0                                          | Jamaica           | build `i22b6b3fa-p2026.12.01`      |                                   564 | 0 approved                                        | Internal only                    |
| Venue review JM                                                   | Candidate | —                                                 | —                 | `20261201T195237Z`                 |            15 pending, 549 candidates | 16/16 evidence URLs reachable; no human decisions | Internal only                    |

## 3. Code, runtime and package sources on `main`

| Location                                                                                                 | Class                | Status after R05                                                                                                                            | Action                                                                        |
| -------------------------------------------------------------------------------------------------------- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------- |
| `apps/api/src/islegrid_api/eligibility.py`                                                               | Gate                 | Blocks `synthetic`, `demo`, `mock` and `unknown` records and runs across API, exports and SDK feeds                                         | Keep                                                                          |
| `v1.py`                                                                                                  | —                    | Synthetic foot-traffic and gate constants removed                                                                                           | Keep                                                                          |
| `simulation.py` + `/simulation` router                                                                   | Synthetic            | Mounted only if `enable_simulation_router` is set, never in production                                                                      | Keep isolated                                                                 |
| `internal.py` admin fixtures                                                                             | Synthetic            | Load only in the test environment (`seed_test_fixtures`). Real place names remain in the fixtures (e.g. "Ocho Rios Cruise Terminal Plaza"). | Rename to clearly fictional names (R07)                                       |
| `scripts/seed-development.py` / `database/seeds/development.sql`                                         | Synthetic            | Refuses to run without `--allow-test-seed`                                                                                                  | Keep test-only                                                                |
| `apps/web/lib/workbench/datasets.ts`                                                                     | Reference            | Synthetic fixtures removed; observed boundaries only                                                                                        | Keep                                                                          |
| **`apps/web/app/venues/3d/page.tsx` + `FICTIONAL_DEMO_VENUE`** (exported from `@islegrid/maps`)          | Synthetic            | **Public route renders a fictional venue, and the published package exports it** (policy §3)                                                | Quarantine (R06/R07): show "layout unavailable" and move the fixture to tests |
| **`apps/web/lib/explorer/mock-api.ts`** (used by `country-explorer-workspace.tsx`)                       | Mock                 | **Runtime mock API on the public `/explore` route**                                                                                         | Replace with `/v1/countries` and `/v1/datasets` (R06/R07)                     |
| **`apps/web/app/simulation/page.tsx` + `components/simulation/*`**                                       | Synthetic            | Public page; data blocked server-side, but the route and SYNTHETIC UI ship in the web build                                                 | Remove from the public build, or put behind a dev-only flag (R07)             |
| **`packages/sdk/src/simulation.ts`** (exported from `@islegrid/sdk`)                                     | Synthetic            | Simulation client ships in the SDK package (policy §3)                                                                                      | Exclude from the package build (R07)                                          |
| `pipelines/festivals/jamaica_carnival_2026/*.csv`, `pipelines/venues/research/jamaica_pilot_2026-11.csv` | Observed / candidate | Every row has a source URL                                                                                                                  | Keep                                                                          |

**Stale runtime data outside this checkout:** the running API previously used `~/.codex/worktrees/isle-sandbox/islegrid-platform/data`. It still contains the synthetic intelligence demo (`3e811f2057`) and the pre-policy 12-venue run (`7dd0c90bdf`), which relies on automated-only verification. The eligibility gate blocks the synthetic run. Set `ISLEGRID_DATA_DIR` (`settings.data_dir`) to this checkout's `data/`, and delete or quarantine that copy.

## 4. Venue data quality (Jamaica)

| Check                                                          | Result                                                  |
| -------------------------------------------------------------- | ------------------------------------------------------- |
| Duplicate candidate IDs (JM, BS, DO, HT)                       | 0                                                       |
| Null, empty or (0,0) coordinates; geometry vs lon/lat mismatch | 0                                                       |
| Outside the OSM national boundary / geoBoundaries land outline | 0 / 30 (coastal or offshore)                            |
| Human-approved                                                 | **0** (policy: named human reviewer plus evidence gate) |
| Pending human review                                           | 15 (all evidence URLs reachable 2026-12-01)             |
| Ambiguous names / possible duplicates / damage or closure tags | 143 / 45 / 23                                           |
| Coordinates copied from OSM, not independently confirmed       | 9                                                       |
| Verified capacity or prices                                    | None. 1 unverified OSM capacity is never loaded.        |
| Stale verification (more than 365 days)                        | 0                                                       |

## 5. First release vs unavailable

**Release** (`data/release/jm/20261201T200437Z`, QA passed):

- boundaries;
- roads, places, buildings and parking;
- Carnival 2026 corridors, buffers and events, labeled estimated;
- WorldPop, labeled estimated.

**Unavailable**, never shown as 0:

- venue density, KDE, H3 and accessibility (0 approved venues);
- event frequency, seasonality, genre, competition and utilization (0 approved events);
- ticket price geography;
- attendance, crowds and foot traffic;
- spending and economic activity;
- the Road March route;
- capacity, layouts, gates and exits.

## 6. Blockers and exact next steps

1. **Database offline:** start Docker, run `npm run db:start`, then read-only counts per table (`select data_kind, count(*) from public.<table> group by 1`). Confirm that only test-seeded rows, if any, exist. This is R08 evidence.
2. **Human venue review:** a named reviewer fills `data/raw/observed/jm/venues-manual/review_decisions.csv`, then runs:

   ```sh
   uv run islegrid-venues review --country JM --check-urls
   uv run islegrid-venues build --country JM
   uv run islegrid-intelligence
   uv run islegrid-release --quarantine
   ```

   `review` records the evidence, `build` and `islegrid-intelligence` regenerate the outputs, and `islegrid-release` rebuilds the release.

3. **Runtime and package violations (R06/R07):** fix the fictional 3D venue route and export, the explorer mock API, the public `/simulation` page, and the SDK simulation client.
4. **Single data directory:** set `ISLEGRID_DATA_DIR` for every service, and remove the stale data in `~/.codex/worktrees/isle-sandbox`.
5. **Licences:** review ADM1 (CC BY-SA 2.0 / ODbL share-alike) and the ODbL obligations for redistributed derived layers before JamaicaHub integration.
6. **Events:** collect sourced events only for human-approved venues.

## Revision 2b: Automated verification and 3D exteriors (2026-12-02, development policy rev. 03)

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
