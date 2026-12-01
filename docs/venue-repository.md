# Entertainment venue repository

`islegrid-venues` builds a reviewable repository of candidate entertainment venues for each Caribbean country, starting with Jamaica. OpenStreetMap features matching configurable tag rules become **candidates**. A candidate becomes a confirmed venue only when a person records a verification with an official URL and date, and only those records can be loaded into PostGIS.

The pipeline never invents names, coordinates, attendance, capacity, contacts or prices. Missing values stay null. Read [data governance](data-governance.md) and [source ingestion](data-pipelines.md) first; this pipeline reuses their acquisition, manifest and loader safeguards.

> Verification and approval now follow the human-review policy in [venue-verification.md](venue-verification.md); records verified only by automated research are never approved.

## Quick start

```sh
npm run venues:jamaica
uv run islegrid-venues template --country JM
uv run islegrid-venues build --country JM
uv run islegrid-venues load --country JM
```

What each command does:

1. `npm run venues:jamaica` acquires the Jamaica extract, classifies, deduplicates and exports.
2. `islegrid-venues template` creates empty review files in ignored `data/raw/observed/jm/venues-manual/`.
3. After you edit the review files, `build` runs again and applies your records and decisions.
4. `load` writes verified records to local PostGIS, and only after load approval in the registry.

Other commands:

- `npm run venues:caribbean` (`build --all`) builds every configured territory. Countries that share an extract reuse one download and one extraction.
- `--refresh` fetches the newest Geofabrik snapshot; without it, the stored snapshot is reused.
- `islegrid-venues list` shows the coverage and approval status for each country.

## Configuration

| File                                   | Purpose                                                                       |
| -------------------------------------- | ----------------------------------------------------------------------------- |
| `pipelines/venues/classification.toml` | Tag rules, retained tags, lifecycle flags and deduplication thresholds        |
| `pipelines/venues/caribbean.toml`      | OSM extract per territory, projected CRS, verification age and load approvals |
| `pipelines/venues/templates/*.csv`     | Headers for manual records and merge decisions                                |

### Classification

Rules map OSM tags to a `category`, a `group` and a `relevance`. Rules are evaluated in order, the first included match sets the category, and every match is recorded. Multi-value tags such as `bar;restaurant` are split.

| Relevance  | Meaning                                                          | Default rules                                                                                                                  |
| ---------- | ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `core`     | The tag itself describes nightlife, music, performance or events | nightclub, dance, bar/biergarten, pub, music venue, events/conference/exhibition venue, theatre/concert hall, festival grounds |
| `possible` | Sometimes hosts entertainment; a reviewer must confirm use       | stage/bandstand/amphitheatre, stadium, arts centre, community/social centre, social club, casino, cinema                       |
| `context`  | Excluded unless `include = true`                                 | sports centre, restaurant, betting/lottery shops (`amenity=gambling`), adult venues                                            |

`possible` candidates carry the `confirm_entertainment_use` flag. Nothing is assumed to be a party venue.

Phone, e-mail and fax tags are never retained; the config loader rejects them. OSM `website` and `capacity` values are copied as `osm_website` and `osm_capacity` and labeled unverified.

To change behavior, edit the TOML and bump `version`. For code changes, bump `VENUE_PIPELINE_VERSION`. Outputs are versioned by source checksum, input hash and pipeline version.

### Caribbean coverage

The registry covers all 32 ISO territories in the region. Geofabrik `-latest` files were checked on 2026-11-30; every acquisition resolves to a dated snapshot and verifies Geofabrik's published MD5.

| Extract                                          | Territories                                                                                                    |
| ------------------------------------------------ | -------------------------------------------------------------------------------------------------------------- |
| Jamaica, Bahamas, Cuba, Belize, Guyana, Suriname | One country each                                                                                               |
| Haiti and Dominican Republic                     | HT, DO                                                                                                         |
| Puerto Rico, US Virgin Islands                   | One country each                                                                                               |
| Central America (~800 MB)                        | AG, AI, AW, BB, BL, BQ, CW, DM, GD, GP, KN, KY, LC, MF, MQ, MS, SX, TC, TT, VC, VG (no smaller extract exists) |
| None                                             | BM: only in Geofabrik's 18 GB North America extract; listed as unsupported                                     |

Countries are separated using the OSM national boundary relations, with `ISO3166-1*` tags, from the same extract. These include territorial waters, so coastal venues are kept. geoBoundaries has no gbOpen outline for MF, SX or PR, which is why OSM boundaries are the default. If a shared extract lacks a country's boundary, the build fails for that country rather than guessing.

