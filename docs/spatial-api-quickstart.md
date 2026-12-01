# ISLE GRID Spatial API (`/v1`) — Developer Quickstart

The ISLE GRID Spatial API provides versioned, read-only REST and GeoJSON access to Caribbean geospatial datasets, venues, 3D venue layouts, events, parking, Carnival corridors, and aggregated mobility analytics.

- **OpenAPI / Swagger UI (development):** `http://127.0.0.1:8000/docs`
- **Coordinate Reference System (interchange):** `EPSG:4326` (`[longitude, latitude]`)
- **Provenance classes:** Every response includes `data_kind` (`observed`, `estimated`, or `synthetic`), `dataset_version`, `last_updated`, `source`, and `license`.

---

## 1. Authentication & Role-Based Access

Commercial and partner endpoints require an API key passed via either:

- `X-API-Key: <your-api-key>`
- `Authorization: ApiKey <your-api-key>`

| Role                     | Scopes                                                                                                 | Local dev key (`development`/`test` only) |
| ------------------------ | ------------------------------------------------------------------------------------------------------ | ----------------------------------------- |
| **Public** (no key)      | `health`, `countries`, `datasets`, `venues`, `venue layouts`, `carnival routes`, `parking`, `hotspots` | —                                         |
| **Developer**            | Public endpoints + `events:read` (`/v1/events`)                                                        | `islegrid-dev-key`                        |
| **Partner / Enterprise** | Developer endpoints + `gates:read` (`/v1/gates`) + `mobility:read` (`/v1/analytics/foot-traffic`)      | `islegrid-partner-key`                    |

> **Production note:** Local development keys are automatically disabled when `ISLEGRID_ENVIRONMENT=production`. Configure SHA-256 hashed keys in `ISLEGRID_V1_API_KEYS_JSON` (server-side only).

---

## 2. Privacy & Aggregation Guarantees

Restricted endpoints (`/v1/gates`, `/v1/analytics/foot-traffic`) are strictly scoped to `partner` and `enterprise` keys and emit `Cache-Control: private, no-store`. Responses contain **aggregated counts and densities only** — never raw personal location history, ticket identities, or private customer information.

---

## 3. Quick cURL Examples

```sh
# 1. Health check (public)
curl -s http://127.0.0.1:8000/v1/health

# 2. List countries with ISO-2 filter
curl -s "http://127.0.0.1:8000/v1/countries?country=JM"

# 3. Venues as GeoJSON inside a bounding box (west,south,east,north)
curl -s "http://127.0.0.1:8000/v1/venues?country=JM&bbox=-77.0,17.9,-76.7,18.1&format=geojson&limit=25"

# 4. Sourced events (requires Developer or Partner key)
curl -s -H "X-API-Key: islegrid-dev-key" \
  "http://127.0.0.1:8000/v1/events?country=JM&date_from=2026-01-01&date_to=2026-12-31"

# 5. Restricted gate counts & aggregated foot-traffic (Partner/Enterprise key only)
curl -s -H "X-API-Key: islegrid-partner-key" \
  "http://127.0.0.1:8000/v1/gates?country=JM"

curl -s -H "X-API-Key: islegrid-partner-key" \
  "http://127.0.0.1:8000/v1/analytics/foot-traffic?country=JM"
```

---

## 4. Query Parameters

| Parameter               | Type                | Description                                                       |
| ----------------------- | ------------------- | ----------------------------------------------------------------- |
| `country`               | `string`            | ISO-2 (`JM`) or ISO-3 (`JAM`) country filter                      |
| `bbox`                  | `w,s,e,n`           | Bounding box in `EPSG:4326`                                       |
| `date_from` / `date_to` | `YYYY-MM-DD`        | Inclusive date range filter                                       |
| `category`              | `string`            | Category filter (e.g. `Entertainment`, `parking`)                 |
| `parish`                | `string`            | Parish / region filter                                            |
| `year`                  | `integer`           | Festival / dataset year                                           |
| `limit` / `offset`      | `integer`           | Pagination controls (`limit` 1–200)                               |
| `format`                | `json` \| `geojson` | Output format (`geojson` returns an RFC 7946 `FeatureCollection`) |

---

## 5. Caching, Rate Limiting & Errors

- **Caching:** Public endpoints return a weak `ETag` and `Cache-Control: public, max-age=60`. Send `If-None-Match: <etag>` to receive `304 Not Modified`.
- **Rate Limiting:** Every `/v1/*` response includes `X-RateLimit-Limit`, `X-RateLimit-Remaining`, and `X-RateLimit-Reset`. Exceeding the window returns `429 Too Many Requests` with `Retry-After`.
- **Structured Errors:** All errors follow:
  ```json
  {
    "error": {
      "code": "insufficient_scope",
      "message": "API key lacks required scope 'gates:read'",
      "status": 403,
      "request_id": "req_..."
    }
  }
  ```

---

## 6. TypeScript SDK (`@islegrid/sdk`)

```ts
import { createSpatialV1Client, V1ApiError } from '@islegrid/sdk';

const client = createSpatialV1Client('http://127.0.0.1:8000', {
  apiKey: process.env.ISLEGRID_API_KEY,
});

try {
  const venues = await client.listVenues({
    country: 'JM',
    limit: 20,
    format: 'geojson',
  });
  const gates = await client.listGates({ country: 'JM' });
  console.log(venues, gates.meta.data_kind);
} catch (err) {
  if (err instanceof V1ApiError) {
    console.error(err.status, err.code, err.message, err.requestId);
  }
}
```
