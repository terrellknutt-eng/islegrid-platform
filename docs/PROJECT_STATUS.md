# ISLE GRID project status

Updated November 30, 2026 (America/Jamaica).

## Step 12 / Prompt 09: local implementation complete

The existing administration portal is connected to FastAPI and local Supabase/PostGIS. Cloudflare remains postponed. This completion covers the requested local administration workflow, not production deployment or availability of factual venue datasets.

- Real Supabase email/password sign-in and per-request server identity verification. Roles and dataset grants come only from server-managed app metadata. Production and Supabase mode disable development sessions.
- Authenticated create/read/update/archive operations. Archive preserves audit evidence and excludes candidates from review and new releases; existing snapshots remain immutable.
- Administrators manage the internal workspace. Editors/reviewers see only explicitly granted dataset IDs; missing grants mean no dataset access. Hidden records cannot be modified by guessing IDs. Cross-dataset release histories are administrator-only. Browser database roles remain governed by existing RLS.
- CSV/GeoJSON candidate validation, bounded batches, source attribution, WGS84 checks, manual review, dataset metadata approval, duplicate checks and quality reporting. Failed rows are reported; accepted rows in a partial batch persist.
- Private versioned snapshots reject mixed classifications and duplicate versions. Dataset version metadata only updates for datasets actually represented in the snapshot.
- Canonical promotion is available through the SDK, API `/internal/releases/promote` and Quality & Publish form. It requires an existing internal target dataset, source and country; explicit timestamp/confidence/method; matching source/classification; and spatial containment. It inserts stable venue IDs and an audit receipt atomically. Repeated promotion and incompatible targets fail without partial writes. Promotion never grants public access or imports raw ticketing/personal movement.
- Persistent before/after audit records include mutation/review actors. Dataset edits include stable actor IDs; promotion receipts include the authenticated subject. Source/license edits invalidate dataset metadata approval.

## Verification

- Browser acceptance: real Supabase sign-in, synthetic CSV upload, manual approval and private snapshot publication succeeded in the existing portal. The labeled synthetic acceptance candidate and immutable release remain local, private test artifacts; no real venue was invented.
- Two disposable-PostGIS integration tests pass: upload/persistence/review/release/audit/RLS, and scoped dataset denials/canonical promotion/duplicate rejection/archive behavior. All migrations are applied to a newly created disposable test database, then only that database is removed.
- Python suite: 14 passed; two opt-in database tests run separately as above. Ruff passes.
- JavaScript checks: 20 tests, strict TypeScript, lint and formatting pass. Production Next.js build passes. Canonical promotion form compiles; its transactional behavior is verified through the real database API test rather than a browser-driven canonical import.
- Existing 276 pgTAP schema/policy checks passed during recovery; no additional schema migration was needed for the final integration.

## Running locally

- Portal: http://127.0.0.1:3101/admin
- FastAPI docs: http://127.0.0.1:8101/docs
- Supabase Studio: http://127.0.0.1:54323
- PostgreSQL/PostGIS: 127.0.0.1:54322

The recovery worktree uses ports 3101/8101; other agents' ports 3000/8000 were preserved. Environment files remain ignored. Never copy service-role/database secrets into frontend variables. The API must restart after backend code changes; log/PID files are `/private/tmp/islegrid-recovery-{api,web}.{log,pid}`.

## Data and operational boundaries

The frontend contains licensed observed Natural Earth geometry, with 28 private pending-review catalog entries. Factual venue/attendance datasets are not loaded. Canonical promotion requires reviewed source and country records already imported into its target dataset; it does not fabricate missing geography or provenance. Internal publication is distinct from public website release. Public distribution requires separate dataset clearance and existing RLS publication rules.

Assign `app_metadata.islegrid_role` and, for non-administrators, `app_metadata.islegrid_dataset_ids` using trusted Supabase administration only. IDs refer to editorial catalog IDs used by candidate `dataset_id`; roles alone do not grant all datasets. Administrators are trusted internal staff, never partner accounts. Never grant client write access to app metadata. Partner user provisioning is an administrative operation, not an open signup flow.

No automatic token refresh: expired sessions require sign-in again. The editorial transaction lock/store is intended for modest administration batches, not bulk pipeline ingestion. Production still requires dedicated database credentials, deployment, monitoring and operational hardening. These are not claims of a deployed production service.

## Repository reconciliation

Recovery branch: `codex/recovery-step12`, based on main `12ca26b`. Main and recovery had no unresolved merge conflicts or lockfile conflicts. Existing frontend, SDK, API and pipeline work was preserved; no destructive reset, commit or push was performed. `package-lock.json`, `uv.lock` and CI remain unchanged.

The Desktop main checkout and Claude scratch worktree were left untouched. Claude's staged Step 12 copies and unstaged ESLint ignore remain in its worktree. The useful export-directory ESLint ignore was incorporated here. Pipeline work on `codex/jamaica-ingestion-pipelines` and `codex/caribbean-venue-repository` is preserved but not yet integrated; those branches require a scoped handoff, not wholesale replacement of main. See [AI workflow](AI_WORKFLOW.md).

## Deployment and next handoff

Both GitHub Pages deployment workflows remain disabled; CI is preserved. No commits, pushes, purchases or deployments occurred. All recovery and Step 12 changes remain uncommitted on `codex/recovery-step12`.

Next: review and integrate this branch before starting the next manual step. Codex owns API/database integration; Antigravity retains design/maps/browser ownership; Claude Code should hand off licensed Jamaica ingestion outputs and pipeline branches for reviewed canonical data loading. Use separate worktrees and one writer per shared file/lockfile.
