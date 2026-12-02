// Mapping SDK contracts (versioned with the package; see SDK_INTERFACE_VERSION).
// Framework-independent: no DOM, React or MapLibre imports.

import type { DataKind } from './index';
import {
  createSpatialV1Client,
  type V1CollectionResponse,
  type V1EventRecord,
  type V1GeoJsonCollection,
  type V1VenueRecord,
} from './v1';

export const SDK_VERSION = '0.3.0';
/** Bump the major part on breaking changes to component props or layer contracts. */
export const SDK_INTERFACE_VERSION = '1.0';

export type MapLayerKey =
  | 'venues'
  | 'events'
  | 'event-heatmap'
  | 'hotspots'
  | 'carnival-routes'
  | 'parking'
  | 'foot-traffic'
  | 'gates';

export const MAP_LAYER_KEYS: readonly MapLayerKey[] = [
  'venues',
  'events',
  'event-heatmap',
  'hotspots',
  'carnival-routes',
  'parking',
  'foot-traffic',
  'gates',
];

/** Layers whose endpoints require a server-side client scope (never a browser key). */
export const RESTRICTED_LAYERS: readonly MapLayerKey[] = [
  'foot-traffic',
  'gates',
];

export type Bounds = readonly [number, number, number, number]; // [west, south, east, north]

export interface MapTheme {
  id: string;
  background: string;
  text: string;
  muted: string;
  primary: string; // venues, routes
  secondary: string; // parking, gates
  heatmap: readonly [string, string, string]; // low, mid, high
}

export const MAP_THEMES = {
  islegrid: {
    id: 'islegrid',
    background: '#050505',
    text: '#f5f5f5',
    muted: '#a3a3a3',
    primary: '#f5f5f5',
    secondary: '#737373',
    heatmap: ['#404040', '#a3a3a3', '#ffffff'],
  },
  // Colours reused from the existing JamaicaHub venue theme (packages/maps/src/venue-3d.ts).
  jamaicahub: {
    id: 'jamaicahub',
    background: '#0b0c10',
    text: '#f5f5f5',
    muted: '#a1a1aa',
    primary: '#ec4899',
    secondary: '#22c55e',
    heatmap: ['#16a34a', '#f59e0b', '#ec4899'],
  },
} as const satisfies Record<string, MapTheme>;

export type ThemeName = keyof typeof MAP_THEMES;

/** Resolve a preset name or partial override; CaribbeanHub and others pass their own colours. */
export function resolveTheme(theme?: ThemeName | Partial<MapTheme>): MapTheme {
  if (!theme) return MAP_THEMES.islegrid;
  if (typeof theme === 'string')
    return MAP_THEMES[theme] ?? MAP_THEMES.islegrid;
  return { ...MAP_THEMES.islegrid, id: 'custom', ...theme };
}

export interface MapQuery {
  country?: string;
  bounds?: Bounds;
  venueId?: string;
  eventId?: string;
  layoutVersion?: string;
  datasetId?: string;
  dateFrom?: string;
  dateTo?: string;
  category?: string;
  /** Festival year (carnival routes). */
  year?: number;
}

export type LayerState =
  | { status: 'loading' }
  | {
      status: 'ready';
      features: number;
      unmapped: number;
      dataKind: DataKind | 'mixed' | 'unknown';
      source?: string;
      license?: string;
    }
  | { status: 'empty'; dataKind?: DataKind | 'unknown' }
  | { status: 'restricted' }
  | { status: 'unavailable'; message: string }
  | { status: 'error'; message: string };

export type FeatureCollection = {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: { type: string; coordinates: unknown } | null;
    properties: Record<string, unknown>;
  }>;
};

export interface LayerResult {
  key: MapLayerKey;
  data: FeatureCollection;
  state: LayerState;
}

/** Convert API records with optional coordinates into GeoJSON; unmapped rows are counted. */
export function recordsToGeoJson(
  records: ReadonlyArray<
    (V1VenueRecord | V1EventRecord) & Record<string, unknown>
  >,
): { data: FeatureCollection; unmapped: number } {
  let unmapped = 0;
  const features: FeatureCollection['features'] = [];
  for (const record of records) {
    const { longitude, latitude } = record;
    if (typeof longitude !== 'number' || typeof latitude !== 'number') {
      unmapped += 1;
      continue;
    }
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [longitude, latitude] },
      properties: { ...record },
    });
  }
  return { data: { type: 'FeatureCollection', features }, unmapped };
}

export function summarizeDataKind(
  kinds: Iterable<unknown>,
): DataKind | 'mixed' | 'unknown' {
  const set = new Set<string>();
  for (const kind of kinds) if (typeof kind === 'string') set.add(kind);
  if (set.size === 0) return 'unknown';
  if (set.size > 1) return 'mixed';
  return [...set][0] as DataKind;
}

/** Returns true only in a browser-like runtime. */
export function isBrowserRuntime(): boolean {
  return typeof window !== 'undefined' && typeof document !== 'undefined';
}

