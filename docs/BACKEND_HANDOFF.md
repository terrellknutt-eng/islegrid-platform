# Backend data handoff (2026-12-02)

Owner: Claude (backend, data and pipelines). Readers: Antigravity (frontend) and Gemini/Codex (management and API integration).

Every result below was checked against the API in-process, or against the running local API where noted. Documentation alone was not taken as proof.

## 1. Screen data audit

| Screen        | Endpoint(s)                                                                                                         | Source / path                                                                                        | Class                               | Status (tested)                                                 | Must change                                                                        |
| ------------- | ------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- | ----------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Homepage      | `/v1/countries`                                                                                                     | Natural Earth 1:10m (`apps/web/lib/geo/caribbean-units.json`)                                        | observed reference                  | OK                                                              | The copy "Observed, estimated and synthetic" should drop "synthetic" (Antigravity) |
| Explorer      | `/v1/countries`, `/v1/datasets`                                                                                     | Catalog + release `data/release/jm/LATEST`                                                           | observed                            | OK                                                              | Add base-map overview layers (see §5)                                              |
| Datasets      | `/v1/datasets`, `/internal/datasets`                                                                                | Release manifest                                                                                     | observed / estimated                | OK                                                              | —                                                                                  |
| Intelligence  | `/intelligence/entertainment/jamaica`, `/v1/analytics/hotspots`                                                     | `data/processed/estimated/jm/intelligence/LATEST` (340 auto-verified venues)                         | estimated                           | 200; 208 H3 cells                                               | Event metrics show `unavailable` (0 venue-linked listings)                         |
| Venues / 3D   | `/v1/venues`, `/v1/venues/{id}/layout`                                                                              | `venue-review/LATEST/verified_venues.gpkg`; `venue-exteriors-3d/LATEST`                              | observed (auto-verified)            | 200; 340 venues; layout 404 (unavailable)                       | Serve `buildings_3d.geojson` (Codex)                                               |
| Carnival      | `/intelligence/festivals/jamaica-carnival-2026`, `/v1/events`, `/v1/carnival/routes`                                | `data/processed/estimated/jm/festivals/jamaica-carnival-2026/LATEST`                                 | observed records, estimated metrics | 200; 50 events; routes 0 (`not_available`)                      | Show closures as **historical (12 Apr 2026)**, never as current                    |
| Carnival 2027 | `/intelligence/festivals/jamaica-carnival-2027`, **new** `/intelligence/festivals/jamaica-carnival-2027/projection` | `jamaica-carnival-2027/LATEST` (confirmed) and `jamaica-carnival-2027-projection/LATEST` (projected) | observed + **estimated projection** | 200; 1 confirmed, 49 projected                                  | Label projections "Projected, not announced"                                       |
| Parking       | `/v1/parking`                                                                                                       | OSM `amenity=parking` in the Carnival study area                                                     | observed (ODbL)                     | **Fixed today:** was 0, now 211                                 | Capacity and fees stay null                                                        |
| Foot traffic  | `/v1/analytics/foot-traffic`, `/v1/gates`                                                                           | none                                                                                                 | unavailable                         | 200 `status: unavailable` (partner key), 403 for developer role | Nothing until real counts are imported (§4)                                        |
| Admin         | `/internal/*`                                                                                                       | InternalStore (fixtures only in `environment=test`)                                                  | —                                   | unchanged                                                       | —                                                                                  |

## 2. Carnival 2026 dataset (run `20261202T124925Z`)

- **Sources.** Each record cites one of five pages (details in `pipelines/festivals/jamaica_carnival_2026/SOURCES.md`):
  - the JCF road closures advisory;
  - the JCF national Carnival advisory;
  - jamaica-carnival.com, globalcarnivalist and streetsofjamaica, which cover events, times and prices.
- **Counts.**
  - **Events:** 50 events between 28 Mar and 26 Jul 2026. 20 are mapped, using only venues that matched an OSM feature by name, and 43 carry listed prices (42 in USD, 1 in JMD).
  - **Closures:** 17 JCF closure segments with time windows, all on 12 Apr 2026. 10 sit between cross-streets, 4 are whole named streets and 3 are whole streets because the cross-streets were not found.
  - **Surrounding infrastructure** (OSM, Kingston study area): accommodation 54, commercial 729, parking 211, transport 338.
