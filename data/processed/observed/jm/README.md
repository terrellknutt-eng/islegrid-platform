# Mapping branch data (committed on purpose)

These files are committed on the `mapping` branch only, so that agents (Antigravity) building the JamaicaHub party map have the venue data without running the pipelines. Everywhere else, `data/` stays ignored by Git.

| Folder | Run | Files | What it is |
| --- | --- | --- | --- |
| `venue-review/` | `20261203T001358Z` | `verified_venues.geojson`, `review_report.json`, `review_report.md` | 340 Jamaican entertainment venues (bar 259, pub 38, nightclub 30, theatre 6, event venue 4, stadium 3), all `auto_verified`, labelled "automatically verified (source-backed)" |
| `venue-exteriors-3d/` | `20261203T001404Z` | `buildings_3d.geojson`, `manifest.json` | 125 building footprints around 5 venues with 3D exteriors; heights are `estimated_by_building_type` |
| `venue-parishes/` | `20261204T064222Z` | `venue_parishes.csv`, `manifest.json` | The parish of every venue (geoBoundaries ADM1, CC BY-SA 2.0 / ODbL): 337 inside a parish, 3 coastal venues assigned the nearest parish within 2 km |
| `venue-context/` | `20261204T073042Z` | `venue_context.csv`, `manifest.json` | EPSG:3448 OSM zone context for all 340 venues: noise screening (100/250/500 m to sensitive places, labelled "screening, not measured sound"), parking within 500 m (OSM `capacity` tag or `floor(area/25)` marked `estimated`, else `unavailable`), bus/taxi stops within 500 m, and `foot_traffic = unavailable` |

- **Source and licence:** OpenStreetMap via Geofabrik, ODbL 1.0. Credit "© OpenStreetMap contributors" wherever this data is shown.
- **What's left out:** no personal data, no restricted data, no synthetic data. The review queue and evidence ledger are not included.
- **CRS:** EPSG:4326 (longitude first); distances and areas in `venue-context/` are measured in EPSG:3448 (JAD2001 / Jamaica Metric Grid).
- **API:** reads these through `LATEST` files. `npm run dev:api` from this folder serves them at `/v1/venues`, `/v1/venues/{id}`, `/v1/venues/{id}/context` and `/v1/venues/{id}/layout`.
- **Refreshing:** run `uv run islegrid-venues review --country JM` and `uv run islegrid-venues exterior3d`, then copy the same files from the new runs and update `LATEST`.
