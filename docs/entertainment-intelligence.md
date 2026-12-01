# Entertainment spatial intelligence (Jamaica)

`islegrid-intelligence` analyses **verified** Jamaica venues and **verified** event listings, using real parishes, OSM roads and places, and WorldPop population estimates as context.

> **An event listing is not evidence of a crowd.** Every event metric here counts listings. Nothing measures or infers attendance, ticket sales or foot traffic, and no output column is named or described as such.

```sh
npm run intelligence:demo
npm run intelligence:jamaica
uv run islegrid-intelligence --event-template
```

What each command does:

- `npm run intelligence:demo` runs a SYNTHETIC preview: invented venues and events inside the real outline. Outputs go to `data/synthetic/jm/intelligence/`.
- `npm run intelligence:jamaica` runs on verified records only. Outputs go to `data/processed/estimated/jm/intelligence/`.
- `--event-template` creates the empty CSV at `data/raw/observed/jm/events/verified_events.csv`.

> **Synthetic previews are opt-in.** The API serves only real (verified) runs by default; if none exists it returns 503. To preview the synthetic demo locally, run `npm run intelligence:demo` and start the API with `ISLEGRID_ALLOW_SYNTHETIC_DEMO=1`. This setting is ignored in production.

## Inputs

| Input       | Source                                                                                                                         | Class     |
| ----------- | ------------------------------------------------------------------------------------------------------------------------------ | --------- |
| Venues      | Venue repository records that are `verified`, current, named and not awaiting review ([venue repository](venue-repository.md)) | observed  |
| Events      | `verified_events.csv` (template below); only `verified` rows at a verified venue                                               | observed  |
| Parishes    | geoBoundaries ADM1 processed output                                                                                            | observed  |
| Communities | Nearest OSM `place` (Geofabrik extract), within 3 km                                                                           | observed  |
| Roads       | OSM highways (processed PBF output)                                                                                            | observed  |
| Population  | WorldPop 2020, summed into ~1 km cells                                                                                         | estimated |

The outputs combine observed inputs with modelled population, distance assumptions and clustering, so real-mode results are classed **estimated**. Demo outputs are classed **synthetic** and stored under `data/synthetic`.

### Event template

Columns: `event_id`, `venue_ref` (a venue `candidate_id` or `manual_record_id`), `name`, `starts_at`, `ends_at`, `genres`, `price_min`, `price_max`, `currency`, `price_source_url`, `listing_url`, `verification_status`, `verified_by`, `last_verified_on` and `notes`.

- **Times:** `starts_at` and `ends_at` must be ISO 8601 with a UTC offset, such as `2025-03-07T21:00:00-05:00`.
- **Genres:** lowercase labels separated by `;`.
- **Prices:** need an ISO 4217 currency and an https `price_source_url`.
- **Verified rows:** need an https `listing_url`, `verified_by` and `last_verified_on`.
- **Invalid rows** are rejected with reasons in `analysis.json` and are never repaired.
- **Skipped rows:** rows that are unverified, cancelled or at an unverified venue are skipped and counted.

## Metrics, parameters and units

Parameters live in [`pipelines/intelligence/jamaica.toml`](../pipelines/intelligence/jamaica.toml). Distances and areas are always measured in **EPSG:3448 (JAD2001 / Jamaica Metric Grid, metres)**, never in degrees. Outputs are written in EPSG:4326 `[longitude, latitude]`, except the KDE raster, which stays in EPSG:3448. Local times use `America/Jamaica` (UTC−05:00, no daylight saving).