- **Outputs.** All files are in the run folder and in `jamaica-carnival-2026.gpkg`:
  - `events.geojson`, `events_all.csv`, `events_per_day.csv` (peak: 11 Apr, 9 events);
  - `ticket_prices.csv`, `scheduling_overlap.csv`, `venue_utilization.csv` (listing days, not occupancy);
  - `event_density_h3.geojson` (H3 resolution 9), `closure_corridors.geojson`, `corridor_buffers.geojson` and `corridor_buffer_summary.csv` (100, 250 and 500 m);
  - `venue_accessibility.csv` (network distance to parking and transit), `venue_catchments.geojson` and `sponsor_activation_catchments.csv` (500 m and 1 km);
  - `infrastructure.geojson` and `analysis.json`.
- **Routes.** JCF names parade paths in text, recorded in `SOURCES.md`, but publishes no geometry. `routes.csv` stays empty and the route status is `not_available`. Closures are never drawn as routes.
- **Conflicts.** Times disagree between sources for six events. Each conflict is noted in that event's `notes`.

## 3. Carnival 2027

- **Confirmed** (`pipelines/festivals/jamaica_carnival_2027/`): Road March on 4 Apr 2027, from the Visit Jamaica calendar. Time and route are not yet published.
- **Projection** (`/intelligence/festivals/jamaica-carnival-2027/projection`, `data_kind = estimated`, `status = projected`). Method: each 2026 event is shifted by the Road March offset (357 days, so weekdays are preserved). Listed 2026 prices are carried forward without adjustment.

  | Metric                       | Value                                                       |
  | ---------------------------- | ----------------------------------------------------------- |
  | Projected events             | 49, plus 1 confirmed                                        |
  | Peak day                     | Sat 3 Apr 2027 (9 events)                                   |
  | Main season                  | 20 Mar – 5 Apr 2027                                         |
  | Projected events by type     | fete 34, cruise 5, j'ouvert 4, breakfast fete 3, brunch 3   |
  | Mapped projected events      | 19                                                          |
  | Listed prices (2026, in USD) | min 10, median of minimum prices 54.21, max 285 (42 events) |

- **Never projected:** attendance, crowds, spending and sponsorship impressions.

## 4. Foot traffic

- **Data:** no real counts exist in the repository or in the acquired sources. Both endpoints return `status: unavailable`.
- **Import path:** `npm run mobility:validate -- <file.csv> --out validated.csv` (`islegrid_pipelines.mobility.counts`). It enforces the following.

  | Rule            | Requirement                                                                                                    |
  | --------------- | -------------------------------------------------------------------------------------------------------------- |
  | Measure type    | One of `pedestrian_count`, `gate_admissions`, `occupancy` (requires an `entry_exit` method) or `device_sample` |
  | Unit            | Must match the measure type                                                                                    |
  | Required fields | `method`, `coverage`, `source`, `rights`, `uncertainty`                                                        |
  | Interval        | ISO 8601 with a time-zone offset                                                                               |
  | Location        | Coordinates inside the Jamaica bbox                                                                            |
  | Synthetic data  | Rejected                                                                                                       |
  | Small groups    | Values below 10 are suppressed                                                                                 |

- **Not yet built:** passing validation does not create coverage, and the `/internal/uploads` hookup is not built yet (next task for Codex).
- **Collection spec:** a counting partner (operator gate system, municipal counter or consented aggregate provider) supplies 15-minute intervals per site, using the columns in `REQUIRED` in `counts.py`. They must also supply a signed licence permitting aggregated redistribution.

## 5. Not done and blockers

