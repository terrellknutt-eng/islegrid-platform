# ISLE GRID Venue Map & 3D Layout Plugin Contract (`v1.0`)

Single public plugin architecture for embedding verified 2D/3D venue maps (`VenueMap` and `VenueLayout3D`) into host applications such as **JamaicaHub** and **CaribbeanHub** without duplicating renderers or exposing database/API secrets in browser bundles.

> Governing docs: [AGENTS.md](../AGENTS.md) · [DATA_POLICY.md](DATA_POLICY.md) · [RELEASE_GATE.md](RELEASE_GATE.md) · [PROJECT_STATUS.md](PROJECT_STATUS.md) · [mapping-sdk.md](mapping-sdk.md) (`CLAUDE.md` and `docs/AI_WORKFLOW.md` do not exist in this repository.)

## 1. Architecture Principles

- **Single renderer**: All 2D map views share `@islegrid/maps` (`mountIsleGridMap` / MapLibre GL + deck.gl), and 3D views share the existing lazy-loaded Three.js viewer (`VenueLayoutViewer` / `VenueScene3D`). No second renderer is introduced.
- **Server-only secrets**: Database credentials and commercial `X-API-Key` values MUST stay on the host backend. `createIsleGridClient` throws if `apiKey` is passed in a browser runtime; browser embeds call either public `/v1` endpoints or a same-origin host proxy (e.g., `/api/islegrid`).
- **Fail-closed real-data policy**: Only human-approved, operator-verified layouts are served. Unapproved or missing layouts return HTTP `404` (`venue_layout_not_available`) or `availability.status = "unavailable"` with required evidence criteria — never synthetic/fictional geometry or invented capacities/exits.
- **CRS & metric convention**: Geographic anchors and WGS84 GeoJSON interchange use `EPSG:4326` (`[longitude, latitude]`). Interior metric geometry uses local meters (`units: "meters"`, origin `[0, 0]`) anchored to `geo_anchor` + `bearing_deg`.

## 2. Public Plugin Contract (`VenueMapPluginContract`)

Defined in `packages/sdk/src/venue-3d.ts` and implemented by both `VenueMap` and `VenueLayout3D` in `packages/maps/src/react/index.tsx`:

| Prop              | Type                                        | Required | Description                                                                                                             |
| ----------------- | ------------------------------------------- | -------- | ----------------------------------------------------------------------------------------------------------------------- |
| `venueId`         | `string`                                    | Yes      | Stable ISLE GRID venue identifier (e.g., `VEN-JM-001`).                                                                 |
| `eventId`         | `string`                                    | No       | Optional event ID to request an event-specific layout revision (stages, gates, closures).                               |
| `layoutVersion`   | `string`                                    | No       | Optional pinned layout version tag for reproducible renders.                                                            |
| `apiBaseUrl`      | `string`                                    | No       | Public `/v1` base URL or same-origin host proxy (never pass DB/API secrets in browser).                                 |
| `theme`           | `ThemeName \| Partial<MapTheme>`            | No       | Preset (`'islegrid'`, `'jamaicahub'`) or custom brand tokens (e.g., CaribbeanHub palette).                              |
| `enabledLayers`   | `readonly VenueLayerKey[]`                  | No       | Subset of `footprint`, `zones`, `entrances`, `bathrooms`, `parking`, `emergencyExits`, `accessibility`, `crowdDensity`. |
| `locale`          | `string`                                    | No       | BCP 47 locale tag for labels and distance formatting (default: `'en-JM'`).                                              |
| `mode`            | `'2d' \| '3d' \| 'map'`                     | No       | Preferred presentation mode (`'3d'` Three.js, `'2d'` SVG fallback, `'map'` MapLibre).                                   |
| `onSelectFeature` | `(feature: VenueInfoPoint \| null) => void` | No       | Accessible callback fired on click or keyboard activation of a zone, gate, or facility.                                 |
| `onModeChange`    | `(mode: VenueViewerMode) => void`           | No       | Callback fired when the viewer switches modes (including automatic WebGL → `2d` fallback).                              |
| `onStatusChange`  | `(status: VenuePluginStatus) => void`       | No       | Lifecycle state callback (`'loading' \| 'ready' \| 'unavailable' \| 'restricted' \| 'error'`).                          |
| `onError`         | `(error: VenuePluginError) => void`         | No       | Structured error callback (`{ code, message }`).                                                                        |