| Metric                            | Method                                                                                                                                                            | Parameters                                                                                        | Units / output                                                                                      |
| --------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Venue density                     | Venues per parish ÷ projected parish area, and ÷ WorldPop population                                                                                              | —                                                                                                 | `venues_per_100km2`, `venues_per_10k_people` (`parishes.*`)                                         |
| Kernel density                    | Gaussian KDE on a metric grid. Band 1 is venues; band 2 is weighted by each venue's verified listing count                                                        | σ = `kde_bandwidth_m` 1000 m, cell 250 m, clipped to the national outline                         | per km² (`kernel_density.tif`)                                                                      |
| H3 aggregation                    | Venues, listings, listing days and median listed price per hexagon                                                                                                | resolution 8 (~0.74 km²)                                                                          | counts, `venues_per_km2` (`h3_cells.*`)                                                             |
| DBSCAN clusters                   | Euclidean DBSCAN on projected coordinates; output is the convex hull plus 50 m                                                                                    | eps 300 m, min samples 3                                                                          | cluster id (−1 = noise), hull `area_km2` (`dbscan_clusters.*`)                                      |
| Parish and community distribution | Point-in-polygon parish; nearest OSM place within 3 km as community                                                                                               | `community_max_distance_m` 3000                                                                   | `parish`, `community`, `community_distance_m` (`venues.*`)                                          |
| Event frequency                   | Local start time grouped by weekday, month, season and hour                                                                                                       | dry = Dec–Apr, rainy = May–Nov (Met Service of Jamaica)                                           | listing counts (`event_frequency_*.csv`, `event_start_hour.csv`)                                    |
| Ticket price geography            | Listed prices per parish and currency; no conversion                                                                                                              | —                                                                                                 | currency units (`ticket_price_by_parish.csv`); per-hexagon median in `h3_cells`                     |
| Genre clustering                  | Each venue's genre-share vector from its listings, clustered with k-means                                                                                         | k = 4 (capped by venue count), `random_state` 0                                                   | `genre_cluster`, `top_genres` (`genre_clusters.csv`)                                                |
| Competition and saturation        | Other listings within 2 km whose time windows overlap within ±3 h. Saturation is listings per local day per H3 cell                                               | radius 2000 m, window 3 h (an end time is assumed 4 h after start when missing, for overlap only) | `competing_listings` (`event_competition.csv`), `listing_saturation_by_day_h3.csv`                  |
| Population-weighted accessibility | Straight-line distance from each ~1 km population cell to the nearest venue, weighted by estimated population                                                     | thresholds 5, 10 and 20 km                                                                        | km and population shares, national (`analysis.json`) and per parish (`accessibility_by_parish.csv`) |
| Road proximity                    | Distance to the nearest OSM highway and its class                                                                                                                 | —                                                                                                 | `nearest_road_m`, `nearest_road_class`                                                              |
| Catchment modelling               | (a) estimated population within 5 km and 10 km of each venue (overlapping); (b) each cell allocated to its nearest venue (sums to the total)                      | radii 5 and 10 km                                                                                 | estimated people                                                                                    |
| Historical venue utilization      | Verified listings per venue: listing count, distinct listing days, first and last listing, active months, and share of the observed listing period with a listing | —                                                                                                 | `event_listings`, `listing_days`, `listing_day_share`                                               |

## Outputs

Each run writes a versioned directory with the same set of files and updates `LATEST`:

| File                                                                                                                                 | Contents                                                                         |
| ------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------- |
| `venues`, `parishes`, `h3_cells`, `dbscan_clusters`                                                                                  | `.geojson` (RFC 7946) and `.csv` for each                                        |
| `entertainment_intelligence.gpkg`                                                                                                    | Those four layers, for QGIS                                                      |
| `kernel_density.tif`                                                                                                                 | Two-band GeoTIFF; open it in QGIS next to the GeoPackage                         |
| `event_*.csv`, `genre_clusters.csv`, `ticket_price_by_parish.csv`, `accessibility_by_parish.csv`, `listing_saturation_by_day_h3.csv` | CSV summaries                                                                    |
| `analysis.json`                                                                                                                      | Summary, parameters, units, caveats, input paths, and rejected or skipped events |
| `README.md`                                                                                                                          | A short report                                                                   |

Every layer carries `data_kind`.

## Current state

There are **no verified venues or events yet**: all 556 Jamaica candidates are unverified. A real run therefore produces empty venue and event outputs, with the parish context only.

`npm run intelligence:demo` exercises every metric. It uses 80 invented venues and 900 invented listings for 2025 (seed 7), placed inside the real outline. The 2026-11-30 demo run:

- **Venues:** 7 DBSCAN clusters, venues in 47 H3 cells, and 4 genre clusters.
- **Weekdays:** Friday and Saturday dominate, which is a property of the generator.
- **Population:** 2.78 M estimated people; the population-weighted distance to the nearest synthetic venue was 13.2 km.

None of these figures describe real venues. Demo listings use `example.invalid` URLs and are marked synthetic in every output.

## Limitations

- Straight-line distance is not travel time. Road-network routing is not modelled.
- WorldPop 2020 counts are modelled and unconstrained, so they may place people in unsettled cells.
- DBSCAN and k-means results depend on the parameters above. Small samples give unstable clusters.
- Listings only cover what was verified, so absence of listings is not absence of events.

## Tests

`tests/python/test_intelligence.py` uses hand-built invented inputs with known geometry. It checks:

- parish and community assignment;
- DBSCAN membership;
- road distance;
- verified-only utilization;
- competition overlap;
- weekday and season counts;
- per-currency prices;
- catchment conservation;
- monotonic accessibility shares;
- H3 completeness;
- that the KDE integrates to the venue count;
- labeled QGIS-ready outputs;
- empty inputs;
- event validation.
