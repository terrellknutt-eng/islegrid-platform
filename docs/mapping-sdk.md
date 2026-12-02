# ISLE GRID Mapping SDK & Embed Security Guide (`v0.3.0`)

Two npm-compatible ESM packages, version **0.3.0**, interface version **1.0** (`SDK_INTERFACE_VERSION`):

| Package          | Entry point        | Contents                                                                                                                                                                      |
| ---------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `@islegrid/sdk`  | `.`                | Framework-independent `/v1` client (`createIsleGridClient`), typed API records, GeoJSON helpers, layer contracts, brand themes, and `islegrid.embed.v1` postMessage protocol. |
|                  | `./v1`             | Direct spatial REST v1 client + error/retry-after types.                                                                                                                      |
|                  | `./venue-3d`       | `VenueMapPluginContract` and OpenAPI-aligned `VenueLayoutResponseV1` contracts.                                                                                               |
|                  | `./embed-protocol` | Strict `postMessage` origin & schema validator (`isAllowedEmbedOrigin`, `parseEmbedMessage`, `assertNoUrlSecrets`).                                                           |
| `@islegrid/maps` | `./react`          | React components (`IsleGridMap`, `VenueMap`, `VenueLayout3D`, `EventHeatmap`, `CarnivalRouteMap`, `ParkingMap`, `SpatialAnalyticsMap`) using `react` / `react-dom` as peers.  |
|                  | `./embed`          | Single framework-neutral renderer (`mountIsleGridMap`), Shadow-DOM custom elements (`<islegrid-venue-map>`, `<islegrid-map>`), and `VENUE_EMBED_CSS`.                         |
|                  | `./styles.css`     | Isolated stylesheet strictly scoped to `:host` and `.ig-embed-*` with `isolation: isolate; contain: layout style`.                                                            |
|                  | `.`                | MapLibre/Three.js lazy loaders, spatial utilities, and WGS84 ↔ local-meter helpers (zero synthetic/fictional fixtures shipped).                                               |

Every integration (React, `<islegrid-venue-map>` Web Component, and optional iframe embed) shares **one single renderer** (`packages/maps/src/embed/core.ts`).

## 1. Install & Version Pinning

### Local Workspace (Monorepo)

Both packages are npm workspaces (`packages/sdk`, `packages/maps`). Import `@islegrid/sdk` and `@islegrid/maps/react` or `@islegrid/maps/embed` directly.

### External Host App (Local Tarball)

Build and verify the versioned tarballs (the packager automatically fails if any synthetic fixture pattern is present):

```sh
npm run sdk:pack
# Outputs:
#   dist/npm/islegrid-sdk-0.3.0.tgz
#   dist/npm/islegrid-maps-0.3.0.tgz
```

Pin exact tarball versions in the host app's `package.json` (never floating ranges for vendored tarballs) and commit the host lockfile (`package-lock.json` / `pnpm-lock.yaml`) with SHA-512 integrity hashes:

```json
{
  "dependencies": {
    "@islegrid/sdk": "file:./vendor/islegrid-sdk-0.3.0.tgz",
    "@islegrid/maps": "file:./vendor/islegrid-maps-0.3.0.tgz",
    "maplibre-gl": "6.20.0",
    "react": "^19.0.0",
    "react-dom": "^19.0.0"
  }
}
```

`react` and `react-dom` (`>=18 <20`) are optional `peerDependencies` of `@islegrid/maps` and are never bundled inside it, preventing duplicate React runtimes.

## 2. Usage (Single Renderer)

### Framework-Neutral Web Component (Shadow-DOM Isolated)

```html
<islegrid-venue-map
  api-base-url="/api/islegrid"
  venue-id="684fc404-9f72-5f1b-8989-c9776dac642b"
  event-id="EVT-JM-2026-01"
  theme="jamaicahub"
  height="520px"
  language="en-JM"
  permitted-layers="venues,parking"
  mode="3d"
></islegrid-venue-map>

<script type="module">
  import {
    configureIsleGridMaps,
    defineIsleGridVenueMapElement,
  } from '@islegrid/maps/embed';

  configureIsleGridMaps({ workerUrl: '/maplibre-worker.js' });
  defineIsleGridVenueMapElement();
</script>
```

- Pass short-lived scoped tokens via JS property only (`el.embedToken = token`), never as HTML attributes or URL query parameters.
- Listen to `islegrid:state`, `islegrid:status`, `islegrid:mode`, `islegrid:select`, and `islegrid:error`.

### React Host Component

