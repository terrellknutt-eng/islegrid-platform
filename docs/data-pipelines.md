# Source ingestion pipelines

`islegrid-ingest` turns catalogued public sources into immutable raw copies, cleaned and versioned outputs, quality reports and, after human approval, local PostGIS records. Jamaica is the first catalog: [`pipelines/catalog/jamaica.toml`](../pipelines/catalog/jamaica.toml). Code lives in `pipelines/src/islegrid_pipelines/ingest/`; read [data governance](data-governance.md) first.

## Commands

From the repository root, after `uv sync --locked --all-packages`:

```sh
npm run pipeline:jamaica
```

This runs `acquire` and then `process` for every enabled Jamaica source. Each stage can also run alone:

```sh
uv run islegrid-ingest --catalog pipelines/catalog/jamaica.toml list
uv run islegrid-ingest --catalog pipelines/catalog/jamaica.toml acquire --source jm-airports-ourairports
uv run islegrid-ingest --catalog pipelines/catalog/jamaica.toml process --source jm-airports-ourairports --chunk-size 10000
uv run islegrid-ingest --catalog pipelines/catalog/jamaica.toml run --include-disabled
uv run islegrid-ingest --catalog pipelines/catalog/jamaica.toml load --bundle jm-admin-boundaries
```

`process` exits with status 2 when any quality report needs review. `acquire` reuses an existing download of the same pinned URL; `--refresh` downloads it again and stores a new version only if the checksum changed. `--data-dir` (default `data`) relocates the ignored data tree.

## Jamaica sources

Verified with each publisher on 2026-11-30. URLs are pinned to immutable snapshots where available.

| Key                           | Format     | Class     | License (as published)  | Output / target                                        |
| ----------------------------- | ---------- | --------- | ----------------------- | ------------------------------------------------------ |
| `jm-adm0-geoboundaries`       | GeoJSON    | observed  | Public Domain           | `country` → `countries`                                |
| `jm-adm1-geoboundaries`       | GeoJSON    | observed  | CC BY-SA 2.0 (see note) | `parishes` → `administrative_boundaries`               |
| `jm-osm-geofabrik-pbf`        | OSM PBF    | observed  | ODbL 1.0                | `roads`, `places` (GeoPackage only)                    |
| `jm-osm-geofabrik-shp`        | Shapefile  | observed  | ODbL 1.0                | `roads`; disabled by default (duplicates PBF, ~100 MB) |
| `jm-osm-geofabrik-gpkg`       | GeoPackage | observed  | ODbL 1.0                | `pois`; disabled by default (duplicates PBF, ~104 MB)  |
| `jm-airports-ourairports`     | CSV        | observed  | Unlicense               | `airports`, streamed from the global file (GeoPackage) |
| `jm-population-worldpop-2020` | GeoTIFF    | estimated | CC BY 4.0               | Cleaned GeoTIFF; no database table                     |

Each catalog entry records title, URL, landing page, license and license URL, attribution, coverage, reference period, method, size limit and limitations. Notes that matter for use:

- geoBoundaries labels ADM1 as CC BY-SA 2.0, but it is derived from OpenStreetMap (ODbL 1.0). Confirm obligations before redistribution.
- ADM0 was digitized from a map image and represents 2014; ADM1 represents 2011. These two layers are not guaranteed to align.
- `observed_at` uses the start of a stated year, a snapshot date or a commit time, as commented in the catalog. WorldPop states no reference instant, so none is set. A source without `observed_at` cannot be loaded; values are never invented.
- WorldPop values are modelled people-per-cell counts. They are `estimated`, live under `estimated/` paths and are never resampled, because resampling changes totals.
- OSM processing covers highways and places only. Ways are not a routable topology.

Data provenance class is declared in the catalog, never inferred from directory names. A load bundle must contain exactly one class.

## Stages

### 1. Acquire: immutable raw copy and manifest

