# Geospatial database and migration guide

## Scope and ownership

PostgreSQL 17 and PostGIS run inside the existing local Supabase stack. Canonical SQL is in `database/migrations`; `supabase/migrations` remains a symlink. Do not edit applied migrations. No hosted database is configured or changed by this work.

| Migration                              | Purpose                                                                 |
| -------------------------------------- | ----------------------------------------------------------------------- |
| `20261130000000_foundation.sql`        | Existing dataset metadata and PostGIS; unchanged                        |
| `20261130010000_geospatial_domain.sql` | Additive domain schema; new tables start with RLS and no browser grants |
| `20261130020000_geospatial_access.sql` | Forced RLS, explicit public-read policies and least-privilege grants    |

Each migration is transactional. Existing datasets retain their UUIDs, classification and content and default to internal, partner-confidential access. Nothing is automatically published. The legacy `datasets.source` field is retained; new records also require normalized `dataset_sources` provenance.

## Tables and spatial model

All IDs are UUID primary keys, generated once and retained across updates. Re-ingestion must reuse stable upstream-ID mappings; do not generate new IDs for every import. Domain relationships use composite foreign keys to keep related records within the same dataset and provenance class. This conservative boundary prevents a public record from referencing a restricted entity in another dataset. Build a separately reviewed publication bundle when sharing a subset; preserve upstream dataset lineage in its source records.

| Table                           | Spatial representation / purpose                                                          |
| ------------------------------- | ----------------------------------------------------------------------------------------- |
| `countries`                     | WGS84 MultiPolygon; country code unique within a dataset                                  |
| `administrative_boundaries`     | WGS84 MultiPolygon; country, optional parent, administrative level                        |
| `venues`                        | WGS84 Point; country and optional administrative boundary                                 |
| `venue_facilities`              | Venue FK; typed facility quantities                                                       |
| `venue_layouts`                 | WGS84 MultiPolygon; venue, layout version and validity interval                           |
| `events`                        | Country and optional venue FKs; UTC instants and display time-zone name                   |
| `ticket_price_observations`     | Event FK; price, currency, ticket category and fee inclusion                              |
| `event_attendance_observations` | Event FK; time window, aggregate count and counting basis                                 |
| `foot_traffic_observations`     | WGS84 MultiPolygon measurement area; time-window passage counts                           |
| `carnival_routes`               | WGS84 MultiLineString; event and version                                                  |
| `carnival_checkpoints`          | WGS84 Point; route and unique sequence                                                    |
| `parking_locations`             | WGS84 MultiPolygon; capacity and optional venue                                           |
| `gate_locations`                | WGS84 Point; venue and optional matching venue layout                                     |
| `gate_traffic_aggregates`       | Gate/event FKs; entries/exits per time window                                             |
| `transport_networks`            | WGS84 MultiLineString; country, mode and version                                          |
| `environmental_hazards`         | WGS84 MultiPolygon footprint; hazard, severity and validity interval                      |
| `datasets`                      | Dataset classification, access, sensitivity, publication review and license               |
| `dataset_sources`               | Dataset-scoped source/license/method/retrieval time and optional upstream dataset lineage |
| `data_quality_reports`          | Dataset/source provenance; named check, outcome and issue count                           |
| `api_clients`                   | Server-only, disabled-by-default client registry; no plaintext credentials                |

Geometry columns require SRID 4326, their declared geometry type, valid nonempty geometry and coordinates within WGS84 bounds. GiST indexes cover both geometry and geography expressions. B-tree indexes cover provenance, dataset/time queries and referencing columns. Polygon imports must normalize Polygon to MultiPolygon; route imports must normalize LineString to MultiLineString. These records are interchange geometries, not CAD/local floor-plan coordinates or a routable graph with topology.

Use longitude/latitude order. Never measure metres using raw EPSG:4326 geometry. Geography distance queries use metres and can use the geography-expression GiST index:

```sql
select id, name, data_kind
from public.venues
where extensions.st_dwithin(
  geom::extensions.geography,
  extensions.st_setsrid(extensions.st_makepoint(:longitude, :latitude), 4326)::extensions.geography,
  :radius_metres
);
```