```tsx
import 'maplibre-gl/dist/maplibre-gl.css';
import '@islegrid/maps/styles.css';
import { configureIsleGridMaps, VenueMap } from '@islegrid/maps/react';

configureIsleGridMaps({ workerUrl: '/maplibre-worker.js' });

export function HostVenueView() {
  return (
    <VenueMap
      apiBaseUrl="/api/islegrid"
      venueId="684fc404-9f72-5f1b-8989-c9776dac642b"
      eventId="EVT-JM-2026-01"
      theme="jamaicahub"
      height={520}
      language="en-JM"
      permittedLayers={['venues', 'parking']}
      mode="3d"
    />
  );
}
```

## 3. CSS & Theme Isolation

- **Shadow DOM**: `<islegrid-venue-map>` and `<islegrid-map>` mount inside an open Shadow Root with `VENUE_EMBED_CSS` (`:host { isolation: isolate; contain: layout style; }`), preventing host CSS from breaking the map and preventing map styles from bleeding into the host page.
- **React / Light DOM**: Import `@islegrid/maps/styles.css`. All selectors are prefixed with `.ig-embed-*`, wrapped in `isolation: isolate; contain: layout style;`, and customized via CSS custom properties (`--ig-bg`, `--ig-text`, `--ig-muted`, `--ig-primary`, `--ig-secondary`, `--ig-border`, `--ig-radius`). No global element selectors (`body`, `html`, `button`, `a`, `h1`) are emitted.

## 4. Security, CSP & Caching Requirements

### Secrets & Authorization

- **Never put API keys or tokens in URLs**: `assertNoUrlSecrets` rejects secret query/hash parameters (`api_key`, `token`, `embed_token`, `access_token`, etc.).
- **Server-side API keys only**: `createIsleGridClient` throws if `apiKey` is provided in a browser runtime. Use either:
  1. Public approved / `auto_verified` endpoints directly,
  2. A same-origin partner server proxy (`/api/islegrid`) that attaches `X-API-Key` server-side, or
  3. A short-lived, origin- and resource-scoped embed token passed via `Authorization: Bearer <token>` (`embedToken` / `getEmbedToken`).
- **API-enforced permissions**: Tenant, venue, event, and layer restrictions are enforced on the API, not in UI props.
- **`postMessage` validation**: When embedding via iframe, validate both `event.origin` (`isAllowedEmbedOrigin(origin, allowlist)` — never `'*'`) and payload schema (`parseEmbedMessage(data)` for `islegrid.embed.v1`).

### Required Host & Embed CSP Headers

- **Embed route (`apps/web/next.config.ts`)**: Configure `ISLEGRID_EMBED_FRAME_ANCESTORS` with an explicit comma-separated allowlist of host origins (default `'self'`, never `'*'`). The route sets `Content-Security-Policy: frame-ancestors ...; object-src 'none'; base-uri 'self'`, `X-Content-Type-Options: nosniff`, and `Referrer-Policy: strict-origin-when-cross-origin`.
- **Host application CSP**:
  - `connect-src`: include your `/api/islegrid` proxy or public ISLE GRID API origin.
  - `worker-src 'self' blob:`: required for the MapLibre GL web worker (`/maplibre-worker.js`).
  - `style-src 'self' 'unsafe-inline'`: required for MapLibre canvas/popup inline styles (or Shadow DOM style injection).
  - `frame-src`: if using optional iframe mode, allowlist only the exact ISLE GRID embed origin.

### Caching & Rate Limits

- API responses emit `ETag` keyed by `(authorization_scope, dataset_version, approval_state, payload)`, `Vary: Origin, Authorization, X-API-Key, Accept-Encoding`, and `X-ISLEGRID-Cache-Scope`.
- Authenticated/scoped responses are forced to `Cache-Control: private` (never `public`) so shared caches cannot leak data across tenants.
- Rate limits return `X-RateLimit-Limit`, `X-RateLimit-Remaining`, `X-RateLimit-Reset`, and `429` with `Retry-After` (exposed on `V1ApiError.retryAfterSeconds`).

## 5. Upgrade & Rollback

### Upgrade

1. Generate and verify new tarballs: `npm run sdk:pack && node scripts/verify-host-app.mjs`.
2. Check `SDK_INTERFACE_VERSION` (minor bumps `0.2.0` -> `0.3.0` are backwards-compatible; major bumps document migrations).
3. Copy new `.tgz` files into the host app's `vendor/` directory, update exact paths in `package.json`, run `npm install`, and run host smoke tests.

### Rollback

1. Revert the host `package.json` and lockfile to the previous pinned tarball versions (e.g., `islegrid-sdk-0.2.0.tgz` and `islegrid-maps-0.2.0.tgz`).
2. Re-run `npm ci` in the host app to restore exact lockfile integrity.
3. If an embed token was compromised during rollout, revoke it immediately on the server and clear client state (`client.setEmbedToken(null)`).