- HTTPS only, including every redirect: Geofabrik's dated links redirect to `http://`, so the catalog uses the direct HTTPS file URLs.
- Streams in 1 MiB chunks with connect/read timeouts and a per-source `max_bytes` limit. It hashes while it writes, so files are never fully loaded into memory.
- Verifies a published checksum when the catalog pins one (Geofabrik MD5).
- Stores `data/raw/<class>/jm/<source>/<sha256[:16]>/<file>` read-only, next to `manifest.json`. The manifest records:
  - Source: requested and final download URL, landing page, license, attribution, coverage, reference period, `observed_at`, limitations and method.
  - File: SHA-256, MD5, size, acquisition time, HTTP `Last-Modified` and `ETag`.
  - Pipeline version.
- Identical content is stored once. Raw files are re-hashed before every processing run and must be unchanged.

### 2. Process: validate, standardize, deduplicate, export

Vector and CSV inputs are processed in bounded chunks (default 25,000 features):

- **Reading:** GeoPackage and Shapefile are paged by feature ID, read in place from ZIP archives through GDAL `/vsizip/`. CSV is streamed with pandas `chunksize`. The GDAL GeoJSON and OSM drivers are sequential, so those layers are read once with an attribute filter (`where`). OSM node indexes spill to temporary files past 256 MB.
- **Fields:** column names become snake_case. Catalog `field_map` and `id_field` produce canonical names (`name`, `source_feature_id`). Strings are trimmed, and empty strings become null. Declared numeric fields are parsed, and unparseable values become null and are flagged. Unknown fields stay null.
- **Coordinates:** CSV rows with unparseable values, values outside the WGS84 range, or exactly (0, 0) are dropped and counted. Rows where swapping latitude and longitude would land inside the country envelope are flagged, not swapped.
- **Geometry:**
  - Missing CRS is an error; nothing is assumed. Inputs are reprojected to EPSG:4326 with `[longitude, latitude]`.
  - Null, empty or non-finite geometries are dropped and counted.
  - Invalid geometries are repaired with `make_valid`, and the reasons are sampled.
  - Geometry types are coerced to the declared kind: Polygon becomes MultiPolygon and LineString becomes MultiLineString. Anything else is dropped and counted.
  - Features outside the catalog country envelope are flagged.
- **Measurements:** `area_m2` and `length_m` are computed in EPSG:3448 (JAD2001 / Jamaica Metric Grid), never in degrees. Zero values are flagged.
- **Identifiers:** country fields come from ISO 3166-1. Subdivision codes are accepted only from the reviewed ISO 3166-2:JM list in the catalog, or by an exact normalized name match (`St.` matches `Saint`). Each code records `iso_3166_2_method`, and anything else stays null.
- **Duplicates:** compact digests are tracked across chunks.
  - Identical geometry and attributes: removed and counted.
  - Same geometry with different attributes: flagged.
  - Repeated upstream ID: flagged.

  Geometry keys are rounded to 1e-7° (about 1 cm).

- **Stable IDs:** `feature_id` is UUIDv5 of the source, layer and upstream ID, so re-ingestion keeps the same IDs. It falls back to content when the upstream ID is missing or repeated.
- **Provenance columns:** every feature carries `data_kind`, `source_key`, `source_sha256`, `license` and `observed_at`.

Rasters are read in 1024×1024 windows. Non-finite cells, and cells below `raster_valid_min`, become nodata; all other values are copied unchanged. The output is a tiled, deflate-compressed GeoTIFF with provenance tags, and the report records the valid cell count, min, max, sum and bounds. A raster in a different CRS is warped only when the catalog names `raster_resampling`.

Outputs go to `data/processed/<class>/jm/<source>/<sha256[:16]>-p<pipeline version>/`:

- `<source>.gpkg` or `<source>.tif`
- `quality_report.json` and `quality_report.md`
- `lineage.json`: raw manifest, parameters, CRSs and processing time

Each run writes to a hidden staging directory that is renamed only on success, and an existing version is never rewritten. To reprocess after a code change, bump `PIPELINE_VERSION`.

### 3. Quality reports

Each check has a severity:

