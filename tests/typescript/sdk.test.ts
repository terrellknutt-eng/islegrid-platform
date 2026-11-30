import { describe, expect, it, vi } from 'vitest';
import { createApiClient, DATA_KINDS } from '@islegrid/sdk';
import { CARIBBEAN_VIEW } from '@islegrid/maps';

describe('API client', () => {
  it('normalizes the URL and validates the response', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(
        Response.json({ status: 'ok', service: 'islegrid-api' }),
      );
    await expect(
      createApiClient('http://localhost:8000/', fetcher).health(),
    ).resolves.toEqual({ status: 'ok', service: 'islegrid-api' });
    expect(fetcher).toHaveBeenCalledWith(
      'http://localhost:8000/health',
      expect.objectContaining({ signal: expect.any(AbortSignal) }),
    );
  });
  it('rejects failed requests', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(new Response('', { status: 503 }));
    await expect(
      createApiClient('http://localhost', fetcher).health(),
    ).rejects.toThrow('503');
  });
  it('rejects malformed responses', async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json({ status: 'ok' }));
    await expect(
      createApiClient('http://localhost', fetcher).health(),
    ).rejects.toThrow('Invalid');
  });
});

it('keeps provenance explicit and map defaults in lon/lat order', () => {
  expect(DATA_KINDS).toEqual(['observed', 'estimated', 'synthetic']);
  expect(CARIBBEAN_VIEW.center).toEqual([-72, 18]);
});
