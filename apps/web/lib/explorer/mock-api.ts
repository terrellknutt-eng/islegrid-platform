import { GEO_PROVENANCE, getTerritory } from '../geo/caribbean';
import { COUNTRY_MARKET_CONFIG, DATASET_CATEGORIES } from './config';
import {
  EXPLORER_COUNTRY_IDS,
  type CountryCategoryStatus,
  type CountryDashboardResponse,
  type CountryExplorerClient,
  type CountrySummary,
  type ExplorerCountryId,
} from './types';

export interface MockExplorerOptions {
  /** Simulated network delay in ms so loading states can be exercised. */
  delayMs?: number;
  /** Forces requests to reject, allowing UI error-state testing. */
  simulateError?: boolean;
}

const MOCK_NOTICE =
  'Temporary mock API response structured for later replacement by the ISLE GRID backend (/v1/countries). Boundary geometry is observed Natural Earth 1:10m data; no market statistics are invented.';

function wait(ms: number, signal?: AbortSignal): Promise<void> {
  if (ms <= 0) {
    if (signal?.aborted) {
      return Promise.reject(new DOMException('Request aborted', 'AbortError'));
    }
    return Promise.resolve();
  }
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Request aborted', 'AbortError'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(new DOMException('Request aborted', 'AbortError'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

function buildSummary(id: ExplorerCountryId): CountrySummary {
  const territory = getTerritory(id);
  if (!territory) {
    throw new Error(`Unknown explorer territory: ${id}`);
  }
  const config = COUNTRY_MARKET_CONFIG[id];
  const availableDatasetCount = config.datasets.filter(
    (d) => d.availability === 'available',
  ).length;
  return {
    id,
    iso: territory.iso,
    name: territory.name,
    group: territory.group,
    constitutionalStatus: territory.status,
    marketStatus: config.marketStatus,
    availableDatasetCount,
    lastUpdated: config.lastUpdated,
  };
}

function buildCategoryStatuses(id: ExplorerCountryId): CountryCategoryStatus[] {
  const config = COUNTRY_MARKET_CONFIG[id];
  return DATASET_CATEGORIES.map((category) => {
    const items = config.datasets.filter((d) => d.category === category.id);
    const availableCount = items.filter(
      (d) => d.availability === 'available',
    ).length;
    const onboardingCount = items.filter(
      (d) => d.availability === 'onboarding',
    ).length;
    let statusLabel = 'Coming soon';
    if (availableCount > 0) {
      statusLabel = `${availableCount} available`;
    } else if (onboardingCount > 0) {
      statusLabel = 'Onboarding';
    } else if (config.marketStatus === 'active') {
      statusLabel = 'No dataset available';
    }
    return {
      id: category.id,
      label: category.label,
      availableCount,
      onboardingCount,
      statusLabel,
    };
  });
}

/**
 * Configuration-driven mock API client. Implements the exact `CountryExplorerClient`
 * contract expected from the future FastAPI service so callers only swap the client.
 */
export function createMockExplorerClient(
  options: MockExplorerOptions = {},
): CountryExplorerClient {
  const delayMs = options.delayMs ?? 180;
  const simulateError = options.simulateError ?? false;

  return {
    mode: 'mock',

    async listCountries(signal?: AbortSignal): Promise<CountrySummary[]> {
      await wait(delayMs, signal);
      if (simulateError) {
        throw new Error(
          'Simulated mock API error: unable to reach /v1/countries.',
        );
      }
      return EXPLORER_COUNTRY_IDS.map(buildSummary);
    },

    async getCountryDashboard(
      id: ExplorerCountryId,
      signal?: AbortSignal,
    ): Promise<CountryDashboardResponse> {
      await wait(delayMs, signal);
      if (simulateError) {
        throw new Error(
          `Simulated mock API error: failed to load dashboard for ${id}.`,
        );
      }
      const territory = getTerritory(id);
      if (!territory) {
        throw new Error(`Territory not found: ${id}`);
      }
      const config = COUNTRY_MARKET_CONFIG[id];
      return {
        apiSource: 'mock',
        mockNotice: MOCK_NOTICE,
        endpoint: `/v1/countries/${territory.iso}/dashboard`,
        country: buildSummary(id),
        coverage: {
          scope: config.coverageScope,
          boundarySource: GEO_PROVENANCE.source,
          boundaryLicense: GEO_PROVENANCE.license,
          boundaryDataKind: 'observed',
          crs: GEO_PROVENANCE.crs,
          bbox: territory.bbox,
          centroid: territory.centroid,
          areaKm2Approx: territory.areaKm2,
          polygonsAt10m: territory.polygons,
          notes: config.coverageNotes,
        },
        lastUpdated: config.lastUpdated,
        datasets: config.datasets,
        maps: config.maps,
        categories: buildCategoryStatuses(id),
      };
    },
  };
}

export const defaultExplorerClient = createMockExplorerClient();