A reviewed registry entry can instead set `boundary = "geoboundaries"`. This fetches the gbOpen ADM0 outline, taking its URL and license from the geoBoundaries API, and acquires it with a manifest. The outline is widened by `boundary_buffer_m` for coastal venues and clipped so it never overlaps other OSM country boundaries in the extract. The stored and loaded country outline stays unbuffered.

Haiti uses this fallback (250 m buffer). Geofabrik's clip leaves Haiti's national relation incomplete (an unclosed ring), so GDAL cannot build it. Distances use the configured projected CRS (EPSG:3448 for Jamaica) or an estimated UTM zone.

## Outputs

Each build writes `data/processed/observed/<iso2>/venues/<snapshot>-i<inputs>-p<version>/` and updates `LATEST` to point at it:

| File                                       | Contents                                                                                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `<country>_venue_candidates.csv`           | One row per deduplicated candidate (see fields below)                                                                                                        |
| `<country>_venue_candidates.geojson`       | The same records, RFC 7946 `[longitude, latitude]` points                                                                                                    |
| `<country>_verification_queue.csv`         | Candidates needing a decision, by priority, with blank manual-record columns                                                                                 |
| `<country>_merge_review.csv`               | Ambiguous pairs with names, categories, distance, similarity and blank decision columns                                                                      |
| `<country>_venues.gpkg`                    | QGIS layers: `venue_candidates`, `verification_queue`, `merge_review` (lines between pair points), `osm_source_points`, `osm_footprints`, `country_boundary` |
| `<country>_venue_quality_report.{json,md}` | Counts by category, relevance, origin and status; flags; checks; rejected manual rows; null counts                                                           |
| `<country>_rejected_manual_rows.csv`       | Only when manual rows were rejected, with reasons                                                                                                            |
| `lineage.json`                             | Raw manifest (URL, SHA-256, acquisition time), configs, inputs and CRS                                                                                       |

Each candidate row records:

- **Identity:** `candidate_id`, a stable UUIDv5 anchored on the lowest OSM reference.
- **Name:** `name`, with its `name_source` (OSM `name`, `official_name` or `name:en`, or manual). Other member names go in `alt_names`.
- **Classification:** `category`, `category_group`, `relevance` and `matched_rules`.
- **Location:** `longitude` and `latitude`, with `location_method`: an OSM node, a point guaranteed to fall inside an OSM area (`point_on_surface`), or a manual record.
- **Provenance:**
  - `source_refs` and `osm_urls`, plus `member_count` and `record_origin`.
  - OSM details copied as published: website, capacity, opening hours, operator, wikidata, check date, address, and the retained tags.
  - `lifecycle_tags`, `review_flags`, `data_kind = observed`, `source_license`, `source_attribution` (© OpenStreetMap contributors, ODbL 1.0), and the snapshot URL and SHA-256.
- **Verification:** `verification_status`, `last_verified_on`, `official_url`, `verified_capacity`, `capacity_source_url` and `manual_record_id`.

The ODbL requires attribution and share-alike for derived databases; keep the source columns with any redistribution.

## Deduplication

Candidate pairs within `review_distance_m` (150 m) are found with a spatial index in metres. Distances are measured to building footprints where they exist, so a node inside its building is 0 m away. Names are compared after removing generic words (bar, pub, lounge, sports, the, community, …), so "Lucky Sports Bar" and "Dee Links Sports Bar" are not treated as similar.

| Situation                                                          | Result                      |
| ------------------------------------------------------------------ | --------------------------- |
| Distinctive-name similarity ≥ 0.92, ≤ 50 m, same category group    | Automatic merge             |
| Same, but category groups differ (e.g. a bar and a music venue)    | Manual review               |
| Similarity ≥ 0.60 within 150 m                                     | Manual review               |
| Unnamed or generic-only name ("Bar") within 25 m of the same group | Manual review, never merged |

A human `different` decision is never overridden, including through a chain of automatic merges; an auto-merge that would contradict one is sent to review. The Jamaica run on 2026-11-30 produced:

- 561 OSM features, which deduplicated to 556 candidates.
- 5 automatic merges, for example a node and its building for the same bar.
- 28 pairs for review: buildings with the same name, a stadium and sports complex at the same spot, and unnamed bars next to named ones.

### Builds on 2026-11-30

