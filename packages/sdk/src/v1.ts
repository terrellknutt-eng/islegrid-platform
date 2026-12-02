import type { DataKind } from './index';
import type {
  VenueLayoutQueryOptions,
  VenueLayoutResponseV1,
} from './venue-3d';

export type V1ResponseFormat = 'json' | 'geojson';

export interface V1ResponseMeta {
  api_version: 'v1';
  dataset_version: string;
  last_updated: string;
  data_kind: DataKind;
  license: string;
  source: string;
  crs: 'EPSG:4326';
  total: number;
  limit: number;
  offset: number;
  has_more: boolean;
}

export interface V1ErrorPayload {
  error: {
    code: string;
    message: string;
    status: number;
    request_id: string;
  };
}

export class V1ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly requestId: string;

  constructor(
    status: number,
    code: string,
    message: string,
    requestId: string,
  ) {
    super(message);
    this.name = 'V1ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
  }
}

export interface V1HealthResponse {
  status: 'ok';
  service: 'islegrid-api';
  api_version: 'v1';
  timestamp: string;
}

export interface V1CountryRecord {
  iso2: string;
  iso3: string;
  name: string;
  status: 'active' | 'coming_soon';
  centroid: [number, number];
  bbox: [number, number, number, number];
  datasets_available: number;
  data_kind: DataKind;
  source: string;
  license: string;
  last_updated: string;
}

export interface V1DatasetRecord {
  dataset_id: string;
  name: string;
  country_iso: string;
  category: string;
  data_kind: DataKind;
  version: string;
  last_updated: string;
  source: string;
  license: string;
  crs: string;
  restricted: boolean;
}

export interface V1VenueRecord {
  venue_id: string;
  name: string;
  country_iso: string;
  parish: string;
  community: string | null;
  category: string;
  longitude: number | null;
  latitude: number | null;
  event_listings: number | null;
  data_kind: DataKind;
  verification_status?: string | null;
  verification_label?: string | null;
  verification_confidence?: number | null;
  source_refs?: string | null;
  coordinate_accuracy_m?: number | null;
  has_3d_exterior?: boolean;
}

export interface V1EventRecord {
  event_id: string;
  name: string;
  country_iso: string;
  local_date: string;
  category: string;
  venue_name: string;
  mapped: boolean;
  longitude: number | null;
  latitude: number | null;
  source_url: string | null;
  data_kind: DataKind;
}

export interface V1FootTrafficRecord {
  cell_id: string;
  country_iso: string;
  parish: string;
  window_start: string;
  window_end: string;
  longitude: number;
  latitude: number;
  aggregated_arrivals: number;
  aggregated_exits: number;
  mean_density_per_100m2: number;
  data_kind: DataKind;
  note: string;
}

export interface V1GateAggregateRecord {
  gate_id: string;
  venue_id: string;
  country_iso: string;
  gate_code: string;
  window_start: string;
  window_end: string;
  longitude: number;
  latitude: number;
  lanes_open: number;
  aggregated_entries: number;
  mean_queue_wait_s: number;
  data_kind: DataKind;
  privacy_note: string;
}

export interface V1CollectionResponse<T> {
  status?: 'ok' | 'unavailable';
  reason?: string;
  unavailable_metrics?: string[];
  meta: V1ResponseMeta;
  items: T[];
}

export interface V1ItemResponse<T> {
  status?: 'ok' | 'unavailable';
  reason?: string;
  meta: V1ResponseMeta;
  item: T;
}

export interface V1GeoJsonCollection {
  type: 'FeatureCollection';
  status?: 'ok' | 'unavailable';
  reason?: string;
  meta: V1ResponseMeta;
  features: Array<{
    type: 'Feature';
    geometry: Record<string, unknown> | null;
    properties: Record<string, unknown>;
  }>;
}

export interface V1SpatialQueryParams {
  country?: string;
  bbox?: readonly [number, number, number, number];
  dateFrom?: string;
  dateTo?: string;
  category?: string;
  parish?: string;
  venueId?: string;
  year?: number;
  limit?: number;
  offset?: number;
  format?: V1ResponseFormat;
  signal?: AbortSignal;
}

function buildV1Query(params?: V1SpatialQueryParams): string {
  if (!params) return '';
  const query = new URLSearchParams();
  if (params.country) query.set('country', params.country);
  if (params.bbox) query.set('bbox', params.bbox.join(','));
  if (params.dateFrom) query.set('date_from', params.dateFrom);
  if (params.dateTo) query.set('date_to', params.dateTo);
  if (params.category) query.set('category', params.category);
  if (params.parish) query.set('parish', params.parish);
  if (params.venueId) query.set('venue_id', params.venueId);
  if (params.year !== undefined) query.set('year', String(params.year));
  if (params.limit !== undefined) query.set('limit', String(params.limit));
  if (params.offset !== undefined) query.set('offset', String(params.offset));
  if (params.format) query.set('format', params.format);
  const str = query.toString();
  return str ? `?${str}` : '';
}

