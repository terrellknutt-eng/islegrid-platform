# Data provenance and handling

| Class     | Meaning                              | Required evidence                                                             |
| --------- | ------------------------------------ | ----------------------------------------------------------------------------- |
| observed  | Directly measured or recorded        | Source, license, observation time, CRS                                        |
| estimated | Inferred, interpolated or modeled    | Source lineage, model/method, uncertainty where applicable, license, CRS      |
| synthetic | Invented for tests or demonstrations | Generator/method, seed when applicable, license, CRS, visible synthetic label |

Every dataset has exactly one class. Keep separate files and storage prefixes for each class; every emitted feature and API dataset must include `data_kind`. Processing does not erase provenance. Do not relabel synthetic or modeled data as observed. Mixed-source products must retain input lineage and clearly distinguish their output class.

Local directories represent lifecycle, not proof of provenance: `data/raw/{observed,estimated}` for approved local inputs, `data/processed/{observed,estimated}` for outputs, and `data/synthetic` for generated demos. All data payloads are ignored by Git. Actual personal location data and restricted datasets must stay outside this checkout in approved controlled storage. Raw source data is immutable; transformations create new versioned outputs with lineage.

Record source URI, license/permissions, observation and processing times, method/version, CRS, units, nodata, and uncertainty as applicable. The [domain database schema](database-migrations.md) enforces dataset/source classification consistency, observation timestamps, bounded confidence, verification evidence and optional upstream dataset lineage. Product-specific uncertainty calibration and ingestion validation remain application responsibilities.

Use WGS84 (EPSG:4326) for GeoJSON with longitude first. Reproject to an appropriate projected CRS before calculating distances and areas. Never claim synthetic coordinates correspond to actual people, infrastructure or events.

Never commit credentials, personal location data or restricted datasets, including in notebooks, exports, fixtures, screenshots or logs. Use ignored environment files or deployment secret stores. CI secret scanning adds a guardrail; review staged diffs before every authorized commit. If credentials leak, revoke/rotate them and address repository history.
