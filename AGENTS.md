# ISLE GRID engineering rules

ISLE GRID is an independent Caribbean geospatial data and intelligence company.
This file applies to the entire repository and every AI coding agent working here.

## Concurrent agent ownership and handoff

- Codex owns `apps/api`, `database`, `supabase`, `packages/sdk`, deployment workflows/scripts and integration.
- Antigravity owns `apps/web`, `packages/maps`, monochrome design, map interfaces and browser tests.
- Claude Code owns `pipelines`, `gis`, geographic dataset processing, spatial analysis and simulations. Data payloads remain ignored and subject to the rules below.
- Each agent must use a separate branch AND separate worktree while working concurrently. Never switch branches, stage, reset, clean or edit files in another agent's worktree. Keep the shared `main` checkout for integration; never perform development in it concurrently.
- Shared files require a single declared owner before edits: root manifests, `package-lock.json`, `uv.lock`, root test/lint configuration, `AGENTS.md`, `CLAUDE.md`, status docs and CI. Codex coordinates these changes; other agents propose the exact dependency/config change in their handoff. Never regenerate either lockfile in parallel.
- Only Codex allocates database migration filenames and applies migrations. Worktrees do not isolate databases, ports or containers: use separate configured services or coordinate exclusive access. Never reset or stop a shared service without authorization.
- Hand off branch, base commit, worktree, commits, changed files, tests, uncommitted work, API/schema assumptions and remaining blockers. A receiving agent reviews the diff before merging; never replace a newer tree with an older branch or cherry-pick unrelated work wholesale.
- Integrate one handoff at a time, fetching current `main` first. Resolve real conflicts while preserving both features; run targeted checks. Push to auto-deploying `main` only with explicit user approval. Both Pages workflows are paused by user request; do not enable or troubleshoot deployment. Preserve `CI`. On an explicitly authorized resumption, consolidate on `Sandbox deploy`.
- Full process and next-agent responsibilities: `docs/AI_WORKFLOW.md`. All agents must read it and `docs/PROJECT_STATUS.md` at task start.

## Architecture

- `apps/web`: Next.js App Router, TypeScript, Tailwind CSS. Keep the initial site a foundation until product work is requested.
- `apps/api`: FastAPI; configuration through validated settings, PostgreSQL through psycopg, managed services through Supabase.
- `packages/maps`: MapLibre GL JS and deck.gl helpers. Load WebGL only on the client; Three.js is reserved for future 3D work.
- `packages/sdk`: framework-independent, typed HTTP contracts and clients. Never import server secrets or browser-only modules.
- `pipelines`: installable Python package for offline spatial processing using GeoPandas, Pandas, Shapely, Rasterio and NumPy.
- `database/migrations`: canonical, ordered SQL migrations. `supabase/migrations` is a symlink to this directory; do not duplicate migrations.
- `data/raw`, `data/processed`, `data/synthetic`: ignored local data, separated by lifecycle and provenance. Consult `docs/data-governance.md`.
- `gis`: GIS workflows and project guidance; `docs`: architecture and operations; `tests`: Python and TypeScript tests.
- Apache ECharts is available in the web workspace for future analytics.

## Development

1. Read repository documentation and applicable nested instructions before changes. Preserve unrelated user changes.
2. Use Node 22, npm workspaces and the committed `package-lock.json`; use Python 3.12, uv workspaces and the committed `uv.lock`. Install with `npm ci` and `uv sync --locked --all-packages`.
3. Keep TypeScript strict. Keep dependencies in their owning workspace. Commit lockfile updates with dependency changes.
4. Keep UI, API, SDK, map rendering and offline processing boundaries explicit. Do not introduce infrastructure or product features speculatively.
5. Validate external inputs. Use parameterized SQL, bounded requests and explicit CORS origins. Never log credentials, tokens, precise personal locations or sensitive payloads.
6. Browser code may only use Supabase publishable/anon keys. Secret/service-role keys bypass RLS and must remain server-only. Step 12 `/internal/*` routes use private PostGIS editorial storage outside tests, with development-only session issuance and server-enforced RBAC. Never expose development session issuance or represent it as production authentication. Supabase identity verification and private canonical promotion are implemented. Only server-managed app metadata grants roles/dataset access; never auto-publish restricted data.
7. New database tables require RLS, least-privilege grants and tested policies. Never edit an applied migration; add another. Never reset or migrate a remote database without explicit authorization.
8. Use small, reviewable changes and `codex/` branches when creating a branch. Do not commit or push unless requested. Never change global Git configuration.
9. Run `npm run check`, `npm run build`, `npm run lint:python`, and `npm run test:python` for relevant changes. For schema changes run `npm run db:test` on local Supabase. Report checks that cannot run; never describe unrun checks as passing.
10. Add meaningful behavior tests for new logic and regression tests for fixes. Update setup docs and `.env.example` templates when configuration changes.

## Non-negotiable data rules

- Never commit credentials, personal location data or restricted datasets, even as fixtures, screenshots, logs, notebooks or Git LFS objects. Never force-add ignored data. `.gitignore` is a guardrail, not an authorization mechanism.
- Every dataset must declare exactly one of `observed`, `estimated`, `synthetic`, with source, license, CRS, timestamps as applicable, and transformation/generation method. Do not infer provenance from directory names alone.
- Observed means measured or directly recorded; estimated means modeled/inferred; synthetic means fabricated for demonstration/testing. Never present estimates or synthetic records as observations.
- Keep provenance classes in separate files, storage prefixes, API fields and UI labels. Derived models retain lineage to their inputs and become estimated when inference is introduced. Synthetic data never becomes observed through processing.
- Use EPSG:4326 and `[longitude, latitude]` for interchange. Explicitly select an appropriate projected CRS for distance/area calculations. Record units and nodata conventions.
- Use deterministic synthetic fixtures in tests. Production/restricted data remains in approved access-controlled storage. Do not copy it into this repository.
- Inspect `git diff --cached` before any authorized commit. If a secret is found, stop its propagation and arrange rotation; deleting it from the latest file does not remove it from history.
