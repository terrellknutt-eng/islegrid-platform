import { describe, expect, it, vi } from 'vitest';
import { ApiHttpError, createSimulationClient } from '@islegrid/sdk';

describe('createSimulationClient', () => {
  it('lists simulation runs and fetches the latest run', async () => {
    const fetcher = vi.fn<typeof fetch>().mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/simulation/runs')) {
        return new Response(
          JSON.stringify([
            {
              id: 'demo-festival/seed20261201-abc',
              scenario_id: 'demo-festival',
              scenario_name: 'Demo Festival',
              seed: 20261201,
              generated_at: '2026-12-01T12:00:00Z',
              qc_passed: true,
              data_kind: 'SYNTHETIC',
              synthetic: true,
            },
          ]),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/simulation/runs/latest')) {
        return new Response(
          JSON.stringify({
            run_id: 'demo-festival/seed20261201-abc',
            scenario_id: 'demo-festival',
            banner:
              'SYNTHETIC SIMULATION — not observed data. Counts are not real people.',
            data_kind: 'SYNTHETIC',
            synthetic: true,
            summary: {
              data_kind: 'SYNTHETIC',
              synthetic: true,
            },
            timeseries: {
              data_kind: 'SYNTHETIC',
              synthetic: true,
              bin_min: 15,
              series: [],
            },
            layers: {
              path_flows: { type: 'FeatureCollection', features: [] },
              density_h3: { type: 'FeatureCollection', features: [] },
              gates: { type: 'FeatureCollection', features: [] },
              route_progression: { type: 'FeatureCollection', features: [] },
            },
            downloads: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      return new Response('Not found', { status: 404 });
    });

    const client = createSimulationClient('http://127.0.0.1:8000/', fetcher);
    const runs = await client.listRuns();
    expect(runs).toHaveLength(1);
    expect(runs[0].data_kind).toBe('SYNTHETIC');

    const latest = await client.getLatestRun();
    expect(latest.run_id).toBe('demo-festival/seed20261201-abc');
    expect(latest.synthetic).toBe(true);

    expect(
      client.downloadUrl(
        '/simulation/runs/demo-festival/seed20261201-abc/download/summary.json',
      ),
    ).toBe(
      'http://127.0.0.1:8000/simulation/runs/demo-festival/seed20261201-abc/download/summary.json',
    );
  });

  it('throws ApiHttpError with 503 detail when no simulation run exists', async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(
        JSON.stringify({
          detail:
            'No synthetic simulation runs found. Run npm run simulate:demo.',
        }),
        { status: 503, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    const client = createSimulationClient('http://127.0.0.1:8000', fetcher);
    await expect(client.getLatestRun()).rejects.toThrow(ApiHttpError);
    await expect(client.getLatestRun()).rejects.toMatchObject({
      status: 503,
    });
  });
});
