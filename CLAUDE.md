# Claude Code instructions

Read `AGENTS.md`, `docs/AI_WORKFLOW.md` and `docs/PROJECT_STATUS.md` first; their security and provenance rules apply without exception.

Own Python pipelines, geographic dataset processing, spatial analysis and simulations in `pipelines/` and `gis/`, with associated tests. Codex owns backend/database/SDK/deployment integration; Antigravity owns frontend/design/maps/browser testing.

Use a dedicated branch and worktree, never another agent's checkout. Do not edit root manifests, lockfiles, migrations, CI or shared status documents concurrently: agree an owner and hand off requested changes to Codex. Use the existing uv lockfile; never copy restricted data or credentials into fixtures. No commit/push without user authorization; both deployment workflows are paused; do not re-enable them.

Before handoff, provide branch/base/commit IDs, changed paths, commands and actual results, ignored dataset inventory with licenses/provenance, outstanding issues and any uncommitted changes. Preserve the existing pipeline branches; integration is not permission to replace current main with an older branch.
