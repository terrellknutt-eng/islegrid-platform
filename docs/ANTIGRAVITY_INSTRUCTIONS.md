# Antigravity: all instructions for the JamaicaHub party map

One file with everything Antigravity needs. Updated 4 Dec 2026. It replaces `ANTIGRAVITY_JAMAICAHUB_IMPROVE.md` and the prompts in `JAMAICAHUB_BUILD_GUIDE.pdf`. The PDF stays as background reading only.

**How to use it**

1. Open `~/Desktop/jamaicahub-mapping` as the Antigravity workspace and add `~/Desktop/islegrid-mapping` as a second folder. If the JamaicaHub folder doesn't exist yet, step I1 creates it.
2. Start a new Antigravity conversation for each step.
3. Paste **Box 1 (standing instruction)**, then the box for the step: I1 → I8, then A7, then A8 (only when you're ready to go live).
4. Antigravity commits and pushes its own work after each step, once all checks pass. It never merges or deploys; you do that.

---

## Box 1 · Standing instruction (paste at the start of every conversation)

```text
You are Antigravity. You are the MANAGER, the BACKEND builder and the FRONTEND builder of the JamaicaHub party-map project. It is just you and Terrell.

Repos:
- JamaicaHub: github.com/matthewaberdeen11/kingstonhub-bd9e97f6, local clone ~/Desktop/jamaicahub-mapping, working branch islegrid/improve (made from latest main). Vite + React + TypeScript + Supabase (Postgres, Auth, Storage, Edge Functions, Realtime) + an iOS app. Terrell and Matthew work on it together; no permission step is needed, but changes reach main only through a pull request.
- ISLE GRID: ~/Desktop/islegrid-mapping, branch mapping. Source of venues (GET /v1/venues, /v1/venues/{id}, /v1/venues/{id}/layout), parish per venue, and the 3D venue view (/venues/3d?venueId=...). Start with: npm run dev:api (http://127.0.0.1:8000) and npm run dev:web (http://127.0.0.1:3000).

Read first: JamaicaHub README, AGENTS.md, CLAUDE.md, GEMINI.md; ISLE GRID MAPPING_BRANCH.md, AGENTS.md, docs/DATA_POLICY.md, docs/ANTIGRAVITY_INSTRUCTIONS.md (this file; its "Decisions" and "Backend spec" sections are final).

Scope ONLY: operator map upload/editor, gate tracking, guest 3D/2D party map with directions, Find My Friend, venue data, event location + 2D maps, and tidying the screens these touch. Do not touch payments, payouts, ticket sales/checkout, Carnival analytics or unrelated pages.

Data rules: never invent a layout, gate, toilet, exit, capacity, crowd, noise or foot-traffic number. Layouts are operator-made and labelled "Organizer-provided". Gate figures are "Admissions (tickets scanned)", never "people inside". Unknown stays empty or "Unavailable", never 0 unless measured. Estimates are labelled "estimated" with their method. Venues from ISLE GRID are labelled "automatically verified (source-backed)" with confidence; only a human review makes a venue "approved". No sample/demo/prototype data in runtime code; test fixtures live only under test folders. Friend location: opt-in, crew-only, latest point only, deleted when the crew expires (06:00).

Interface rules (every screen you touch):
- Organized, not cluttered. One clear primary action per screen; secondary actions in menus, tabs, drawers or collapsible panels (progressive disclosure). Never remove a feature or its provenance to save space; tuck it away instead.
- One way to do each thing: merge duplicate tools/pages, remove dead buttons and broken links.
- Consistent: reuse the existing design system (colours, type, spacing, buttons, cards, icons); same labels for the same thing everywhere; clear empty, loading and error states.
- Phone first (375 px), then desktop; touch targets ≥ 44 px; no horizontal scrolling; keyboard and screen-reader labels on controls.
- Lists are organized: grouped (e.g. venues by parish), sortable, searchable, filterable, paginated or virtualized when long.

Security: RLS on every new table, with tests. Service-role keys only inside edge functions, never in browser or iOS code. Never read or print .env or credential files. Never log precise locations. New migrations only; never edit an applied one. Local Supabase and local ISLE GRID only; no remote migration and no deploy until step A8.

Way of working:
- Keep PLAN.md on the JamaicaHub branch up to date: steps, status, decisions, open questions.
- Each step: plan → build → tests → screenshots (phone 375 px + desktop) → update PLAN.md → commit and push.
- Commit and push yourself, without asking, only when lint, typecheck, tests and build all pass. Before each commit run `git diff --cached` and make sure no secrets, .env files, credentials or real location data are included. One commit per step with a clear message (e.g. "I3: venue data from ISLE GRID"). Push only working branches (islegrid/improve in JamaicaHub, mapping in ISLE GRID). Never push to main, never force-push, never merge, never deploy. If checks fail and you can't fix them, commit nothing and report why.
- End every step with: files changed, commands run and results, screenshots, what is NOT done, next step.
```

---

## Decisions (final; Antigravity doesn't re-open these)

1. **ISLE GRID stays the single source of place data**: venues, parish, parking, surroundings and 3D buildings. JamaicaHub keeps people data: accounts, tickets, operator layouts, scans and friend locations. JamaicaHub's hand-made copies are retired:
   - `src/lib/venueRepository.ts`: 18 hard-coded venues and prototype events.
   - `src/lib/spatialGeneratedStats.ts`: a frozen 25-venue snapshot.
   - `src/lib/locationIntel.ts`: 14 hand-picked noise receptors.
2. **Zone metrics** are built in ISLE GRID from real OpenStreetMap data:

   | Metric       | Source                                                                                                                                               | Label shown                                                                                                             |
   | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
   | Noise        | OSM sensitive places (hospital, clinic, school, college, university, place of worship, nursing home, residential land use) within 100, 250 and 500 m | "Noise screening (distance to sensitive places), not measured sound"                                                    |
   | Parking      | OSM parking areas within 500 m: count, area in m², distance                                                                                          | Capacity comes only from the OSM `capacity` tag. Otherwise "≈ N spaces (estimated from area ÷ 25 m²)", or "Unavailable" |
   | Foot traffic | Measured data only: gate admissions from scans, plus licensed counts validated with ISLE GRID `mobility:validate`                                    | "Unavailable" when nothing is measured. No proxies                                                                      |
   | Transit      | OSM bus stops and taxi stands within 500 m                                                                                                           | Count and nearest distance                                                                                              |

3. **Venue approval.** The 340 venues are `auto_verified`, which the data policy allows to be published, labelled "automatically verified (source-backed)". "Approved" only comes from a human decision in the Venue review screen (I3). Nothing is ever bulk-approved automatically.
4. **One layout editor.** `VenueLayoutPlanner.tsx` and `EventMapEditorPage.tsx` are merged into one.
5. **Find My Friend is rebuilt on Supabase.** Today it syncs only through `BroadcastChannel` and `localStorage`, so friends on different phones never see each other. It also starts GPS automatically on page load.

### Already done in ISLE GRID (4 Dec, by Claude)

- **All 340 venues load.** The 3D page used to load only 100; it now pages through the whole list.
- **Every venue has its real parish.** It comes from geoBoundaries parish boundaries: 337 venues fall inside a parish, and 3 coastal ones get the nearest parish within 2 km. Previously every venue showed "Jamaica".
  - Data: `data/processed/observed/jm/venue-parishes/`.
  - Code: `pipelines/src/islegrid_pipelines/venues/parishes.py`.
  - Filtering: `GET /v1/venues?parish=Portland` works.
- **The venue picker is organized:** venues with a 3D view come first, then parishes A–Z, with venues sorted by name and labelled "Name · Category". Code: `apps/web/lib/venue-groups.ts`. JamaicaHub should use the same grouping.
- **Breakdown of the 340 venues:**
  - by type: bar 259, pub 38, nightclub 30, theatre 6, event venue 4, stadium 3.
  - by parish: Saint Catherine 86, Saint Andrew 58, Clarendon 28, Westmoreland 27, Portland 24, Manchester 22, Kingston 21, Saint Thomas 19, Saint Ann 15, Saint Elizabeth 14, Saint James 11, Trelawny 6, Hanover 5, Saint Mary 4.
- **Known data gaps** (Antigravity must show these honestly, not hide them):
  - Several venues have generic names, such as "Bar & Grill" and "Rum Bar".
  - Six names appear twice, in different places.
  - Only 5 venues have a 3D exterior.
  - Show parish and community next to names so they can be told apart. Generic or duplicate names are a reason to send a venue to human review, not to rename it.

---

## Backend spec

**Tables** (JamaicaHub Supabase; coordinates in EPSG:4326, longitude first). In I1, check every name against the existing schema. Reuse or extend existing tables where they fit, for example `event_venue_maps`.

| Table / change                                 | Key columns                                                                                                                                            | Notes                                                                  |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------- |
| `events` (alter)                               | `islegrid_venue_id text null`, `lat`, `lng`, `location_source` (`venue_list` \| `geocoder` \| `pin_adjusted`)                                          | Picked by the operator                                                 |
| `event_layouts` (or extend `event_venue_maps`) | `id, event_id, version, status draft\|published, source = organizer_provided, base_image_path, features jsonb, created_by, published_by, published_at` | `features` is a GeoJSON FeatureCollection. `unique(event_id, version)` |
| Layout feature kinds                           | `stage, bar, toilet, gate, entrance, exit, first_aid, vip, food, info, charging, zone, fence, path`                                                    | Only what the operator placed                                          |
| `event_gates` (new)                            | `id, event_id, layout_feature_id, name, direction in\|out\|both`                                                                                       | Created when a layout is published                                     |
| `ticket_scans` (alter)                         | `gate_id uuid null`                                                                                                                                    | Old scans are shown as "Gate not recorded"                             |
| `crew_locations` (new)                         | `crew_id, user_id, lng, lat, accuracy_m, updated_at`; primary key (`crew_id`, `user_id`)                                                               | Latest point only. Deleted when the crew expires                       |
| `venue_reviews` (new)                          | `venue_id, decision approved\|needs_review\|rejected, note, reviewer_id, decided_at`                                                                   | Admins only                                                            |
| Storage bucket `event-maps` (private)          | `{event_id}/{layout_id}/{file}`                                                                                                                        | Guests get signed URLs, and only for published layouts                 |

**Who can see what** (test every row):

| Data                            | Event operator | Ticket holder       | Crew member              | Admin        | Anyone else |
| ------------------------------- | -------------- | ------------------- | ------------------------ | ------------ | ----------- |
| Draft layouts                   | read / write   | none                | none                     | read         | none        |
| Published layout                | read           | latest version only | none                     | read         | none        |
| `event_gates`                   | read / write   | names               | none                     | read         | none        |
| `ticket_scans`, gate admissions | own events     | none                | none                     | read         | none        |
| `crew_locations`                | none           | none                | own crew; writes own row | none         | none        |
| `venue_reviews`                 | none           | none                | none                     | read / write | none        |

Also add a new migration that removes the public read on sample maps (from `20261130140000`).

**Server functions**

| Function                                | Type                     | Input → output                                                     | Rules                                                                |
| --------------------------------------- | ------------------------ | ------------------------------------------------------------------ | -------------------------------------------------------------------- |
| `publish_event_layout`                  | RPC                      | layout_id → version, published_at                                  | Operator only. Validates the GeoJSON, then creates `event_gates`     |
| `sync-ticket-scans`                     | Edge function (exists)   | scans with gate_id → accepted / rejected                           | Rejects a gate from another event. Keeps the existing dedupe         |
| `gate_admissions`                       | RPC                      | event_id, from, to → per gate: 15-minute buckets and running total | Operator only. No scans returns empty, not zeros                     |
| `join_crew`                             | RPC (extend)             | event_id, code → crew_id, expires_at                               | Ticket holder only. Max 3 people; ends 06:00                         |
| `share_location` / `stop_sharing`       | RPC                      | crew_id, lng, lat, accuracy                                        | Member of a crew that hasn't expired; point within 2 km of the event |
| `expire_crews`                          | pg_cron, every 5 minutes | none                                                               | Deletes locations of expired crews                                   |
| ISLE GRID `GET /v1/venues/{id}/context` | FastAPI (built in I2)    | venue → noise, parking, transit, foot traffic                      | Labels as in the Decisions table                                     |
| Directions                              | Client side              | operator paths + start + target → route                            | Labelled "Guidance only — follow staff and signs"                    |

**Settings**

- **JamaicaHub:**
  - Variables: `VITE_ISLEGRID_API_URL` (local `http://127.0.0.1:8000`) and `VITE_ISLEGRID_MAP_URL` (local `http://127.0.0.1:3000`).
  - Add both to `.env.example`.
- **ISLE GRID:**
  - Add the JamaicaHub dev origin, e.g. `http://localhost:8080`, to `ISLEGRID_CORS_ORIGINS`.
  - Use `apps/api/.env` locally and keep `.env.example` in sync.

---

## Step boxes

### I1 · Manager: set up and audit (read only)

```text
Step I1 - set up and audit. Change nothing except PLAN.md.
1. If missing, clone https://github.com/matthewaberdeen11/kingstonhub-bd9e97f6 to ~/Desktop/jamaicahub-mapping. Create branch islegrid/improve from latest main. Install with the repo's lockfile (check README for bun or npm), start local Supabase and the dev server.
2. Start ISLE GRID (~/Desktop/islegrid-mapping: npm run dev:api, npm run dev:web). Check GET /v1/venues returns 340 venues across pages (limit=200&offset=...) with a parish on each, and /venues/3d loads.
3. Create a local test operator, a test guest and a test friend (seed or sign-up; never real credentials). Walk: /dashboard/events, event create/edit, venue map editor, layout planner, venues pages, gate ops, door scanner, event page as guest, Find My Friend.
4. Output a table: screen → problem (bug, dead button, confusing label, clutter, duplicate tool, fake/sample/prototype data, unorganized list) → fix → step (I2–I8). Must include: venueRepository.ts, spatialGeneratedStats.ts, locationIntel.ts, LIVE_JAMAICAHUB_PROTOTYPE_EVENTS, sample-maps migration 20261130140000, "auto capacity", mapImageTo3D.ts guessing, BroadcastChannel-only Find My Friend, auto-starting GPS.
5. Compare the schema with the Backend spec; mark each item reuse / extend / create.
6. Write all of this into PLAN.md. Commit and push PLAN.md.
```

### I2 · Backend: zone analysis in ISLE GRID

```text
Step I2 - zone analysis in ~/Desktop/islegrid-mapping (branch mapping).
Add pipelines/src/islegrid_pipelines/venues/context.py (same style as venues/parishes.py) that, for every venue in data/processed/observed/jm/venue-review/LATEST, computes from the Jamaica OSM extract (copy the needed layers from ~/Desktop/islegrid-platform/data/processed/observed/jm/jm-osm-geofabrik-* if missing here; do NOT commit the raw extract):
- noise screening: count and nearest name/distance of OSM sensitive places (amenity=hospital|clinic|school|college|university|place_of_worship|nursing_home; landuse=residential) within 100/250/500 m; flag "review" if any within 250 m else "clear"; label "screening, not measured sound".
- parking: OSM amenity=parking within 500 m: count, total area m², nearest distance; capacity only from the capacity tag; estimated_spaces = floor(area/25) marked data_kind "estimated" with the method.
- transit: highway=bus_stop and amenity=taxi within 500 m: count, nearest distance.
- foot_traffic: {"status": "unavailable"} unless measured counts exist.
Distances/areas in EPSG:3448. Write data/processed/observed/jm/venue-context/<run>/venue_context.csv + manifest.json + LATEST and commit only that small output (force-add, like the other committed venue data; update data/processed/observed/jm/README.md).
API: GET /v1/venues/{id}/context, plus a short context summary per venue in GET /v1/venues. Missing data = null/"unavailable", never 0.
Tests in tests/python for the calculations (inside/outside radius, no parking → unavailable) and the endpoint. Run npm run lint:python, npm run test:python, npm run check, npm run build. Commit and push.
```

### I3 · Backend + frontend: venue data and venue organization in JamaicaHub

```text
Step I3 - venues in JamaicaHub come from ISLE GRID, organized and reviewable.
- Replace every runtime use of venueRepository.ts, spatialGeneratedStats.ts and locationIntel.ts with ISLE GRID calls (VITE_ISLEGRID_API_URL): list (page through limit=200&offset), detail, layout, context. Cache with react-query. Remove prototype events and sample data from runtime code (test fixtures only under test folders). New migration removing public read of sample maps.
- Organize venues everywhere they are listed or picked: group by parish (A–Z) with a "With 3D view" group first, sort by name, label "Name · Category", show community/parish to tell same-named venues apart; search box (name, parish, community), filters (category, parish, has 3D), result counts; paginate or virtualize long lists. Mirror ISLE GRID apps/web/lib/venue-groups.ts.
- Venue card/page: name, category, parish, verification label + confidence ("automatically verified (source-backed) · 0.85"), small 2D map (see I4), context summary (I2) with its labels, OSM credit. Details behind "More" / tabs, not all on one wall of text.
- Admin-only "Venue review" screen (Terrell): table of ISLE GRID venues with evidence (source links, confidence, flags such as generic/duplicate names), filters, and Approve / Needs review / Reject + note per venue, stored in venue_reviews (RLS admins only). Show "Approved by JamaicaHub team" only for human-approved venues. Never bulk-approve.
Screenshots: venue list (phone + desktop), search/filter, venue page, review screen. Tests for RLS and the grouping. Commit and push.
```

### I4 · Frontend: address → location → 2D map

```text
Step I4 - event location and automatic 2D maps (src/jamaica/dashboard/EventsSection.tsx and every place a location shows).
- Address field: instant suggestions from ISLE GRID venues (local filter on name/parish/community). A "Search address" button calls OpenStreetMap Nominatim once (no search-as-you-type: Nominatim's policy forbids autocomplete), Jamaica only, proper Referer, keep the 30-day browser cache.
- After a pick: an accurate 2D map (MapLibre GL + OpenStreetMap tiles, OSM credit) appears under the field with a draggable pin to correct the spot. Save lat, lng, islegrid_venue_id (if a venue was picked) and location_source.
- Then a card: "Make a party map for this location" → opens the I5 editor centred there with OSM building outlines; or "Not now".
- Everywhere a location is shown (operator event list, event cards, event page, ticket/wallet, venue page): the same small 2D map appears automatically under the address, lazy-loaded, with "Open in Google Maps / Apple Maps" links and a static fallback if WebGL fails. No location → "Location not set", never a default pin.
- Keep the event form tidy: group fields into sections (Basics, Location, Tickets, Sign-up form, Extras) with only Basics open by default.
Screenshots of each state. Commit and push.
```

### I5 · Frontend: one customizable party-map editor

```text
Step I5 - merge VenueLayoutPlanner.tsx and EventMapEditorPage.tsx into one editor at /dashboard/events/:id/map (redirect the old routes).
- Base: the I4 2D map, or the ISLE GRID 3D venue when available; optional uploaded image/PDF underlay with opacity and alignment handles.
- Palette: stage (with facing), bar, toilet, gate/entrance, exit, first aid, VIP, food, info, charging; free-drawn zones (polygons), fences and walking paths (lines). Each item: name, colour, icon, note, optional operator-entered capacity (blank stays blank; delete "auto capacity").
- Editing: move, resize, rotate, duplicate, delete, multi-select, snap to grid, undo/redo, layers panel (show/hide/lock), keyboard shortcuts, touch gestures on phones.
- Templates (blank, street party, lawn fete, club night) add empty labelled shapes only; nothing placed as a real gate/exit automatically. Remove the guessing in src/lib/mapImageTo3D.ts (tracing an image is fine).
- Uncluttered layout: map takes most of the screen; palette in a compact toolbar; item properties in a side drawer (bottom sheet on phones); advanced options collapsed.
- Draft / Publish with version history and label "Organizer-provided layout · version N · published <date>"; Publish calls publish_event_layout. Export PNG.
- Store GeoJSON per the Backend spec via new migrations + RLS tests.
Screenshots: empty editor, template applied, gate placed, properties drawer on phone, draft, published label, version history. Commit and push.
```

### I6 · Backend + frontend: gate tracking

```text
Step I6 - gate tracking.
- Migration: ticket_scans.gate_id. Edge function sync-ticket-scans accepts gate_id and rejects gates from other events.
- Gate picker in the web DoorScanner and iOS DoorScannerView (remembered per device) before scanning.
- RPC gate_admissions(event_id, from, to) → per gate 15-minute buckets + running total; operator only.
- GateOpsSection.tsx: one card per gate (name, running total, small 15-min chart), live via Supabase Realtime; label "Admissions (tickets scanned)"; states "No scans yet", "Unavailable", "Gate not recorded" for old scans; no crowd/capacity % unless the operator entered a capacity. Stop using spatialGeneratedStats.ts.
Tests (RLS, wrong-event gate, empty event) and screenshots with local test scans. Commit and push.
```

### I7 · Frontend: guest party map

```text
Step I7 - guest party map on the event page (ticket holders only, via holds_event_ticket).
- Published layout on the 2D map; a 3D toggle that embeds VITE_ISLEGRID_MAP_URL/venues/3d?venueId=<islegrid_venue_id>&theme=islegrid-dark when the venue has a 3D exterior ("Estimated height" label kept).
- Tap a place → "Take me there" route over operator-drawn paths only, from the guest's location (only if they allow it) or a chosen gate; label "Guidance only — follow staff and signs".
- Venue context card (I2) collapsed by default: parking, transit, noise screening, with their labels.
- No published layout → "The organizer has not published a map yet" + the 2D location map.
- Must work at phone width and inside the iOS web view. Screenshots. Commit and push.
```

### I8 · Backend + frontend: Find My Friend rebuild

```text
Step I8 - Find My Friend on Supabase.
- src/lib/liveLocation.ts: GPS never starts on page load; only after the user taps "Share my location", confirms, and grants permission (iOS "While Using").
- Crews on event_friend_crews (+ members): create, join by code or share link; ticket holders only; max 3; ends 06:00 the morning after the event. Remove BroadcastChannel/localStorage sync and LIVE_JAMAICAHUB_PROTOTYPE_EVENTS use.
- crew_locations (latest point only) + RPCs share_location / stop_sharing + pg_cron expire_crews, RLS per the Backend spec.
- Supabase Realtime so friends move on each other's phones within seconds; send at most every 10 s; pause when the page is hidden.
- On the I7 map: friend markers with name, distance, direction, "last seen N min ago"; hide after 10 min stale. Banner "Sharing with <crew> until 06:00" and a big "Stop sharing" button. Simple screen: crew list + map + one main button.
- Never log coordinates. Test with two different devices/browsers (not two tabs); record a short screen video. RLS tests: outsiders get nothing; expired crew gets nothing. Commit and push.
```

### A7 · Manager: full test pass and pull request

```text
Step A7 - test everything and open the pull request.
1. JamaicaHub: lint, typecheck, tests, build; Supabase migrations + policy tests on LOCAL Supabase. ISLE GRID (if changed): npm run check, npm run build, npm run lint:python, npm run test:python.
2. Walk the whole flow with the local test accounts: operator signs in → sets address (venue suggestion or search) → adjusts pin → "Make a party map" → places gates/paths → publishes → scans 3 test tickets at 2 gates → gate cards update → guest opens event → 2D/3D map → gets a route → joins crew with friend → sees friend on another device → stops sharing. Admin reviews 3 venues.
3. Tick every line of the checklist at the end of docs/ANTIGRAVITY_INSTRUCTIONS.md and paste results into PLAN.md.
4. Commit and push, then open a pull request from islegrid/improve to main with screenshots, the checklist and a short "what changed / what's not done". Do not merge.
```

### A8 · Backend: go live on jamaicahub.co (only when Terrell says "go live")

```text
Step A8 - go live. Only after the A7 pull request is merged and Terrell says "go live".
1. Read ~/Desktop/islegrid-mapping/docs/RELEASE_GATE.md and report every item not passing. Do not deploy ISLE GRID until Terrell confirms the gate passes or approves an exception in writing.
2. Propose hosting with monthly costs and wait for Terrell's choice. Suggested: mapping site (apps/web) at map.islegrid.com (Cloudflare Pages or Vercel); API (apps/api) at api.islegrid.com (Fly.io, Render or Cloud Run) shipped with the committed data/processed/observed/jm folder.
3. ISLE GRID production settings in the host's secret store (never Git): ISLEGRID_ENVIRONMENT=production; ISLEGRID_CORS_ORIGINS=["https://jamaicahub.co","https://www.jamaicahub.co"]; embedding allowed only for jamaicahub.co (Content-Security-Policy frame-ancestors).
4. JamaicaHub production: VITE_ISLEGRID_API_URL=https://api.islegrid.com, VITE_ISLEGRID_MAP_URL=https://map.islegrid.com. Back up the production database, then apply the new migrations only after Terrell and Matthew both say yes.
5. OSM credit visible on every map.
6. Live smoke test with a test event (map publish, test scan, guest map, friend), then delete the test event.
Report: hosting, URLs, setting names (no values), screenshots, rollback steps.
```

---

## Checklist (done means every box is ticked)

- [ ] Only new migrations; sample maps no longer public; every row of the access table tested on local Supabase
- [ ] Venues come from ISLE GRID (all 340, with parish); grouped by parish with "With 3D view" first; searchable and filterable; verification label and confidence shown
- [ ] Venue review screen works; "Approved" only after a human decision; nothing bulk-approved
- [ ] Address: venue suggestions plus a "Search address" button; 2D map with a draggable pin; "Make a party map" offer; 2D map under every location; "Location not set" when there isn't one
- [ ] One editor: upload or draw, templates, full editing tools; nothing placed automatically; draft, publish and versions
- [ ] Scans carry a gate; admissions per gate per 15 minutes, live; empty, unavailable and "gate not recorded" states
- [ ] Guest map for ticket holders only, 2D and 3D; "Organizer-provided" and "Estimated height" labels; routes say "Guidance only"
- [ ] Zone metrics labelled: noise screening (not measured), parking estimated or OSM capacity, foot traffic "Unavailable" unless measured
- [ ] Find My Friend works across two phones; opt-in only; crew-only; latest point only; ends 06:00 or on Stop
- [ ] Interface: one primary action per screen, no duplicate tools or dead buttons, details tucked into tabs, drawers or collapsible panels, works at 375 px
- [ ] No secrets in browser or iOS code; no coordinates in logs; `.env.example` files updated
- [ ] Lint, typecheck, tests and build pass; screenshots at phone and desktop width
- [ ] Pull request open; reviewed by Terrell (and Matthew) before merge

## Glossary

| Word                                   | Meaning                                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------- |
| Organizer-provided                     | Drawn or uploaded by the operator, who is responsible for it                                                |
| Draft / Published                      | Guests see only the latest published version, with its number and date                                      |
| Admissions                             | Tickets scanned at a gate, not the number of people inside                                                  |
| Estimated height                       | Building height inferred from building type; for looks, not navigation                                      |
| Automatically verified (source-backed) | Venue passed ISLE GRID's automated evidence checks; no human has reviewed it yet                            |
| Crew                                   | Up to 3 friends who joined with the same code; only they see each other; ends 06:00                         |
| RLS                                    | Row-level security: database rules that decide who can read or write each row                               |
| RPC / edge function                    | Supabase server code: an RPC is a database function, an edge function is a small TypeScript server function |
| Parked                                 | Datasets, intelligence and Carnival analytics stay on ISLE GRID `main` for later                            |