## 3. Versioned API Layout Contract (`VenueLayoutResponseV1`)

Defined in FastAPI OpenAPI (`apps/api/src/islegrid_api/v1.py`, `GET /v1/venues/{venue_id}/layout?event_id=&layout_version=`) and mirrored in `packages/sdk/src/venue-3d.ts` (`VENUE_LAYOUT_CONTRACT_VERSION = '1.0'`):

| Field              | Type                                 | Purpose                                                                                                         |
| ------------------ | ------------------------------------ | --------------------------------------------------------------------------------------------------------------- |
| `contract_version` | `'1.0'`                              | Schema contract version for forward-compatible evolution.                                                       |
| `venue_id`         | `string`                             | Stable venue identifier.                                                                                        |
| `event_id`         | `string \| null`                     | Optional event identifier when serving an event-specific overlay.                                               |
| `event_revision`   | `string \| null`                     | Revision identifier for event-specific layout updates.                                                          |
| `layout_version`   | `string \| null`                     | Published layout version tag.                                                                                   |
| `approval_status`  | `VenueLayoutApprovalStatusV1`        | `status`, `operator_approved`, `approved_by`, `approved_at`, `plan_reference`, `safety_note`.                   |
| `geo_anchor`       | `VenueLayoutGeoAnchorV1 \| null`     | `EPSG:4326` `[longitude, latitude]`, optional `elevation_m`, `bearing_deg`, `country_iso`, `parish`.            |
| `local_geometry`   | `VenueLayoutLocalGeometryV1 \| null` | Local metric geometry (`units: "meters"`, `origin`, `boundary_m`, `buildings`, `zones`).                        |
| `approved_assets`  | `VenueLayoutApprovedAssetV1[]`       | Approved external `gltf` / `glb` / `cad_plan` / `floorplan_geojson` URLs with SHA-256 and license.              |
| `facilities`       | `VenueLayoutFacilityV1[]`            | Entrances, bathrooms, parking, bars, first-aid, accessibility, emergency exits (`operator_approved`).           |
| `paths`            | `VenueLayoutPathV1[]`                | Pedestrian, accessible step-free, queue, drop-off, and emergency egress routes (`operator_approved`).           |
| `permissions`      | `VenueLayoutPermissionsV1`           | `visibility` (`public` / `partner_restricted`), `allow_embed`, `allow_download`, `safety_navigation_permitted`. |
| `attribution`      | `VenueLayoutAttributionV1`           | `source`, `source_url`, `license`, `data_kind` (`'observed' \| 'estimated'`, never `'synthetic'`).              |
| `last_verified_at` | `string \| null`                     | ISO-8601 UTC timestamp of latest human verification.                                                            |
| `verified_by`      | `string \| null`                     | Named human reviewer or operator authority.                                                                     |
| `availability`     | `VenueLayoutAvailabilityV1`          | `'available' \| 'unavailable'`, `reason`, and `required_evidence` checklist.                                    |
| `meta`             | `V1ResponseMeta`                     | Standard `/v1` envelope metadata (`api_version`, `dataset_version`, `crs: "EPSG:4326"`, etc.).                  |

### OpenAPI Type Generation

FastAPI exposes the live OpenAPI 3.1 schema at `GET /openapi.json` (including `VenueLayoutResponseV1` and all nested models). When the local API is running, regenerate or diff contract types against `/openapi.json` before bumping `VENUE_LAYOUT_CONTRACT_VERSION`.

