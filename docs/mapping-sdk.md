# ISLE GRID Mapping SDK (Step 18)

Two packages, version **0.2.0**, interface version **1.0** (`SDK_INTERFACE_VERSION`):

| Package          | Entry point | Contents                                                                                                                                                                          |
| ---------------- | ----------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@islegrid/sdk`  | `.`         | Framework-independent TypeScript client for `/v1` (`createIsleGridClient`), typed API records, GeoJSON helpers, layer contracts, brand themes. No DOM, React or MapLibre imports. |
| `@islegrid/maps` | `./react`   | React components: `IsleGridMap`, `VenueMap`, `VenueLayout3D`, `EventHeatmap`, `CarnivalRouteMap`, `ParkingMap`, `SpatialAnalyticsMap`                                             |
|                  | `./embed`   | Framework-neutral `mountIsleGridMap()`, the `<islegrid-map>` custom element, `configureIsleGridMaps()`                                                                            |
|                  | `.`         | Existing helpers (`loadMapModules`, spatial utilities, 3D venue helpers), unchanged                                                                                               |

Every component is a thin wrapper over one shared renderer (`packages/maps/src/embed/core.ts`), so React, web-component and iframe integrations behave the same way.

## Install

In this monorepo, both packages are npm workspaces: import `@islegrid/sdk` and `@islegrid/maps/react`.

For another project (for example JamaicaHub), build installable tarballs:

```sh
npm run sdk:pack
```

```sh
npm install ./islegrid-sdk-0.2.0.tgz ./islegrid-maps-0.2.0.tgz maplibre-gl react react-dom
```

`sdk:pack` writes the tarballs to `dist/npm`. Copy them to the other project, then run the install command there. The published packages ship ESM JavaScript with type declarations and target bundlers (Vite, Next.js, webpack). Nothing is published to a registry yet.

## Use

```tsx
import 'maplibre-gl/dist/maplibre-gl.css';
import { configureIsleGridMaps, IsleGridMap, VenueMap, CarnivalRouteMap } from '@islegrid/maps/react';

// MapLibre needs its worker bundle served by the host (maplibre-gl/dist/maplibre-gl-worker.mjs).
configureIsleGridMaps({ workerUrl: '/maplibre-worker.js' });

<IsleGridMap apiBaseUrl="/islegrid-api" country="JM" layers={['venues', 'events']} />
<VenueMap apiBaseUrl="/islegrid-api" venueId="…" showParking theme="jamaicahub" />
<CarnivalRouteMap apiBaseUrl="/islegrid-api" country="JM" year={2027} />
```

Web component, framework-neutral:

```html
<islegrid-map
  api-base-url="/islegrid-api"
  country="JM"
  layers="venues,events"
  theme="jamaicahub"
  bounds="-77,17.9,-76.7,18.1"
></islegrid-map>
<script type="module">
  import {
    configureIsleGridMaps,
    defineIsleGridMapElement,
  } from '@islegrid/maps/embed';
  configureIsleGridMaps({ workerUrl: '/maplibre-worker.js' });
  defineIsleGridMapElement();
</script>
```

The element emits `islegrid:state` events with the state of each layer.

**iframe:** host `embed.html` (see `examples/sdk-demo/embed.html`) and embed it as `<iframe src="https://…/embed.html?country=JM&layers=venues&theme=jamaicahub">`. Query parameters mirror the widget attributes.

### Props and attributes (all optional unless stated)

| Prop / attribute                                                 | Meaning                                                                                                                                                                                                                        |
| ---------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `apiBaseUrl` / `api-base-url`                                    | Public API URL or a same-origin proxy path                                                                                                                                                                                     |
| `country`                                                        | ISO code, such as `JM`                                                                                                                                                                                                         |
| `layers`                                                         | `venues`, `events`, `event-heatmap`, `hotspots`, `carnival-routes`, `parking`, `foot-traffic`, `gates`                                                                                                                         |
| `bounds`                                                         | `[west, south, east, north]` in WGS84; defaults to the data extent, then the Caribbean                                                                                                                                         |
| `venueId`, `datasetId`, `dateFrom`, `dateTo`, `year`, `category` | Filters passed to `/v1`                                                                                                                                                                                                        |
| `theme`                                                          | `islegrid` (default), `jamaicahub` (pink/green, from the existing venue theme), or a partial `MapTheme` with custom colours, such as CaribbeanHub's. CaribbeanHub's brand colours were not available, so pass them explicitly. |
| `basemapStyle`                                                   | Optional MapLibre style. The default is a tile-free background, so there are no third-party tile requests.                                                                                                                     |
| `workerUrl`                                                      | MapLibre worker URL (or call `configureIsleGridMaps` once)                                                                                                                                                                     |
| `VenueLayout3D.viewerUrl`                                        | Embed the existing ISLE GRID Three.js viewer page; without it, a 2D location fallback is shown                                                                                                                                 |

## Behavior and safeguards

- **States:** each layer reports `loading`, `ready` (feature count, rows without location, classification, source and licence), `empty`, `restricted` (401/403), `unavailable` (404/503) or `error`. The legend shows these states, and one failing layer never breaks the others.
- **Classification is preserved:** `data_kind` is kept on every feature and shown in the legend. Synthetic points are drawn hollow, and any synthetic layer adds a "SYNTHETIC — not observed" banner. `VenueLayout3D` labels fictional or synthetic layouts, and warns when a layout isn't operator-approved, so it can't be used for navigation or exits.
- **No secrets in browsers:** `createIsleGridClient` throws if given an `apiKey` in a browser runtime. Restricted layers (`foot-traffic`, `gates`, and currently `events`) need a server-side proxy that adds the key. The demo shows the pattern with a dev-server proxy.
- **Mobile:** maps fill their container. Touch zoom and pan come from MapLibre, the legend is width-limited, and the map region has an accessible label.

## Isolated demo (tested)

```sh
npm run dev:api
npm run sdk:demo
```

Run the API in one terminal and the demo in another, then open http://127.0.0.1:5180 (web component and iframe) and http://127.0.0.1:5180/react.html (all seven React components).

Verified on 2026-12-01 against the local API:

- The 12 verified venues render, labeled `estimated`.
- Events, the event heatmap and foot traffic show `restricted` without a key.
- Parking and Carnival routes show "No data available".
- The fictional demo venue layout shows its FICTIONAL banner and falls back to 2D.

## Backend requirements (documented, not implemented)

The backend was not redesigned. These gaps limit some components:

1. `/v1/venues/{id}/layout` returns only a summary (no `boundary`, `buildingFootprint`, `zones`, `entrances` or `emergencyExits`). `VenueLayout3D` therefore can't render a standalone 3D scene from the API. It shows a location fallback, or embeds the hosted viewer through `viewerUrl`. Needed: the full `VenueLayoutInput` geometry for approved layouts.
2. `/v1/events` requires an API key, so public event maps need a server proxy. Decide whether public, verified event listings should be readable without a key.
3. `/v1/parking` and `/v1/carnival/routes` currently return no features for Jamaica. The festival pipeline has official closure corridors but no verified route, and closures aren't exposed as a route. Consider a separate `/v1/carnival/closures` layer.
4. The hosted 3D viewer page (`/venues/3d`) doesn't yet read `venueId`, `theme` or `embed` query parameters. Those are needed for `VenueLayout3D` iframe mode.
5. A same-origin proxy (or CORS entry) is needed wherever the SDK is embedded. Cloudflare deployment remains postponed.
