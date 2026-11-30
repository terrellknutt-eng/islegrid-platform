# Raw inputs

Ignored local input area. Organize approved, non-sensitive inputs under `observed/` or `estimated/` and retain provenance manifests. No personal location data or restricted datasets belong in this checkout. See `docs/data-governance.md`.

`islegrid-ingest acquire` writes `<class>/<country>/<source>/<sha256 prefix>/` containing the read-only original file and `manifest.json` (URL, license, checksum, acquisition time, coverage, limitations). Never edit these files; acquire a new version instead. See `docs/data-pipelines.md`.
