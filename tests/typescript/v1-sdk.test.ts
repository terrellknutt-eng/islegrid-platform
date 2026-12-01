import { describe, expect, it, vi } from 'vitest';
import { createSpatialV1Client, V1ApiError } from '@islegrid/sdk';

describe('Spatial API v1 TypeScript client', () => {
  it('calls /v1/health and sends X-API-Key when configured', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        status: 'ok',
        service: 'islegrid-api',
        api_version: 'v1',
        timestamp: '2026-12-01T00:00:00Z',
      }),
    );

    const client = createSpatialV1Client('http://127.0.0.1:8000/', {
      apiKey: 'islegrid-partner-key',
      fetcher,
    });

    const health = await client.health();
    expect(health.api_version).toBe('v1');
    expect(fetcher).toHaveBeenCalledWith(
      'http://127.0.0.1:8000/v1/health',
      expect.objectContaining({
        headers: expect.objectContaining({
          'X-API-Key': 'islegrid-partner-key',
          Accept: 'application/json',
        }),
      }),
    );
  });

  it('serializes ISO country, bbox, date range, pagination, and GeoJSON filters', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json({
        type: 'FeatureCollection',
        features: [],
        meta: {
          api_version: 'v1',
          dataset_version: '2026.12.01',
          last_updated: '2026-12-01T00:00:00Z',
          data_kind: 'synthetic',
          license: 'Internal fixture',
          source: 'ISLE GRID',
          crs: 'EPSG:4326',
          total: 0,
          limit: 25,
          offset: 10,
          has_more: false,
        },
      }),
    );

    const client = createSpatialV1Client('http://127.0.0.1:8000', { fetcher });
    await client.listVenues({
      country: 'JM',
      bbox: [-77.0, 17.9, -76.7, 18.1],
      dateFrom: '2026-01-01',
      dateTo: '2026-12-31',
      category: 'Entertainment',
      parish: 'Kingston',
      year: 2026,
      limit: 25,
      offset: 10,
      format: 'geojson',
    });

    const calledUrl = fetcher.mock.calls[0]?.[0];
    expect(calledUrl).toBe(
      'http://127.0.0.1:8000/v1/venues?country=JM&bbox=-77%2C17.9%2C-76.7%2C18.1&date_from=2026-01-01&date_to=2026-12-31&category=Entertainment&parish=Kingston&year=2026&limit=25&offset=10&format=geojson',
    );
  });

  it('parses structured V1ErrorPayload into V1ApiError', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          error: {
            code: 'insufficient_scope',
            message: "API key lacks required scope 'gates:read'",
            status: 403,
            request_id: 'req_test_123',
          },
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const client = createSpatialV1Client('http://127.0.0.1:8000', {
      apiKey: 'islegrid-dev-key',
      fetcher,
    });

    await expect(client.listGates({ country: 'JM' })).rejects.toMatchObject({
      name: 'V1ApiError',
      status: 403,
      code: 'insufficient_scope',
      requestId: 'req_test_123',
    });

    try {
      await client.listGates({ country: 'JM' });
    } catch (err) {
      expect(err).toBeInstanceOf(V1ApiError);
    }
  });

  it('exposes methods for countries, datasets, layouts, events, analytics, routes, and parking', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockImplementation(async () => Response.json({ meta: {}, data: [] }));
    const client = createSpatialV1Client('http://127.0.0.1:8000', { fetcher });

    await client.listCountries({ country: 'JM' });
    await client.listDatasets({ country: 'JM' });
    await client.getVenue('SYN-V001');
    await client.getVenueLayout('SYN-V001');
    await client.listEvents({ country: 'JM' });
    await client.listHotspots({ country: 'JM' });
    await client.listFootTraffic({ country: 'JM' });
    await client.listCarnivalRoutes({ year: 2026 });
    await client.listParking({ country: 'JM' });

    const paths = fetcher.mock.calls.map((c) => String(c[0]));
    expect(paths).toEqual([
      'http://127.0.0.1:8000/v1/countries?country=JM',
      'http://127.0.0.1:8000/v1/datasets?country=JM',
      'http://127.0.0.1:8000/v1/venues/SYN-V001',
      'http://127.0.0.1:8000/v1/venues/SYN-V001/layout',
      'http://127.0.0.1:8000/v1/events?country=JM',
      'http://127.0.0.1:8000/v1/analytics/hotspots?country=JM',
      'http://127.0.0.1:8000/v1/analytics/foot-traffic?country=JM',
      'http://127.0.0.1:8000/v1/carnival/routes?year=2026',
      'http://127.0.0.1:8000/v1/parking?country=JM',
    ]);
  });
});
