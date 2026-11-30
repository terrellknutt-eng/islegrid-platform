# Foundation verification

This records the initial scaffold verification. The Docker/database limitation below was resolved during the subsequent setup completion; see [current project status](PROJECT_STATUS.md) for the successful migrations, PostGIS checks, database tests and running services.

Verified on November 30, 2026 with Node 22.23.5, npm 10.9.9, uv 0.13.10 and Python 3.12.16.

- ESLint, TypeScript checks and Prettier checks passed.
- Four TypeScript tests passed: SDK response/error handling, provenance classes and map defaults.
- Eight Python tests passed: API liveness/readiness errors, CORS and reproducible synthetic geometry.
- Ruff lint and formatting checks passed.
- Next.js production build passed using Webpack. The default Turbopack build could not bind an internal worker port in this environment, so the scripts explicitly select Webpack.
- Production web server and FastAPI returned HTTP 200 over loopback; both test servers were stopped afterward.
- The pipeline generated 12 labeled, deterministic synthetic points. The temporary output was removed so the documented first-run command remains usable.
- npm dependency audit reported zero known vulnerabilities after upgrading MapLibre and Vitest.
- Git ignore checks confirmed environment files and generated data are excluded.

Supabase CLI configuration loaded successfully, but local database startup was blocked by the absence of Docker/Podman. PostGIS installation, SQL migrations and pgTAP checks have **not** been executed here. The database CI job is configured to run them, but CI itself has not been run in this session. After installing and starting Docker, run `npm run db:start` and `npm run db:test`.

uv and Python were installed into temporary tooling directories for verification; install uv normally using the README instructions for ongoing development. No production resources were provisioned and no Git commit was created.
