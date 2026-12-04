# JamaicaHub improvement prompt for Antigravity (4 Dec 2026)

Written by Claude after reading JamaicaHub `main` at `ffb3d1b` (github.com/matthewaberdeen11/kingstonhub-bd9e97f6). I couldn't open the sandbox dashboard (https://jamaicahub-sandbox.pages.dev/dashboard/events) because it needs an operator sign-in, so the findings below come from the code.

## Decisions (already made, don't re-open)

1. **Keep ISLE GRID.** It is the single source for venues, parking, surroundings and 3D buildings. JamaicaHub keeps people data: accounts, tickets, operator layouts, scans and friend locations. The zone analysis (noise, parking, foot traffic) is built in ISLE GRID, from real sources, and JamaicaHub reads it over the API. JamaicaHub's hand-made copies are retired:
   - `src/lib/venueRepository.ts`: 18 hard-coded venues and prototype events.
   - `src/lib/spatialGeneratedStats.ts`: a frozen 25-venue snapshot.
   - `src/lib/locationIntel.ts`: 14 hand-picked noise receptors.
2. **What each zone metric is allowed to be:**

   | Metric       | Source                                                                                                                                                                 | Label                                                                                                                                         |
   | ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
   | Noise        | Distance from the venue to sensitive places mapped in OSM (hospitals, clinics, schools, places of worship, care homes, residential land use) within 100, 250 and 500 m | "Noise screening (distance to sensitive places), not measured sound"                                                                          |
   | Parking      | OSM parking areas within 500 m: count, area in m², walking distance                                                                                                    | Capacity comes only from the OSM `capacity` tag. Otherwise "≈ N spaces (estimated from area ÷ 25 m²)" with the method shown, or "Unavailable" |
   | Foot traffic | Measured data only: gate admissions from JamaicaHub scans, plus any licensed counts imported through ISLE GRID's `mobility:validate`                                   | Shown only where measured; otherwise "Unavailable". No popularity proxies presented as foot traffic                                           |
   | Transit      | OSM bus stops and taxi stands within 500 m                                                                                                                             | Count and nearest distance                                                                                                                    |

3. **Venue approval.** The 340 ISLE GRID venues are `auto_verified`, which our data policy (rev 03) allows to be published. They must be labelled **"automatically verified (source-backed)"** with their confidence. Claude doesn't mark them "human-approved". Only a person (Terrell) can do that, venue by venue, in the review screen built in step I3.
4. **One layout tool.** JamaicaHub has two editors that overlap: `VenueLayoutPlanner.tsx` (1,359 lines) and `EventMapEditorPage.tsx`. Merge them into one customizable editor.
5. **Find My Friend gets rebuilt on Supabase.** It currently syncs only through `BroadcastChannel` and `localStorage`, so friends on **different phones never see each other**. It also starts GPS as soon as anyone opens the site (`src/lib/liveLocation.ts`) and is wired to `LIVE_JAMAICAHUB_PROTOTYPE_EVENTS`. The `event_friend_crews` table already exists (migration `20261129150000`) and becomes the base.

## Paste into Antigravity

Paste the standing instruction from page 3 of `docs/JAMAICAHUB_BUILD_GUIDE.pdf` first, then this. It replaces steps A1–A6 of that guide; A7 (test and pull request) and A8 (go live) still apply afterwards.