1. **Base-map detail.** Waterways, land cover and coastline overview layers are not yet added. The release has boundaries, roads (63,439), places (2,391), buildings (1.02 M) and parking. Buildings must be served as tiles or bbox-filtered queries, never all at once.
2. **PostGIS loading.** Docker is running now, but these outputs are file-backed in the API and were not loaded into PostGIS. The venue loader still accepts only human-approved records.
3. **Route geometry.** No official route geometry exists; only text paths.
4. **Ticket prices.** Prices come from promoter listing sites and were not verified against ticket vendors.

## 6. Commands (tested)

```sh
npm run festival:jamaica-carnival
npm run festival:jamaica-carnival-2027
npm run festival:project-2027
npm run mobility:validate -- counts.csv --out validated.csv
uv run islegrid-venues review --country JM --check-urls
uv run islegrid-intelligence
uv run islegrid-venues exterior3d
```

| Command                          | What it does                             |
| -------------------------------- | ---------------------------------------- |
| `festival:jamaica-carnival`      | Runs the 2026 analytics                  |
| `festival:jamaica-carnival-2027` | Runs analytics on confirmed 2027 records |
| `festival:project-2027`          | Builds the 2027 projection (estimated)   |
| `mobility:validate`              | Validates real foot-traffic counts       |
| `islegrid-venues review`         | Venue verification                       |
| `islegrid-intelligence`          | Venue analytics                          |
| `islegrid-venues exterior3d`     | 3D exteriors                             |

**For another festival:** copy a festival folder, such as `pipelines/festivals/jamaica_carnival_2027`, then edit `festival.toml` (country, bounding box, CRS) and the CSV files. Trinidad Carnival and Crop Over need config changes only, not new code.

## 7. Tests

`uv run pytest tests/python`: 111 passed. New tests cover:

- the 2027 projection's date shift and labels;
- the projection endpoint, including its 404 when no projection exists;
- the foot-traffic validator (acceptance, rejection and small-group suppression);
- the updated closure count.

These are Python tests only. The frontend was not tested.

## 8. PostGIS load (2026-12-02)

- **Command:** `npm run db:load-operational` (`islegrid_pipelines.operational_load`).
  - It accepts only loopback databases.
  - It is idempotent: the dataset ID is a UUIDv5 derived from the input run IDs. The second run reported `already_loaded: true`.
- **Loaded into local Supabase** (dataset `95a9351a-b179-5a4b-85ad-f2e4e1bc4004`):

  | Table               | Rows | Notes                                                                                 |
  | ------------------- | ---: | ------------------------------------------------------------------------------------- |
  | `venues`            |  340 | `auto_verified`, confidence 0.75–0.95, label stored                                   |
  | `events`            |   39 | 11 events skipped because no end time was published and the schema requires `ends_at` |
  | `parking_locations` |  380 | OSM polygons, 76.3 ha in total; capacity is NULL                                      |

  The dataset also has 1 `countries` row and 6 `dataset_sources` rows.

- **Not loaded:** ticket prices. `ticket_price_observations.fees_included` is NOT NULL, and the sources don't say whether fees are included. Prices stay in the festival files.
- **Checks:**
  - 0 invalid geometries.
  - 17 venues fall just outside the geoBoundaries outline. They are coastal, and the 2014 boundary is generalized.
- **RLS:** the `anon` role sees 0 rows, which is the intended behaviour. The dataset stays `access_level = internal` until someone publishes it:

  ```sql
  update public.datasets
  set access_level = 'public',
      sensitivity = 'public',
      published_at = now(),
      publication_review = '<reviewer note>'
  where id = '95a9351a-b179-5a4b-85ad-f2e4e1bc4004';
  ```

  That is a publication decision for the owner, so it was not made here.

- **Local schema drift:** the local database also carries two migrations from another agent's unmerged branch (`20261130030000_admin_workspace`, `20261202090000_source_backed_venues`, which adds `venue_evidence`). I left them untouched. I applied this repo's committed `20261202000000_auto_verified_eligibility` migration locally and recorded it in the migration history. Codex should reconcile the two branches before any shared or remote database is migrated.
- **The API still reads files, not PostGIS.** It uses `database_url` only for `/ready`. Switching `/v1/venues`, `/v1/events` and `/v1/parking` to SQL is an API task for Codex.