## 4. Example Usage (Host App + Server Proxy)

```tsx
// Host React component (e.g. JamaicaHub event page) — NO API keys in browser code.
import { VenueLayout3D } from '@islegrid/maps/react';

export function EventVenueSection({
  venueId,
  eventId,
}: {
  venueId: string;
  eventId: string;
}) {
  return (
    <VenueLayout3D
      venueId={venueId}
      eventId={eventId}
      apiBaseUrl="/api/islegrid" // Same-origin server proxy attaching X-API-Key server-side
      theme="jamaicahub"
      locale="en-JM"
      mode="3d"
      enabledLayers={[
        'footprint',
        'zones',
        'entrances',
        'bathrooms',
        'parking',
      ]}
      onStatusChange={(status) =>
        console.info('ISLE GRID layout status:', status)
      }
      onError={(err) =>
        console.warn('ISLE GRID layout error:', err.code, err.message)
      }
    />
  );
}
```

```ts
// Host server-side proxy (Next.js / Node) — secrets stay strictly on the server.
import { createIsleGridClient } from '@islegrid/sdk';

const serverClient = createIsleGridClient({
  baseUrl: process.env.ISLEGRID_API_URL!,
  apiKey: process.env.ISLEGRID_PARTNER_API_KEY!, // Server-only environment variable
});

export async function loadApprovedLayout(venueId: string, eventId?: string) {
  return serverClient.getVenueLayout(venueId, { eventId });
}
```

## 5. Multi-Agent Ownership & Claude Code Handoff

| Area                                                      | Owner       | Scope                                                                                     |
| --------------------------------------------------------- | ----------- | ----------------------------------------------------------------------------------------- |
| Public SDK & React plugin contract + OpenAPI `/v1` schema | Codex       | `packages/sdk/src/venue-3d.ts`, `v1.ts`, `packages/maps/src/react/index.tsx`, `v1.py`     |
| Verified venue geometry, local metric conversion & QA     | Claude Code | Human-verified venue footprints, `geo_anchor`, `local_geometry` (meters), asset checksums |
| Monochrome UI progressive disclosure & browser QA         | Antigravity | `/venues/3d` progressive disclosure, keyboard accessibility, responsive verification      |

### Next Handoff to Claude Code

1. Complete human verification for the first approved Jamaica venue (`data/raw/observed/jm/venues-manual/review_decisions.csv`) and rebuild `islegrid-venues review` + `build` + `islegrid-release`.
2. Build a real-data venue layout ingestion/validation pipeline that converts operator-approved floorplans (GeoJSON/CAD/glTF) into the `VenueLayoutResponseV1` structure (`geo_anchor` in `EPSG:4326`, `local_geometry` in meters, `facilities`, `paths`, `approved_assets` with SHA-256 checksums, and explicit `operator_approved` flags).
3. Wire `GET /v1/venues/{venue_id}/layout` to read only approved, verified layout artifacts passing `islegrid_api.eligibility` (keeping `404` / `unavailable` for all unapproved venues) and verify via `pytest` + OpenAPI schema export.

## Exterior 3D data (development policy rev. 03)

- **Venues:** `verified_venues.geojson` (latest venue review) contains `approved` and `auto_verified` venues. Show `verification_label` ("automatically verified (source-backed)") and `verification_confidence`.
- **Exteriors:** `venue-exteriors-3d/LATEST/buildings_3d.geojson` holds OSM footprints (ODbL) with `height_m`, `height_source = estimated_by_building_type` and `is_venue_footprint`. Render them as `fill-extrusion` with an "estimated height, illustrative only" legend.
- **Anchors:** `manifest.json` gives each site's WGS84 anchor, EPSG:3448 origin, units and transform.
- **Always unavailable:** interior layout, gates, emergency exits, capacity, parking occupancy and live foot traffic stay `unavailable` unless operator-approved plans exist.
