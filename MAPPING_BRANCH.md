# Mapping branch

This branch contains **only the party and venue mapping product**. The full ISLE GRID site (explore, datasets, intelligence, Carnival, admin) stays on `main` and is parked for now.

## Goal

1. **Operators** sign in on JamaicaHub and upload or draw their party map: stages, bars, toilets and gates.
2. **Operators** track admissions at each gate (scanned tickets per gate).
3. **Guests** see the party in 3D, with the operator's layout and directions to where they want to go.
4. **Guests** find their friends inside the party. Sharing is opt-in, crew only, and ends after the event.

## What is here

| Path                     | Contents                                                                             |
| ------------------------ | ------------------------------------------------------------------------------------ |
| `apps/web/app/page.tsx`  | Mapping home page                                                                    |
| `apps/web/app/venues/3d` | 3D party / venue map: real OpenStreetMap footprints, with estimated heights labelled |
| `packages/maps`          | Reusable MapLibre / 3D map component that JamaicaHub can embed                       |
| `packages/sdk`           | Typed API client                                                                     |
| `apps/api`               | FastAPI backend: venues, exterior and layout endpoints                               |

The backend data pipelines are still in the repo, but the website on this branch no longer exposes them.

## Run it

```sh
npm install
npm run dev:api
npm run dev:web
```

`dev:api` serves the API on http://127.0.0.1:8000. `dev:web` serves the site on http://127.0.0.1:3000.

## Rules

- Never invent a layout, gate, exit or crowd number.
- Layouts come from the operator and are labelled "organizer-provided".
- Gate figures are scanned-ticket admissions, not crowd counts.
- Friend location is opt-in and visible only to the crew.

The plan and the prompts are in `docs/MAPPING_GUIDE.pdf`.

## JamaicaHub integration

For the Antigravity step-by-step plan to connect this map to JamaicaHub, see `docs/JAMAICAHUB_INTEGRATION.pdf` (steps A1–A6).

## Current guide

`docs/JAMAICAHUB_BUILD_GUIDE.pdf` (3 Dec 2026) replaces `docs/JAMAICAHUB_INTEGRATION.pdf`. Antigravity is manager, backend and frontend builder; steps A1–A8 (A8 = go live on jamaicahub.co).

## Data on this branch

The venue list and 3D building data the API needs are committed under `data/processed/observed/jm/`. They are OpenStreetMap-derived (ODbL) and contain no personal data. See the README in that folder. Run `npm run dev:api` from this folder and `/v1/venues` works without the pipelines.

## Antigravity instructions

Everything Antigravity needs is in one file: `docs/ANTIGRAVITY_INSTRUCTIONS.md` (standing instruction, decisions, backend spec, steps I1–I8, A7, A8, checklist). It replaces `docs/ANTIGRAVITY_JAMAICAHUB_IMPROVE.md`.