All four ran on the 2026-11-29 Geofabrik snapshots, under classification version 2026.11.30.2:

| Country | Assignment                     | OSM features |       Candidates | Auto merges | Review pairs | Unnamed | Closure/damage tags |
| ------- | ------------------------------ | -----------: | ---------------: | ----------: | -----------: | ------: | ------------------: |
| JM      | OSM boundary, EPSG:3448        |          561 |   556 (499 core) |           5 |           28 |     135 |                  23 |
| BS      | OSM boundary, UTM 18N          |          237 |   237 (200 core) |           0 |            5 |      31 |                   0 |
| DO      | OSM boundary, UTM 19N          |        1,064 | 1,057 (797 core) |           7 |           63 |     165 |                   0 |
| HT      | geoBoundaries + 250 m, UTM 18N |          887 |   879 (507 core) |          18 |           54 |     187 |                   2 |

None of the Haiti and Dominican Republic candidates share a source feature.

In Jamaica, 23 candidates carry `damage:Melissa` hurricane-assessment tags and are flagged for review.

The first Haiti run counted 497 "casinos". They were lottery shops tagged `amenity=gambling`, so that tag is now an excluded context rule.

The other 25 territories are configured but not yet built. The Central America extract (about 800 MB) has not been downloaded, so their OSM boundaries are unverified. A country whose boundary is missing will fail safely and need a reviewed geoBoundaries fallback.

## Manual records and decisions

Copy rows from the verification queue into `manual_venue_records.csv`. It uses the template columns: `record_id`, `osm_ref`, `name`, `category`, `longitude`, `latitude`, `official_url`, `source_description`, `last_verified_on`, `verification_status`, `verified_by`, `capacity`, `capacity_source_url` and `notes`.

Statuses are `verified`, `unverified`, `disputed`, `closed` and `not_a_venue`. Rules:

- **Linking:** `osm_ref` links a record to an OSM candidate. Without one, the record needs a name and coordinates inside the country, and it becomes a manual-only venue. Records without an `osm_ref` are matched to candidates using the same thresholds, and ambiguous matches go to review.
- **Evidence:** `verified` and `closed` need an https `official_url`. Every status except `unverified` needs `last_verified_on` (not in the future) and `verified_by`.
- **Capacity:** capacity needs an https `capacity_source_url`, and is only used for verified records.
- **Manual coordinates and names override OSM.** Leave them blank to keep the OSM values; the queue deliberately leaves them blank.
- **Invalid rows** are rejected with reasons and never corrected.

Copy decided rows from the merge review into `merge_decisions.csv`, with `decision` = `same` or `different`, `decided_by` and `decided_on`. Conflicting decisions for the same pair are all ignored and reported.

`verified_by` names stay in the local files only and are never loaded. These CSVs are ignored by Git, so keep reviewer data in approved storage.

## Loading approved records

The loader inserts a record only if all of the following hold:

- It is `verified`, with an official URL.
- It was verified within `max_verification_age_days` (365) of the build.
- It has a name and a location.
- It is not awaiting a merge decision and does not have multiple manual records.

Two further requirements apply to the whole load:

- The country's `[countries.load_approval]` in `caribbean.toml` must set `status = "approved"`, `reviewer`, `reviewed_on`, `confidence` and `rationale`. All countries are pending.
- The database must be on loopback; this is the same guard as the ingestion loader.

Each load creates one `observed` dataset with:

- Two `dataset_sources`: the OSM snapshot and the manual verification.
- A `countries` row from the OSM national boundary, which the schema requires in the same dataset.
- `venues` rows with `verification_status = verified`, `verified_at` and `verification_method` (the official URL), `venue_type = category`, and `capacity` only when verified with a source.

Datasets stay `internal`. IDs are deterministic UUIDv5, so reloading the same approved set does nothing.

## Tests

`tests/python/test_venues.py` uses an invented OSM XML extract (`tests/python/venue_support.py`): two square "countries", nodes, a building way and boundary relations. The tests cover:

- Config validation, tag parsing and classification.
- Generic-word name similarity and decision-safe clustering.
- Manual-record and decision validation.
- Full builds: outputs, exclusions, merges, review pairs, no phone retention, RFC 7946 order and GeoPackage layers.
- Manual verification feeding the next build, and stale records.
- Splitting countries in a shared extract, and refusing countries without a boundary.
- MD5 mismatch.
- Load refusal, and a rollback-only local PostGIS load of a verified record.

```sh
npm run test:python
```
