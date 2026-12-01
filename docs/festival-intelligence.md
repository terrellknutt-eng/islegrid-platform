# Festival spatial intelligence (carnivals, Crop Over and other festivals)

`islegrid-festival` analyses one festival from a folder of **sourced** records plus OpenStreetMap infrastructure and WorldPop estimates. It never invents routes, spending, attendance or crowd counts. When an input is missing, its outputs are empty and `analysis.json` reports `not_available`.

```sh
npm run festival:jamaica-carnival
uv run islegrid-festival pipelines/festivals/<festival>/festival.toml
```

## Reusing for another festival

Copy `pipelines/festivals/jamaica_carnival_2026/` and edit it:

| File            | Contents                                                                                                                                         | Required source            |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------- |
| `festival.toml` | Country, time zone, **projected CRS (metres)**, study bounding box, buffer distances, OSM tag groups, and input paths                            | —                          |
| `events.csv`    | Events with ISO 8601 times (UTC offset required), optional coordinates (with `location_source`), and prices (currency and price source required) | https `source_url` per row |
| `closures.csv`  | Official road closures by street name, optionally `from_street`/`to_street`, with times and band                                                 | https `source_url` per row |
| `routes.csv`    | Ordered waypoints of **verified** parade routes (`route_id`, `sequence`, lon/lat)                                                                | https `source_url` per row |
| `SOURCES.md`    | What was found and what was not                                                                                                                  | —                          |

For Trinidad, use for example `EPSG:2067` (Naparima 1955 / UTM 20N) or a UTM zone. For Barbados (Crop Over), use `EPSG:21291` (Barbados 1938 / British West Indies Grid). Change `study_bbox` and the input paths to that country's OSM, roads and WorldPop outputs.

## Methods

All distances and areas are measured in `projected_crs`. Outputs are EPSG:4326 (RFC 7946 GeoJSON).

| Analysis                      | Method                                                                                                                                                                                                                                                                                           | Output                                                          |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | --------------------------------------------------------------- |
| Corridors                     | A verified route if one exists; otherwise official closures drawn on OSM streets of the same name, labeled `official_closures`. A closure with cross streets is clipped between them (`between_cross_streets`). Otherwise `whole_named_street` marks that the closed section was not published.  | `routes.geojson`, `closure_corridors.geojson`                   |
| Route geometry                | Each verified route gets both a `straight_line` geometry and a `road_network` geometry (the shortest OSM path between consecutive waypoints), each with its length                                                                                                                               | `routes.geojson`                                                |
| Route proximity and buffers   | Counts of commercial establishments (by tag), parking, accommodation and transport, plus WorldPop estimated residents, within `buffers_m` of the corridors                                                                                                                                       | `corridor_buffer_summary.csv`, `corridor_buffers.geojson`       |
| Venue accessibility           | For each mapped venue, the nearest parking, transport stop and accommodation, as **`_euclidean_m`** (straight line) and **`_network_m`** (shortest path on the OSM road graph), plus counts within `access_search_m`. Points more than `network_snap_max_m` from a road get no network distance. | `venue_accessibility.csv`                                       |
| Sponsor activation catchments | Commercial establishments and estimated residents within `venue_catchment_m` of each venue. This is potential reach, not visitors or sales.                                                                                                                                                      | `sponsor_activation_catchments.csv`, `venue_catchments.geojson` |
| Event density                 | Mapped events per H3 cell (`h3_resolution`). Unmapped events are never placed.                                                                                                                                                                                                                   | `event_density_h3.geojson`                                      |
| Event concentration over time | Events per local date                                                                                                                                                                                                                                                                            | `events_per_day.csv`                                            |
| Scheduling overlap            | Event pairs on the same local date: `True`/`False` when both have start and end times, otherwise `same_date_times_unknown`                                                                                                                                                                       | `scheduling_overlap.csv`                                        |
| Historical venue utilization  | Listed events per venue per year (listings, not attendance)                                                                                                                                                                                                                                      | `venue_utilization.csv`                                         |
| Ticket price geography        | Sourced prices with currency only; no conversion                                                                                                                                                                                                                                                 | `ticket_prices.csv`                                             |
| Economic activity             | Runs only when a sourced economic file is configured; otherwise `not_available`                                                                                                                                                                                                                  | `analysis.json`                                                 |

Network distances follow OSM ways in both directions. They ignore one-way rules, turn restrictions and the closures themselves, and they are not travel times.

Every run also writes:

- a GeoPackage with all layers (for QGIS);
- `analysis.json`, recording parameters, units, statuses, caveats and inputs;
- a copy of `festival.toml` and a `README.md`.

The output folder is `data/processed/estimated/<iso2>/festivals/<id>/<UTC timestamp>/`, and `LATEST` points to the newest run.

## Jamaica Carnival 2026: what was available (researched 2026-12-01)

- **Events:** J'ouvert (11 April; no published time or location, so it is not mapped) and the Road March (12 April, closures from 08:00, bands starting at the National Arena). Campari Water Worl' at Mas Camp (26 July) is also included. See `SOURCES.md`.
- **Closures:** six streets from the police advisory. Knutsford Boulevard is clipped between Dominica Drive and Oxford Road (457 m). The others are whole named streets, because their exact closed sections were not published.
- **Not available:**
  - A turn-by-turn parade route; `routes.csv` is header-only.
  - Organizer ticket prices with a currency.
  - Economic or spending data, attendance and crowd counts.

Results from the run on 2026-12-01, with closure corridors buffered at 100, 250 and 500 m:

| Buffer | Commercial | Parking | Accommodation | Transport | Estimated residents |
| -----: | ---------: | ------: | ------------: | --------: | ------------------: |
|  100 m |         79 |      16 |            16 |        33 |              11,631 |
|  250 m |        132 |      56 |            22 |        55 |              30,913 |
|  500 m |        214 |      80 |            23 |        94 |              61,318 |

At the National Arena, the nearest parking is 149 m in a straight line but 357 m by road.

All infrastructure comes from OSM and may be incomplete.