export function createSpatialV1Client(
  baseUrl: string,
  options?: { apiKey?: string; fetcher?: typeof fetch },
) {
  const root = baseUrl.replace(/\/+$/, '');
  const fetcher = options?.fetcher ?? fetch;
  const apiKey = options?.apiKey;

  async function requestJson<T>(
    path: string,
    signal?: AbortSignal,
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (apiKey) headers['X-API-Key'] = apiKey;

    const response = await fetcher(`${root}${path}`, {
      headers,
      signal: signal ?? AbortSignal.timeout(12_000),
    });

    if (!response.ok) {
      let code = 'api_error';
      let message = `Spatial API request failed (${response.status})`;
      let requestId = response.headers.get('x-request-id') ?? 'unknown';
      try {
        const body = (await response.json()) as {
          detail?: V1ErrorPayload | string;
          error?: V1ErrorPayload['error'];
        };
        const errObj =
          body.error ??
          (typeof body.detail === 'object' && body.detail !== null
            ? body.detail.error
            : undefined);
        if (errObj) {
          code = errObj.code;
          message = errObj.message;
          requestId = errObj.request_id;
        } else if (typeof body.detail === 'string') {
          message = body.detail;
        }
      } catch {
        // Ignore non-JSON error body.
      }
      throw new V1ApiError(response.status, code, message, requestId);
    }

    return (await response.json()) as T;
  }

  return {
    health(signal?: AbortSignal) {
      return requestJson<V1HealthResponse>('/v1/health', signal);
    },

    listCountries(params?: V1SpatialQueryParams) {
      return requestJson<
        V1CollectionResponse<V1CountryRecord> | V1GeoJsonCollection
      >(`/v1/countries${buildV1Query(params)}`, params?.signal);
    },

    listDatasets(params?: V1SpatialQueryParams) {
      return requestJson<V1CollectionResponse<V1DatasetRecord>>(
        `/v1/datasets${buildV1Query(params)}`,
        params?.signal,
      );
    },

    listVenues(params?: V1SpatialQueryParams) {
      return requestJson<
        V1CollectionResponse<V1VenueRecord> | V1GeoJsonCollection
      >(`/v1/venues${buildV1Query(params)}`, params?.signal);
    },

    getVenue(venueId: string, signal?: AbortSignal) {
      return requestJson<V1ItemResponse<V1VenueRecord>>(
        `/v1/venues/${encodeURIComponent(venueId)}`,
        signal,
      );
    },

    getVenueLayout(
      venueId: string,
      optionsOrSignal?: AbortSignal | VenueLayoutQueryOptions,
    ) {
      const isSignal =
        optionsOrSignal !== undefined && 'aborted' in optionsOrSignal;
      const opts: VenueLayoutQueryOptions = isSignal
        ? { signal: optionsOrSignal }
        : (optionsOrSignal ?? {});
      const query = new URLSearchParams();
      if (opts.eventId) query.set('event_id', opts.eventId);
      if (opts.layoutVersion) query.set('layout_version', opts.layoutVersion);
      const qs = query.toString() ? `?${query.toString()}` : '';
      return requestJson<
        VenueLayoutResponseV1 | V1ItemResponse<Record<string, unknown>>
      >(`/v1/venues/${encodeURIComponent(venueId)}/layout${qs}`, opts.signal);
    },

    listEvents(params?: V1SpatialQueryParams) {
      return requestJson<
        V1CollectionResponse<V1EventRecord> | V1GeoJsonCollection
      >(`/v1/events${buildV1Query(params)}`, params?.signal);
    },

    listHotspots(params?: V1SpatialQueryParams) {
      return requestJson<
        V1CollectionResponse<Record<string, unknown>> | V1GeoJsonCollection
      >(`/v1/analytics/hotspots${buildV1Query(params)}`, params?.signal);
    },

    listFootTraffic(params?: V1SpatialQueryParams) {
      return requestJson<
        V1CollectionResponse<V1FootTrafficRecord> | V1GeoJsonCollection
      >(`/v1/analytics/foot-traffic${buildV1Query(params)}`, params?.signal);
    },

    listCarnivalRoutes(params?: V1SpatialQueryParams) {
      return requestJson<
        | (V1CollectionResponse<Record<string, unknown>> & {
            route_status?: string;
          })
        | V1GeoJsonCollection
      >(`/v1/carnival/routes${buildV1Query(params)}`, params?.signal);
    },

    listParking(params?: V1SpatialQueryParams) {
      return requestJson<
        V1CollectionResponse<Record<string, unknown>> | V1GeoJsonCollection
      >(`/v1/parking${buildV1Query(params)}`, params?.signal);
    },

    listGates(params?: V1SpatialQueryParams) {
      return requestJson<V1CollectionResponse<V1GateAggregateRecord>>(
        `/v1/gates${buildV1Query(params)}`,
        params?.signal,
      );
    },
  };
}
