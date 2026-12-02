# Jamaica real-data release and Codex handoff

Release `20261201T200437Z`, built 2026-12-01 under [DATA_POLICY.md](DATA_POLICY.md), [data-governance.md](data-governance.md) and [data-remediation-manifest.json](data-remediation-manifest.json). Only approved, source-backed inputs are included, and nothing synthetic.

## Reproduce

```sh
uv run islegrid-ingest --catalog pipelines/catalog/jamaica.toml process --source jm-osm-geofabrik-gpkg --source jm-adm0-geoboundaries --source jm-adm1-geoboundaries --source jm-osm-geofabrik-pbf --source jm-population-worldpop-2020
npm run festival:jamaica-carnival
uv run islegrid-release --quarantine
```

These commands:

1. Process the approved Jamaica sources, with no new downloads.
2. Re-run the Carnival 2026 analysis.
3. Assemble the release, quarantining superseded and unsupported outputs.

Output goes to `data/release/jm/<UTC stamp>/` (git-ignored) and `LATEST` points to it. Raw evidence in `data/raw` is never modified. Quarantined outputs are **moved** (not deleted) to `data/quarantine/<stamp>/`, each with a `QUARANTINE.json` reason.

## Contents

| File / layer                                                      | Class     |        Features | Source (version)                                              | Licence                                      |
| ----------------------------------------------------------------- | --------- | --------------: | ------------------------------------------------------------- | -------------------------------------------- |
| `country`                                                         | observed  |               1 | geoBoundaries JAM ADM0 (2014; sha `f68c92ad`)                 | Public Domain                                |
| `parishes`                                                        | observed  |              14 | geoBoundaries JAM ADM1 (2011; sha `4bc230ff`)                 | CC BY-SA 2.0 as published; upstream OSM ODbL |
| `roads`                                                           | observed  |          63,439 | OSM via Geofabrik 2026-11-01 (sha `4349f8c2`)                 | ODbL 1.0                                     |
| `places`                                                          | observed  |           2,391 | Same extract                                                  | ODbL 1.0                                     |
| `buildings`                                                       | observed  |       1,023,484 | OSM via Geofabrik free GeoPackage 2026-11-01 (sha `512e7ce8`) | ODbL 1.0                                     |
| `parking_areas` / `parking_points`                                | observed  |        380 / 22 | Same                                                          | ODbL 1.0                                     |
| `carnival_2026_*` (closure corridors, buffers, events) + CSV/JSON | estimated |       6 / 3 / 2 | JCF advisory and cited press; OSM; WorldPop                   | facts cited; ODbL; CC BY 4.0                 |
| `worldpop_2020_jamaica_estimated.tif`                             | estimated | 1,357,749 cells | WorldPop 2020 (sha `f768e63f`)                                | CC BY 4.0                                    |

The vector layers are all in `islegrid_jamaica_release.gpkg`, which opens directly in QGIS.

Every layer is listed in `release_manifest.json` with its source URL, raw SHA-256, acquisition date, reference period, licence, attribution and limitations. The manifest also holds a SHA-256 for each released file.

- **Normalization:** IDs are stable UUIDv5 values derived from the source IDs. Timestamps use the time zone `America/Jamaica`. Geometry is EPSG:4326 for interchange, with Polygon→MultiPolygon and LineString→MultiLineString; measurements use EPSG:3448.
- **No currency:** no sourced prices exist, so there are no currency fields.

## QA (`qa_report.md`)

All 7 base layers passed QA:

- 0 invalid geometries;
- 0 empty geometries;
- 0 features outside the Jamaica envelope;
- 0 duplicate feature IDs.

The ingestion QC flagged 47 building footprints with geometry identical to another, different, building. They are kept and flagged, not removed. Building QA ran in 50,000-feature chunks, peaking at 579 MB during ingestion and 311 MB during release.

## Denominators, coverage and bias

- **Population:** the denominator is WorldPop 2020 (unconstrained, not UN-adjusted, ~2.78 M modelled people). It isn't a census.
- **OSM coverage:** OSM building and parking coverage is crowd-sourced and uneven. Absence of a feature isn't absence on the ground.
- **Carnival:** the 2026 analysis covers 11–12 April 2026 in Kingston and St Andrew only. Corridors are official closures, not the parade route.
- **Not yet acquired:** STATIN, NSPIT and other authoritative national layers. Their licences need review before use.

## Unavailable (shown as `unavailable`, never 0)

| Metric                                                        | Reason                                                                      |
| ------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Venue density, KDE, H3, accessibility                         | 0 human-approved venues ([venue-verification.md](venue-verification.md))    |
| Event frequency, seasonality, genre, competition, utilization | 0 approved event listings                                                   |
| Ticket price geography                                        | No sourced prices with currency                                             |
| Attendance, crowds, foot traffic                              | Need lawful counts, authorized scans or licensed aggregates; never inferred |
| Spending, economic activity                                   | No sourced data; never inferred from prices                                 |
| Carnival Road March route                                     | Not published; closures only                                                |
| Venue capacity, layouts, gates, exits                         | No verified operator-approved plans                                         |

## Quarantined (21)

Moved to quarantine:

- superseded venue builds and Carnival runs;
- older pipeline versions;
- the duplicate OSM Shapefile output;
- the **0-venue entertainment intelligence run and its `LATEST` pointer**, because it would have displayed zeros instead of "unavailable".

## Handoff to Codex (backend/API; no frontend or shared schema changed here)

1. **`/intelligence/entertainment/jamaica`:** no intelligence run is current, so it now returns 503. Map that to an explicit `unavailable` response with the reasons above, not zeros.
2. **`/v1/parking`:** can serve `parking_areas` and `parking_points` from the release GeoPackage, with ODbL attribution. Capacity and fees stay null.
3. **Buildings:** add a buildings layer or tiles from the release if needed. It's 1.02 M features, so consider vector tiles. No heights or uses are verified.
4. **One data directory:** the running API reads `~/.codex/worktrees/isle-sandbox/islegrid-platform/data`, which is stale and still contains a synthetic demo. Point every service at this checkout's `data/release/jm/LATEST`, or a configured `ISLEGRID_DATA_DIR`.
5. **Database loading:** if real layers are loaded into PostGIS, use the existing approval-gated loaders. Only `jm-admin-boundaries` (pending approval) and approved venues are eligible today.
6. **Next data steps:**
   - human venue review (`review_decisions.csv`);
   - sourced event collection;
   - licence review of ADM1 and of the national STATIN/NSPIT layers.

## Re-verification (2026-12-02)

- **No new acquisition.** Every approved source already has a raw copy with a manifest; nothing newer was needed. The release was not rebuilt.
- **Release files intact:** all 5 SHA-256 checksums in `release_manifest.json` match.
- **Still missing, so still unavailable:**
  - human-approved venues;
  - published event dates and prices with currency;
  - the Road March route;
  - documented parking capacity and fees.
- **Focused pipeline tests:** 68 passed, 1 failed. The failing test is `tests/python/test_intelligence_api.py::test_entertainment_intelligence_endpoint_and_filters`, in the API, not the pipelines. It expects 3 event listings from a synthetic fixture run, but the R05 eligibility gate now returns 0. It was already failing on `main` at `e222b3b`, so it is Codex's to fix.
