# Architecture

The web application consumes typed API contracts from `@islegrid/sdk`. Browser-only map rendering is isolated in `@islegrid/maps`; call `loadMapModules` from a client component/effect and load `maplibre-gl/dist/maplibre-gl.css` when implementing maps. Keep ECharts and future Three.js scenes in lazily loaded client components.

FastAPI owns server-side validation and future business authorization. Supabase owns PostgreSQL/PostGIS, authentication and object storage. The browser may use Supabase directly only with reviewed RLS/storage policies. A publishable key is not an authorization policy. The API must verify Supabase JWTs before any protected routes are implemented; this scaffold deliberately exposes only health routes.

Offline pipelines are separate Python packages so heavy raster/vector work does not run inside request handlers. Both Python packages share the root uv lockfile; TypeScript workspaces share the root npm lockfile. Database migrations are the source of truth for schema changes. Supabase discovers them through the tracked symlink.

The [geospatial domain schema](database-migrations.md) uses dataset-scoped provenance and WGS84 geometries. Browser reads are limited by RLS to explicitly reviewed public datasets and selected domain tables. Sources, client credentials, ticket-price observations and traffic aggregates remain server-only. Partner authentication and business API routes are not implemented by these database migrations.

There are no deployment environments or production resources provisioned. Before launch, add business authorization, migration rollout/rollback procedures, observability, API rate limits, storage policies, backup/restore verification and dependency/security review. The scaffold does not claim these controls are implemented.

References: [Next.js setup](https://nextjs.org/docs/app/getting-started/installation), [uv workspaces](https://docs.astral.sh/uv/concepts/projects/workspaces/), [Supabase local development](https://supabase.com/docs/guides/local-development).