The placeholders represent bound query parameters, not string interpolation. For local engineering/area analysis, use `ST_Transform` to an appropriate documented projected CRS with metre units; do not assign a new SRID without transforming coordinates. See [PostGIS distance semantics](https://postgis.net/docs/ST_DWithin.html).

## Provenance and observation contracts

Every domain record, including every observation, requires `dataset_id`, `source_id`, `data_kind`, `observed_at`, `confidence` between 0 and 1, and a nonempty method. `recorded_at` is the ingestion time. `verification_status` defaults to `unverified`; a verified record requires `verified_at` and a nonempty `verification_method`. Verification does not convert estimated or synthetic data into observations.

For observed data, `observed_at` is the measurement/reference instant. For estimated/synthetic data it is the explicitly labeled model/demo reference instant, never a claim of real measurement. Time windows are separately bounded with `window_end > window_start`; counts, capacities and prices cannot be negative. Counts describe the documented `counting_basis`; passage counts must not be presented as unique people. `dataset_sources.data_kind` describes the output source/generation process and must match the dataset; `upstream_dataset_id` can retain lineage to a differently classified input.

All related rows must share the dataset; country/boundary and venue/layout references must also agree. Composite foreign keys prevent mismatched sources or relabeling synthetic data as observed. Deletions are restrictive, not cascading. Additional import validation should check authoritative codes, IANA time zones, hierarchy cycles, spatial containment, overlapping/duplicate observation windows and uncertainty calibration against the source's documented semantics. The schema does not claim these application-level checks or production ingestion workflows exist yet.

## Access and privacy

| Role / data                                                                                                                           | Permissions                                                                                        |
| ------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| `anon`, `authenticated`: datasets and geographic/event tables, including attendance aggregates                                        | SELECT only, filtered by dataset publication RLS                                                   |
| `anon`, `authenticated`: ticket-price observations, foot-traffic observations, gate aggregates, sources, quality reports, API clients | No privileges or policies; always denied, even for a published dataset                             |
| `service_role`                                                                                                                        | Trusted server CRUD on the 20 tables; no explicit truncate grants; bypasses RLS by Supabase design |

Public visibility requires `access_level = public`, `sensitivity = public`, a publication timestamp and a nonempty publication review. A dataset marked partner-confidential, personal-movement or raw-ticketing cannot be published. Restricted partner datasets remain inaccessible to all browser users, including signed-in users. There is deliberately no partner-membership policy or partner API authentication implementation yet. Never use the service role as a substitute for verifying and authorizing a partner request.

RLS is enabled and forced on every table. Public/browser create privileges and default table/function grants are restricted for the migration owner. Public users cannot insert, update, delete, truncate, self-publish or provision clients. Revoking a dataset's publication hides its child rows on subsequent queries. Supabase service credentials and database owners are trusted administrative boundaries: RLS does not protect against superusers or `BYPASSRLS`. See [PostgreSQL RLS behavior](https://www.postgresql.org/docs/17/ddl-rowsecurity.html).

There is no schema for individual movement traces, purchaser identities, ticket barcodes, payment payloads or raw scans. Traffic tables hold aggregates only and remain server-only pending privacy review and disclosure controls. Do not put personal data in free-text names, methods or summaries. Source URIs must not contain secrets or signed credentials. API-client tokens must be high-entropy, with only a SHA-256 digest persisted; this migration creates no keys, client grants or authentication routes.

## Local migration and seed workflow

Start Docker Desktop, then run from the repository root:

```sh
npm run db:start
npm run db:migrate
npm run db:test
npm run db:seed
```

`db:start` can apply pending local migrations on startup. `db:migrate` is local by default and is safe to repeat. `db:seed` resolves only the running local Supabase URL, refuses a non-loopback host or non-development port, and writes within a transaction. It never accepts a remote URL. Existing IDs are preserved using `ON CONFLICT DO NOTHING`; the seed is additive, not a cleanup/reset command.

`database/seeds/development.sql` uses deterministic UUIDv5 IDs, arbitrary geometry near (0,0), an explicitly synthetic country/venue/event and invented counts. Names, sources and every domain row mark the data synthetic; confidence is zero and verification remains unverified. Country code `ZZ` and currency `XXX` are fixture placeholders, not claims of a real country's identity or a ticket's currency. The seeded API client is disabled with no token digest. The dataset stays internal and partner-confidential; the seed does not publish anything. Automatic Supabase seeding remains disabled.

The pgTAP suite loads the seed twice inside a rollback-only transaction, tests identity stability, geometry/CRS, provenance, constraints and actual browser-role queries, then removes its changes via rollback. `scripts/database-tests.mjs` expands the shared seed into temporary standalone test files because the Supabase test container does not mount the entire repository; those files are deleted afterward. Explicit `db:seed` persists only the synthetic development fixtures. Never run this SQL manually against production or substitute real attendance/venue records for fixtures.

Verified locally on November 30, 2026: both new migrations applied, a repeat migration run reported no pending work, all 276 pgTAP checks passed, and the local-only seed runner succeeded twice. All 20 TypeScript tests and 8 Python tests passed, together with linting, type checks and the production frontend build. Production was not accessed.

## Production release procedure

Production has not been modified. Before a separately authorized release: review SQL and grants, back up the target and verify restore capability, rehearse migrations against a controlled staging copy, run pgTAP, inspect existing record volume and lock duration, and review public dataset content/licenses. Additive columns on `datasets` take a table lock; index creation here is intended for new empty tables. Schedule appropriately for real volume.

Apply migrations in filename order using an explicitly approved target. Do not use reset, seed or destructive rollback on a shared database. A failed migration rolls back its own transaction; an earlier successful migration remains applied. If the policy migration fails, new domain tables stay RLS-protected and inaccessible to browsers. Prefer a reviewed forward-fix migration; once real records exist, dropping the schema is not a safe rollback. Verify migration history, PostGIS version, RLS tests and API readiness after release.

## Step 12 private editorial staging

`20261130030000_admin_workspace.sql` adds private venue drafts (WGS84 Point), dataset metadata, immutable release snapshots and append-only audit records. UUID strings are assigned once to new venue drafts. These records are separate from the canonical relational domain and do not publish into it. The private schema is not exposed by the Supabase Data API. Browser roles have no access; `islegrid_admin_backend` has only the necessary table/sequence grants and forced-RLS policies. Provision a dedicated server login inheriting that role before production; local recovery uses the existing local administrative connection.

Apply with `npm run db:migrate`. Run `uv run python scripts/test-admin-postgres.py` for isolated migration, persistence, geometry, audit and access tests. `uv run python scripts/register-local-boundaries.py` registers existing observed Natural Earth frontend metadata idempotently, with source/license/CRS and pending review. It does not import boundary geometry or factual venues. Do not edit this applied migration.
