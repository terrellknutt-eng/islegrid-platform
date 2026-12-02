import { describe, expect, it } from 'vitest';
import { DATA_KINDS } from '@islegrid/sdk';
import {
  COUNTRY_MARKET_CONFIG,
  DATASET_CATEGORIES,
  isExplorerCountryId,
  resolveExplorerCountryId,
} from '../../apps/web/lib/explorer/config';
import { createMockExplorerClient } from '../../apps/web/lib/explorer/mock-api';
import { EXPLORER_COUNTRY_IDS } from '../../apps/web/lib/explorer/types';

describe('Caribbean country explorer configuration and mock API', () => {
  it('configures the exact nine required Caribbean markets', async () => {
    const client = createMockExplorerClient({ delayMs: 0 });
    const countries = await client.listCountries();
    expect(countries).toHaveLength(9);
    expect(countries.map((c) => c.name)).toEqual([
      'Jamaica',
      'Trinidad and Tobago',
      'Barbados',
      'Grenada',
      'Saint Lucia',
      'The Bahamas',
      'Dominican Republic',
      'Saint Vincent and the Grenadines',
      'Antigua and Barbuda',
    ]);
  });

  it('marks Jamaica as the active market and other markets as coming soon without invented datasets', async () => {
    const client = createMockExplorerClient({ delayMs: 0 });
    const jam = await client.getCountryDashboard('JAM');
    expect(jam.apiSource).toBe('mock');
    expect(jam.mockNotice).toMatch(/mock/i);
    expect(jam.country.marketStatus).toBe('active');
    expect(jam.datasets.length).toBeGreaterThan(0);
    for (const dataset of jam.datasets) {
      expect(DATA_KINDS).toContain(dataset.dataKind);
      expect(dataset.dataKind).not.toBe('synthetic');
      expect(dataset.crs).toBe('EPSG:4326');
    }

    for (const id of EXPLORER_COUNTRY_IDS) {
      if (id === 'JAM') continue;
      const dashboard = await client.getCountryDashboard(id);
      expect(dashboard.apiSource).toBe('mock');
      expect(dashboard.country.marketStatus).toBe('coming_soon');
      expect(dashboard.datasets).toEqual([]);
      expect(dashboard.lastUpdated).toBeNull();
      expect(dashboard.coverage.boundaryDataKind).toBe('observed');
      expect(dashboard.coverage.areaKm2Approx).toBeGreaterThan(0);
      expect(dashboard.categories).toHaveLength(DATASET_CATEGORIES.length);
      expect(
        dashboard.categories.every((c) => c.statusLabel === 'Coming soon'),
      ).toBe(true);
    }
  });

  it('resolves 3-letter IDs and 2-letter ISO codes cleanly', () => {
    expect(isExplorerCountryId('JAM')).toBe(true);
    expect(isExplorerCountryId('CUB')).toBe(false);
    expect(resolveExplorerCountryId('jm')).toBe('JAM');
    expect(resolveExplorerCountryId('TT')).toBe('TTO');
    expect(resolveExplorerCountryId('ATG')).toBe('ATG');
    expect(resolveExplorerCountryId('unknown')).toBeNull();
    expect(COUNTRY_MARKET_CONFIG.JAM.marketStatus).toBe('active');
  });

  it('supports simulated errors and AbortSignal cancellation', async () => {
    const errorClient = createMockExplorerClient({
      delayMs: 0,
      simulateError: true,
    });
    await expect(errorClient.getCountryDashboard('JAM')).rejects.toThrow(
      /mock API error/i,
    );

    const slowClient = createMockExplorerClient({ delayMs: 5000 });
    const controller = new AbortController();
    const pending = slowClient.getCountryDashboard('BRB', controller.signal);
    controller.abort();
    await expect(pending).rejects.toThrow(/aborted/i);
  });
});
