import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  createIsleGridClient,
  fetchLayer,
  recordsToGeoJson,
  resolveTheme,
  SDK_INTERFACE_VERSION,
  type IsleGridClient,
} from '@islegrid/sdk';
import { parseWidgetAttributes } from '@islegrid/maps/embed';

const meta = {
  api_version: 'v1',
  dataset_version: 'test',
  last_updated: '2026-12-01',
  data_kind: 'estimated',
  license: 'test',
  source: 'test',
  crs: 'EPSG:4326',
  total: 0,
  limit: 200,
  offset: 0,
  has_more: false,
};

function clientReturning(
  routes: Record<string, { status: number; body: unknown }>,
) {
  const calls: string[] = [];
  const fetcher = (async (url: string) => {
    calls.push(url);
    const path = new URL(url).pathname;
    const hit = routes[path] ?? { status: 404, body: { detail: 'missing' } };
    return new Response(JSON.stringify(hit.body), {
      status: hit.status,
      headers: { 'content-type': 'application/json' },
    });
  }) as typeof fetch;
  return {
    client: createIsleGridClient({ baseUrl: 'http://api.test', fetcher }),
    calls,
  };
}

afterEach(() => vi.unstubAllGlobals());

describe('ISLE GRID mapping SDK', () => {
  it('refuses API keys in browser runtimes', () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', {});
    expect(() =>
      createIsleGridClient({ baseUrl: 'x', apiKey: 'secret' }),
    ).toThrow(/server-only/);
    expect(() => createIsleGridClient({ baseUrl: 'x' })).not.toThrow();
  });

  it('allows API keys on the server', () => {
    expect(() =>
      createIsleGridClient({ baseUrl: 'x', apiKey: 'secret' }),
    ).not.toThrow();
  });

  it('maps venues, counts unmapped rows and preserves classification', async () => {
    const { client, calls } = clientReturning({
      '/v1/venues': {
        status: 200,
        body: {
          meta,
          items: [
            {
              venue_id: 'a',
              name: 'A',
              longitude: -76.8,
              latitude: 18,
              data_kind: 'observed',
            },
            {
              venue_id: 'b',
              name: 'B',
              longitude: null,
              latitude: null,
              data_kind: 'observed',
            },
          ],
        },
      },
    });
    const result = await fetchLayer(client, 'venues', {
      country: 'JM',
      bounds: [-77, 17, -76, 19],
    });
    expect(result.state).toMatchObject({
      status: 'ready',
      features: 1,
      unmapped: 1,
      dataKind: 'observed',
    });
    expect(result.data.features[0]?.properties.data_kind).toBe('observed');
    expect(calls[0]).toContain('country=JM');
    expect(calls[0]).toContain('bbox=-77%2C17%2C-76%2C19');
  });

  it('reports synthetic GeoJSON layers and fills data_kind from metadata', async () => {
    const { client } = clientReturning({
      '/v1/analytics/hotspots': {
        status: 200,
        body: {
          type: 'FeatureCollection',
          meta: { ...meta, data_kind: 'synthetic' },
          features: [
            {
              type: 'Feature',
              geometry: { type: 'Point', coordinates: [0, 0] },
              properties: {},
            },
          ],
        },
      },
    });
    const result = await fetchLayer(client, 'hotspots', {});
    expect(result.state).toMatchObject({
      status: 'ready',
      dataKind: 'synthetic',
    });
    expect(result.data.features[0]?.properties.data_kind).toBe('synthetic');
  });

  it('turns failures into explicit layer states instead of throwing', async () => {
    const { client } = clientReturning({
      '/v1/gates': {
        status: 403,
        body: {
          detail: {
            error: {
              code: 'forbidden',
              message: 'no',
              status: 403,
              request_id: 'r',
            },
          },
        },
      },
      '/v1/parking': { status: 500, body: {} },
    });
    expect((await fetchLayer(client, 'gates', {})).state.status).toBe(
      'restricted',
    );
    expect((await fetchLayer(client, 'carnival-routes', {})).state.status).toBe(
      'unavailable',
    );
    expect((await fetchLayer(client, 'parking', {})).state.status).toBe(
      'error',
    );
  });

  it('returns an empty state when no records exist', async () => {
    const { client } = clientReturning({
      '/v1/events': { status: 200, body: { meta, items: [] } },
    });
    expect(
      (await fetchLayer(client as IsleGridClient, 'events', {})).state.status,
    ).toBe('empty');
  });

  it('converts records with coordinates only', () => {
    const { data, unmapped } = recordsToGeoJson([
      { longitude: 1, latitude: 2 } as never,
      { longitude: null, latitude: 2 } as never,
    ]);
    expect(data.features).toHaveLength(1);
    expect(unmapped).toBe(1);
  });

  it('supports brand presets and custom colours', () => {
    expect(resolveTheme('jamaicahub').primary).toBe('#ec4899');
    expect(resolveTheme({ primary: '#0057b8' })).toMatchObject({
      id: 'custom',
      primary: '#0057b8',
    });
    expect(resolveTheme().id).toBe('islegrid');
    expect(SDK_INTERFACE_VERSION).toMatch(/^\d+\.\d+$/);
  });

  it('parses widget attributes safely', () => {
    const attrs: Record<string, string> = {
      'api-base-url': '/api',
      layers: 'venues, events, nonsense',
      bounds: '-77,17.9,-76.7,18.1',
      theme: '{"primary":"#123456"}',
      year: '2026',
    };
    const parsed = parseWidgetAttributes((n) => attrs[n] ?? null);
    expect(parsed.layers).toEqual(['venues', 'events']);
    expect(parsed.bounds).toEqual([-77, 17.9, -76.7, 18.1]);
    expect(parsed.theme).toEqual({ primary: '#123456' });
    expect(parsed.year).toBe(2026);
    expect(
      parseWidgetAttributes((n) => (n === 'bounds' ? '1,2,x' : null)).bounds,
    ).toBeUndefined();
  });
});