```text
You are Antigravity: manager, backend and frontend builder. It is just you and Terrell (Claude is not available). Repos: JamaicaHub (~/Desktop/jamaicahub-mapping, branch islegrid/improve from latest main) and ISLE GRID (~/Desktop/islegrid-mapping, branch mapping). Read docs/ANTIGRAVITY_JAMAICAHUB_IMPROVE.md in ISLE GRID first: the "Decisions" section is final.

Work in the order I1 → I8. For each step: plan, build, test, screenshots (phone 375px + desktop), update PLAN.md, then COMMIT AND PUSH YOURSELF without asking (this overrides the "wait for commit" line in the standing instruction): only when lint, typecheck, tests and build pass; run `git diff --cached` first and never commit secrets, .env files, credentials or real location data; one commit per step with a clear message ("I3: swap venue data to ISLE GRID"); push only the working branches (islegrid/improve in JamaicaHub, mapping in ISLE GRID). Never push to main, never force-push, never merge, never deploy. If checks fail, fix them first; if you cannot, commit nothing and report. Local Supabase and local ISLE GRID only; no deploy, no production database.

I1 · Audit (read only). Sign in to the local JamaicaHub as a test operator (create one with the repo's seed or sign-up flow; never use real credentials) and walk /dashboard/events, event create/edit, the venue map editor, the layout planner, gate ops, the event page as a guest, and Find My Friend. List every bug, dead button, confusing label, hard-coded/sample/prototype data (venueRepository.ts, spatialGeneratedStats.ts, locationIntel.ts, LIVE_JAMAICAHUB_PROTOTYPE_EVENTS, sample maps migration 20261130140000, "auto capacity"). Output a table: screen → problem → fix → step. No edits except PLAN.md.

I2 · ISLE GRID zone analysis (backend, in ~/Desktop/islegrid-mapping). Add a pipeline step that, for every venue in data/processed/observed/jm/venue-review/LATEST, computes from the Jamaica OSM extract (data/processed/observed/jm/jm-osm-geofabrik-*; if missing in this folder, copy the needed layer from ~/Desktop/islegrid-platform/data, do not commit the raw extract):
 - noise screening: count + nearest name/distance of OSM sensitive places (amenity=hospital|clinic|school|college|university|place_of_worship|nursing_home, landuse=residential polygons) within 100/250/500 m; flag = "review" if any within 250 m, else "clear"; label "screening, not measured sound".
 - parking: OSM amenity=parking polygons/points within 500 m: count, total area m², nearest walking-straight-line distance, capacity from the OSM capacity tag only; estimated_spaces = floor(area/25) with data_kind "estimated" and method text.
 - transit: highway=bus_stop and amenity=taxi within 500 m.
 - foot_traffic: always {"status":"unavailable"} unless measured counts exist for that venue.
 Use a projected CRS (JAD2001 / Jamaica Metric Grid, EPSG:3448) for distances and areas. Write a versioned run folder with LATEST, a manifest (sources, licence ODbL, method, run time), and commit only the small output (venue_context.geojson + manifest.json) to the mapping branch, like the venue data. Add GET /v1/venues/{id}/context (and include a short context summary in GET /v1/venues) in apps/api. Python tests for the calculations and the endpoint, including a venue with no parking ("unavailable", not 0). Run npm run lint:python and npm run test:python.

I3 · Venue data in JamaicaHub (backend + frontend). Replace venueRepository.ts, spatialGeneratedStats.ts and locationIntel.ts reads with calls to ISLE GRID (VITE_ISLEGRID_API_URL): venue list, venue detail, venue context. Cache with react-query. Show each venue's verification label + confidence ("automatically verified (source-backed) · 0.85") and the OSM credit. Delete the prototype events and sample data from runtime code (keep anything needed for tests under test folders only). Add a new migration that removes the public read of sample maps. Build an admin-only "Venue review" screen in JamaicaHub (Terrell's account) that lists ISLE GRID venues with their evidence and lets a human mark a venue approved / needs review / rejected; store decisions in a new JamaicaHub table venue_reviews (venue_id, decision, note, reviewer_id, decided_at) with RLS (admins only), and show "approved by JamaicaHub team" only for venues a human approved. Never bulk-approve automatically.

I4 · Address → location → map (frontend + small backend). In event create/edit (src/jamaica/dashboard/EventsSection.tsx):
 - Address field: as the operator types, suggest ISLE GRID venues by name/parish (local filtering, instant). Offer "Search address" as a button that calls OpenStreetMap Nominatim once (no search-as-you-type: Nominatim's usage policy forbids autocomplete), restricted to Jamaica, with a proper User-Agent/Referer and the existing 30-day browser cache.
 - After a pick, show an accurate 2D map (MapLibre GL + OpenStreetMap raster/vector tiles, OSM credit) right under the field with a draggable pin so the operator can correct the spot; save lat/lng plus location_source (venue_list | geocoder | pin_adjusted).
 - Then show a card: "Make a party map for this location" → opens the editor (I5) centred on that point with the OSM building outline under it; and "Not now".
 - Everywhere a location is shown (event cards, event page, ticket/wallet, venue page, operator event list) render the same small 2D map automatically under the address (lazy-loaded, static fallback image if WebGL fails, "Open in Google Maps / Apple Maps" links). If there is no location, show "Location not set", never a default pin.

I5 · One customizable party-map editor. Merge VenueLayoutPlanner.tsx and EventMapEditorPage.tsx into one editor at /dashboard/events/:id/map:
 - Base: the I4 2D map (or the ISLE GRID 3D venue if available), optional uploaded image/PDF as a traced underlay with opacity and alignment handles.
 - Palette of items the operator places: stage (with facing), bar, toilet, gate/entrance, exit, first aid, VIP, food, info, charging, plus free-drawn zones (polygons), fences (lines) and walking paths (lines). Every item: name, colour, icon, optional note, optional operator-entered capacity (blank stays blank; remove any "auto capacity").
 - Move, resize, rotate, duplicate, delete, multi-select, snap to grid, undo/redo, layers (show/hide), keyboard shortcuts, touch support on phones.
 - Templates the operator can start from (blank, "street party", "lawn fete", "club night") that only add empty labelled shapes the operator then positions — never real-looking gates or exits placed automatically. Remove the auto-guessing in src/lib/mapImageTo3D.ts.
 - Draft / Publish with version history and "Organizer-provided layout · version N · published <date>"; publish creates event_gates from gate items. Export PNG.
 - Store as GeoJSON (EPSG:4326) in the existing event map tables via new migrations; RLS: event operators write, ticket holders read the latest published version only.

I6 · Gate tracking. Scans carry gate_id (gate picker in the web DoorScanner and iOS DoorScannerView, remembered per device). Operator dashboard (GateOpsSection.tsx): per gate, admissions per 15 minutes + running total, live via Supabase Realtime, labelled "Admissions (tickets scanned)". States "No scans yet", "Unavailable", "Gate not recorded" for old scans. No crowd/capacity % unless the operator entered a capacity.

I7 · Guest party map. On the event page, ticket holders see the published layout on the 2D map with a 3D toggle (ISLE GRID /venues/3d embed via VITE_ISLEGRID_MAP_URL when the venue has a 3D exterior), the venue context card from I2 (parking, transit, noise screening — with labels), and "take me to" routing over operator-drawn paths only, labelled "Guidance only — follow staff and signs".

I8 · Find My Friend rebuild. Replace BroadcastChannel/localStorage sync with Supabase:
 - Change src/lib/liveLocation.ts so GPS never starts on page load; it starts only after the user taps "Share my location", confirms, and the browser/iOS permission ("While Using") is granted.
 - Crews on event_friend_crews (+ members): create a crew or join by code or share link; must hold a ticket for that event; max 3 (keep), ends 06:00 the morning after the event.
 - New table crew_locations (crew_id, user_id, lng, lat, accuracy_m, updated_at; primary key crew_id+user_id; latest point only, no history), RLS: members read their crew, write only their own row. RPCs share_location (member, not expired, point within 2 km of the event) and stop_sharing; pg_cron job every 5 min deletes rows of expired crews.
 - Supabase Realtime subscription so friends move on each other's phones within a few seconds; send at most every 10 s, pause when the page is hidden.
 - Show friends on the I7 map with name, distance, walking direction and "last seen N min ago"; hide after 10 min stale. Big "Stop sharing" button; "Sharing with <crew> until 06:00" banner.
 - Never log coordinates. Test with two different browsers/devices (not two tabs) and record a short screen video.

Finish with A7 from docs/JAMAICAHUB_BUILD_GUIDE.pdf (full test pass, checklist, pull request). Data rules from the standing instruction apply to every step: nothing invented, unknown stays empty/"Unavailable", estimates are labelled as estimates with their method.
```

## Order and effort (rough)

| Step | What                                                            | Size   |
| ---- | --------------------------------------------------------------- | ------ |
| I1   | Audit                                                           | Small  |
| I2   | ISLE GRID zone analysis and `/context` endpoint                 | Medium |
| I3   | Swap venue data to ISLE GRID, add the human review screen       | Medium |
| I4   | Address search, 2D map under every location, "make a map" offer | Medium |
| I5   | One customizable editor                                         | Large  |
| I6   | Gate tracking                                                   | Medium |
| I7   | Guest party map                                                 | Medium |
| I8   | Find My Friend rebuild                                          | Medium |