- `dropped`: excluded from the output.
- `repaired`: changed by a documented method.
- `flagged`: kept, with a `qa_*` column.
- `info`

A report passes only when no dropped or flagged check has issues. Reports also list null counts per column and up to 20 samples per check, such as the upstream IDs of duplicates.

Results on 2026-11-30:

| Source      | Result                                                         |
| ----------- | -------------------------------------------------------------- |
| ADM0        | 1 feature, passed                                              |
| ADM1        | 14 parishes, passed; all ISO codes from source                 |
| OurAirports | 27 Jamaican rows, passed                                       |
| WorldPop    | 1,357,749 valid cells, about 2.78 M people (estimated), passed |
| OSM PBF     | 63,439 roads and 2,391 places; needs review                    |
| Shapefile   | needs review                                                   |
| GeoPackage  | needs review                                                   |

- **OSM PBF:** one geometry is duplicated upstream (way 1570270910).
- **Shapefile:** the same duplicated way.
- **GeoPackage:** POIs repeat `osm_id`, because Geofabrik emits one row per POI class.

Peak memory was 589 MB for the default run and 261 MB for the chunked Shapefile run.

### 4. Load: approved bundles into local PostGIS

The schema needs countries and their administrative boundaries in the same dataset, so loads are defined as bundles. `jm-admin-boundaries` loads ADM0 and ADM1 as one `observed` dataset with two `dataset_sources`. It produces:

- 1 `countries` row
- 14 `administrative_boundaries` rows, with ISO 3166-2 codes as `boundary_code` and admin level 1
- one `data_quality_reports` row per check, with confidence 1. This describes the deterministic check, not data accuracy.

The loader refuses to run unless all of the following hold:

- The catalog approval is `approved`, with `reviewer`, `reviewed_on`, `confidence` (0–1) and `rationale`.
- Every member's quality report passed.
- Every member has an `observed_at`.
- Every feature has a name.
- The database is on loopback. It is resolved from local Supabase by default; `--database-url` also accepts loopback only.

Each bundle loads in one transaction with deterministic UUIDv5 IDs, so a rerun is a no-op. Datasets stay `internal`, and nothing is published.

Jamaica's bundle is currently `pending`. A rollback-only trial on 2026-11-30 confirmed that the real ADM0 and ADM1 outputs satisfy every schema constraint: valid SRID 4326 MultiPolygons, composite keys and provenance. To approve it, edit `[loads.approval]` in the catalog after reviewing licenses and reports:

```toml
[loads.approval]
status = "approved"
reviewer = "Name"
reviewed_on = 2026-12-01
confidence = 0.8
rationale = "Why this confidence is appropriate for the stated use"
```

Then run `npm run db:start` and the `load` command above. OSM, airport and WorldPop outputs have no target table yet; add tables through a reviewed migration before loading them.

## Tests

`tests/python/test_ingest.py` covers:

- Catalog validation and provenance rules.
- ISO normalization.
- Acquisition: immutability, manifest contents, checksum pinning, HTTPS-only redirects, size limits and tamper detection.
- Geometry repair, type coercion, reprojection, flags, duplicates and stable IDs.
- Chunked CSV streaming, without coordinate guessing.
- Raster masking.
- Loader refusals.
- A local PostGIS integration test that loads an approved synthetic bundle twice inside a rolled-back transaction.

Fixtures are deterministic synthetic data generated in temporary directories (`tests/python/ingest_support.py`); tests never use the network. The integration test skips when local Supabase is not running. `ISLEGRID_TEST_DATABASE_URL` may point it at another loopback database.

```sh
npm run test:python
```

## Adding a country or source

1. Copy the catalog structure. Set ISO3, a documented projected CRS for measurements, an envelope, and the ISO 3166-2 code list.
2. Verify the URL, license and reference period with the publisher, and pin a versioned URL or checksum. Set exactly one `data_kind`.
3. Run `acquire` and `process`, then read the quality report. Add a load bundle only for a reviewed target table, and leave it `pending` until a person approves it.
