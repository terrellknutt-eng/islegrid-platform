# 3D Venue Mapping (Step 16)

ISLE GRID provides a reusable, interactive 3D/2D venue layout visualization component powered by **Three.js** (procedural geometry and optional `.glb` / `.gltf` models) and **MapLibre GL JS** (geographic `fill-extrusion` context), with an interactive **2D SVG architectural plan fallback** for devices without WebGL or low-power mobile sessions.

## Architecture & Packages

| Layer                             | File                                                 | Purpose                                                                                                                                   |
| --------------------------------- | ---------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| Input schema & validator          | `packages/sdk/src/venue-3d.ts`                       | Framework-independent TypeScript types (`VenueLayoutInput`) and `validateVenueLayoutInput()`                                              |
| Projection, themes & demo fixture | `packages/maps/src/venue-3d.ts`                      | `wgs84ToLocalMeters()`, `getVenueThemePalette()`, `detectWebGLSupport()`, `loadThreeModules()`, and `FICTIONAL_DEMO_VENUE`                |
| Reusable React viewer             | `apps/web/components/venues/venue-layout-viewer.tsx` | `<VenueLayoutViewer>` combining 3D Three.js, 2D SVG fallback, MapLibre geographic context, layer toggles, and information point inspector |
| Demo route                        | `apps/web/app/venues/3d/page.tsx`                    | Live demonstration at `/venues/3d` using `FICTIONAL_DEMO_VENUE`                                                                           |

## Safety & Provenance Rules (Mandatory)

1. **Fictional vs. verified layouts**: Fictional demonstration venues MUST set `isFictional: true`, `dataKind: 'synthetic'`, and `operatorApproval.approved: false`. `validateVenueLayoutInput()` rejects any fictional venue claiming `observed` provenance or operator approval.
2. **Safety-critical navigation & emergency exits**: Real navigation, capacities, and emergency exits MUST use verified, operator-approved venue plans (`operatorApproval.approved: true` and `exit.operatorApproved: true`). Unapproved layouts display a prominent safety warning banner and per-exit warning badges.
3. **Aggregated crowd density only**: Optional `crowdDensity` overlays accept aggregated grid cells (`estimated` or `synthetic` only) — never individual or personal location traces.

## Input Schema (`VenueLayoutInput`)

All geographic coordinates use **EPSG:4326** (`[longitude, latitude]`). Internally, `wgs84ToLocalMeters()` projects coordinates onto a local tangent plane in metres (`+X = east`, `+Y = up`, `+Z = south`) centered on `location`.

| Field               | Type                                       | Required | Description                                                                                                |
| ------------------- | ------------------------------------------ | -------- | ---------------------------------------------------------------------------------------------------------- |
| `venueId`           | `string`                                   | Yes      | Stable venue identifier                                                                                    |
| `name`              | `string`                                   | Yes      | Display name                                                                                               |
| `dataKind`          | `'observed' \| 'estimated' \| 'synthetic'` | Yes      | Provenance class                                                                                           |
| `isFictional`       | `boolean`                                  | Yes      | Marks procedural demonstration fixtures                                                                    |
| `operatorApproval`  | `VenueOperatorApproval`                    | Yes      | Operator approval state (`approved`, `approvedBy`, `planReference`, `safetyNote`)                          |
| `location`          | `VenueGeoLocation`                         | Yes      | Origin `[longitude, latitude]`, `countryIso`, optional `elevationM`, `bearingDeg`, `parish`                |
| `boundary`          | `GeoPolygon`                               | Yes      | Outer site boundary polygon (EPSG:4326)                                                                    |
| `buildingFootprint` | `VenueBuildingFootprint`                   | Yes      | Main structure polygon, `heightM`, optional `levels` and `baseElevationM`                                  |
| `modelUrl`          | `string \| null`                           | No       | Optional `.glb` / `.gltf` URL (falls back to procedural extrusion if omitted or unreachable)               |
| `zones`             | `VenueZone[]`                              | Yes      | Named zones (`stage`, `general_admission`, `vip`, `bar`, `hospitality`, `backstage`, `courtyard`, `other`) |
| `entrances`         | `VenueEntrance[]`                          | Yes      | Entrances / gates (`gateCode`, `role`, `laneCount`, `accessible`)                                          |
| `bathrooms`         | `VenueBathroom[]`                          | Yes      | Restroom locations (`accessible`, `stallCount`, `level`)                                                   |
| `parking`           | `VenueParkingArea[]`                       | Yes      | Parking lots or drop-off bays (optional polygon, `spaces`, `accessibleSpaces`, `distanceM`)                |
| `emergencyExits`    | `VenueEmergencyExit[]`                     | Yes      | Emergency exits (`exitCode`, `widthM`, `assemblyPoint`, `operatorApproved`)                                |
| `accessibility`     | `VenueAccessibilityFeature[]`              | Yes      | Ramps, viewing platforms, step-free routes, drop-offs, elevators, sensory zones                            |
| `crowdDensity`      | `VenueCrowdDensityLayer \| null`           | No       | Optional aggregated density cells (`estimated` or `synthetic` only)                                        |

## QGIS + Blender Workflow (Verified Venues)

1. Digitize verified site boundary, building footprint, and POIs in **QGIS** in `EPSG:4326` (measuring dimensions in `EPSG:3448` for Jamaica).
2. Extrude verified architectural shell or clean photogrammetry in **Blender**, center on the venue origin (`1 Blender unit = 1 metre`, Y-up on glTF export), and export compressed `.glb`.
3. Attach the hosted `.glb` URL to `modelUrl` and record operator sign-off in `operatorApproval` before enabling real emergency exit guidance.

## Integration Examples

### ISLE GRID (Monochrome Default)

```tsx
import { FICTIONAL_DEMO_VENUE } from '@islegrid/maps';
import { VenueLayoutViewer } from '@/components/venues/venue-layout-viewer';

export function ExampleIsleGridVenue() {
  return (
    <VenueLayoutViewer
      venue={FICTIONAL_DEMO_VENUE}
      theme="islegrid"
      initialMode="3d"
    />
  );
}
```

### JamaicaHub (Pink / Green Theme Preset)

```tsx
import type { VenueLayoutInput } from '@islegrid/sdk';
import { VenueLayoutViewer } from '@/components/venues/venue-layout-viewer';

export function JamaicaHubEventVenueMap({
  venue,
}: {
  venue: VenueLayoutInput;
}) {
  return (
    <VenueLayoutViewer
      venue={venue}
      theme="jamaicahub"
      initialMode="3d"
      allowThemeSwitch={false}
    />
  );
}
```
