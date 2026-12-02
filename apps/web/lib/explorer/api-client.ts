import {
  createSpatialV1Client,
  type V1CollectionResponse,
  type V1CountryRecord,
  type V1DatasetRecord,
} from '@islegrid/sdk';
import { API_BASE_URL } from '../api-config';
import { GEO_PROVENANCE, getTerritory } from '../geo/caribbean';
import { COUNTRY_MARKET_CONFIG, DATASET_CATEGORIES } from './config';
import {
  EXPLORER_COUNTRY_IDS,
  type CountryCategoryStatus,
  type CountryDashboardResponse,
  type CountryDataset,
  type CountryExplorerClient,
  type CountrySummary,
  type DatasetCategoryId,
  type ExplorerCountryId,
} from './types';

function mapApiCategory(raw: string): DatasetCategoryId {
  const lower = raw.toLowerCase();
  if (
    lower.includes('boundar') ||
    lower.includes('admin') ||
    lower.includes('base')
  ) {
    return 'boundaries';
  }
  if (
    lower.includes('entertain') ||
    lower.includes('venue') ||
    lower.includes('festival') ||
    lower.includes('carnival')
  ) {
    return 'entertainment';
  }
  if (
    lower.includes('mobil') ||
    lower.includes('road') ||
    lower.includes('park') ||
    lower.includes('transport')
  ) {
    return 'mobility';
  }
  return 'environmental';
}

function toCountryDataset(record: V1DatasetRecord): CountryDataset {
  return {
    id: record.dataset_id,
    title: record.name,
    category: mapApiCategory(record.category),
    availability: 'available',
    dataKind: record.data_kind,
    geometry: 'GeoJSON',
    format: 'JSON / GeoJSON',
    coverage: record.country_iso,
    source: record.source,
    license: record.license,
    crs: record.crs || GEO_PROVENANCE.crs,
    lastUpdated: record.last_updated,
    summary: `Published ${record.data_kind} dataset (${record.version}) served from /v1/datasets.`,
  };
}

function buildCategoryStatuses(
  datasets: CountryDataset[],
  marketStatus: 'active' | 'coming_soon',
): CountryCategoryStatus[] {
  return DATASET_CATEGORIES.map((category) => {
    const items = datasets.filter((d) => d.category === category.id);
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
    } else if (marketStatus === 'active') {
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

function buildFallbackSummary(id: ExplorerCountryId): CountrySummary {
  const territory = getTerritory(id);
  if (!territory) throw new Error(`Unknown explorer territory: ${id}`);
  const config = COUNTRY_MARKET_CONFIG[id];
  return {
    id,
    iso: territory.iso,
    name: territory.name,
    group: territory.group,
    constitutionalStatus: territory.status,
    marketStatus: config.marketStatus,
    availableDatasetCount: config.datasets.filter(
      (d) => d.availability === 'available' && d.dataKind !== 'synthetic',
    ).length,
    lastUpdated: config.lastUpdated,
  };
}

/**
 * Typed live explorer client backed by the ISLE GRID /v1 Spatial API.
 * Strictly excludes synthetic datasets and falls back to observed Natural Earth
 * 1:10m reference boundaries only when the API is unreachable.
 */
export function createLiveExplorerClient(
  baseUrl: string = API_BASE_URL,
): CountryExplorerClient {
  const sdk = createSpatialV1Client(baseUrl);

  return {
    mode: 'live',

    async listCountries(signal?: AbortSignal): Promise<CountrySummary[]> {
      try {
        const res = (await sdk.listCountries({
          format: 'json',
          limit: 50,
          signal,
        })) as V1CollectionResponse<V1CountryRecord>;
        const byIso3 = new Map(res.items.map((c) => [c.iso3.toUpperCase(), c]));
        return EXPLORER_COUNTRY_IDS.map((id) => {
          const base = buildFallbackSummary(id);
          const remote = byIso3.get(id);
          if (!remote) return base;
          return {
            ...base,
            marketStatus: remote.status,
            availableDatasetCount: remote.datasets_available,
            lastUpdated: remote.last_updated,
          };
        });
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        return EXPLORER_COUNTRY_IDS.map(buildFallbackSummary);
      }
    },

    async getCountryDashboard(
      id: ExplorerCountryId,
      signal?: AbortSignal,
    ): Promise<CountryDashboardResponse> {
      const territory = getTerritory(id);
      if (!territory) throw new Error(`Territory not found: ${id}`);
      const config = COUNTRY_MARKET_CONFIG[id];
      const fallbackDatasets = config.datasets.filter(
        (d) => d.dataKind !== 'synthetic',
      );

      let datasets: CountryDataset[] = fallbackDatasets;
      let lastUpdated: string | null = config.lastUpdated;
      let marketStatus = config.marketStatus;
      let liveNotice: string | null = null;

      try {
        const [countryRes, datasetRes] = await Promise.all([
          sdk.listCountries({
            country: id,
            format: 'json',
            signal,
          }) as Promise<V1CollectionResponse<V1CountryRecord>>,
          sdk.listDatasets({
            country: id,
            signal,
          }),
        ]);
        const remoteCountry = countryRes.items[0];
        const liveDatasets = (datasetRes.items ?? [])
          .filter((d) => d.data_kind !== 'synthetic' && !d.restricted)
          .map(toCountryDataset);

        if (remoteCountry) {
          marketStatus = remoteCountry.status;
          lastUpdated = remoteCountry.last_updated;
        }
        if (liveDatasets.length > 0) {
          datasets = liveDatasets;
          lastUpdated = liveDatasets[0]?.lastUpdated ?? lastUpdated;
        }
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') throw err;
        liveNotice =
          'Spatial API unreachable — showing observed Natural Earth 1:10m reference boundaries only; no statistics are invented.';
      }

      const availableCount = datasets.filter(
        (d) => d.availability === 'available',
      ).length;

      return {
        apiSource: 'live',
        mockNotice: liveNotice,
        endpoint: `/v1/datasets?country=${territory.iso}`,
        country: {
          id,
          iso: territory.iso,
          name: territory.name,
          group: territory.group,
          constitutionalStatus: territory.status,
          marketStatus,
          availableDatasetCount: availableCount,
          lastUpdated,
        },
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
        lastUpdated,
        datasets,
        maps: config.maps,
        categories: buildCategoryStatuses(datasets, marketStatus),
      };
    },
  };
}