export interface IsleGridClientOptions {
  /** e.g. https://api.islegrid.com or a same-origin proxy such as /islegrid-api */
  baseUrl: string;
  /**
   * Commercial API key. SERVER-SIDE ONLY. Passing a key in a browser throws, so keys can never
   * ship in web or mobile bundles; browsers should call a server proxy or use a short-lived
   * scoped embedToken.
   */
  apiKey?: string;
  /** Short-lived, origin- and resource-scoped embed token (Authorization: Bearer). */
  embedToken?: string;
  /** Optional async callback returning the active short-lived scoped embed token. */
  getEmbedToken?: () =>
    string | null | undefined | Promise<string | null | undefined>;
  fetcher?: typeof fetch;
}

/** Framework-independent client for the versioned ISLE GRID Spatial API. */
export function createIsleGridClient(options: IsleGridClientOptions) {
  if (options.apiKey && isBrowserRuntime()) {
    throw new Error(
      'ISLE GRID API keys are server-only. Call a server-side proxy or use a short-lived scoped embedToken instead.',
    );
  }
  return createSpatialV1Client(options.baseUrl, {
    apiKey: options.apiKey,
    embedToken: options.embedToken,
    getEmbedToken: options.getEmbedToken,
    fetcher: options.fetcher,
  });
}

export type IsleGridClient = ReturnType<typeof createIsleGridClient>;

function errorStatus(error: unknown): number | undefined {
  return typeof error === 'object' && error !== null && 'status' in error
    ? Number((error as { status: unknown }).status)
    : undefined;
}

function geoJsonState(response: V1GeoJsonCollection): LayerResult['state'] {
  const features = response.features.filter((f) => f.geometry !== null);
  if (!features.length)
    return { status: 'empty', dataKind: response.meta.data_kind };
  return {
    status: 'ready',
    features: features.length,
    unmapped: response.features.length - features.length,
    dataKind: summarizeDataKind(
      response.features.map(
        (f) => f.properties.data_kind ?? response.meta.data_kind,
      ),
    ),
    source: response.meta.source,
    license: response.meta.license,
  };
}

/** Fetch one layer. Never throws: failures become an explicit layer state. */
export async function fetchLayer(
  client: IsleGridClient,
  key: MapLayerKey,
  query: MapQuery,
  signal?: AbortSignal,
): Promise<LayerResult> {
  const params = {
    country: query.country,
    bbox: query.bounds,
    dateFrom: query.dateFrom,
    dateTo: query.dateTo,
    category: query.category,
    venueId: query.venueId,
    format: 'geojson' as const,
    year: query.year,
    limit: 200, // API maximum page size
    signal,
  };
  const empty: FeatureCollection = { type: 'FeatureCollection', features: [] };
  try {
    if (key === 'venues' || key === 'events' || key === 'event-heatmap') {
      const response = (await (key === 'venues'
        ? client.listVenues({ ...params, format: 'json' })
        : client.listEvents({
            ...params,
            format: 'json',
          }))) as V1CollectionResponse<V1VenueRecord | V1EventRecord>;
      let items = response.items as Array<
        (V1VenueRecord | V1EventRecord) & Record<string, unknown>
      >;
      if (key === 'venues' && query.venueId) {
        items = items.filter(
          (v) => 'venue_id' in v && v.venue_id === query.venueId,
        );
      }
      const { data, unmapped } = recordsToGeoJson(items);
      return {
        key,
        data,
        state: data.features.length
          ? {
              status: 'ready',
              features: data.features.length,
              unmapped,
              dataKind: summarizeDataKind(items.map((i) => i.data_kind)),
              source: response.meta.source,
              license: response.meta.license,
            }
          : { status: 'empty', dataKind: response.meta.data_kind },
      };
    }
    const loaders = {
      hotspots: client.listHotspots,
      'carnival-routes': client.listCarnivalRoutes,
      parking: client.listParking,
      'foot-traffic': client.listFootTraffic,
      gates: client.listGates,
    } as const;
    const response = (await loaders[key](
      params,
    )) as unknown as V1GeoJsonCollection;
    if (!response || response.type !== 'FeatureCollection') {
      return {
        key,
        data: empty,
        state: {
          status: 'unavailable',
          message: 'Endpoint did not return GeoJSON',
        },
      };
    }
    return {
      key,
      data: {
        type: 'FeatureCollection',
        features: response.features
          .filter((f) => f.geometry !== null)
          .map((f) => ({
            type: 'Feature' as const,
            geometry:
              f.geometry as FeatureCollection['features'][number]['geometry'],
            properties: { data_kind: response.meta.data_kind, ...f.properties },
          })),
      },
      state: geoJsonState(response),
    };
  } catch (error) {
    if ((error as { name?: string }).name === 'AbortError') throw error;
    const status = errorStatus(error);
    if (status === 401 || status === 403)
      return { key, data: empty, state: { status: 'restricted' } };
    if (status === 404 || status === 503) {
      return {
        key,
        data: empty,
        state: { status: 'unavailable', message: (error as Error).message },
      };
    }
    return {
      key,
      data: empty,
      state: { status: 'error', message: (error as Error).message },
    };
  }
}
