import type { DataKind } from '@islegrid/sdk';
import type { BBox, LonLat } from '../geo/geometry';

export const EXPLORER_COUNTRY_IDS = [
  'JAM',
  'TTO',
  'BRB',
  'GRD',
  'LCA',
  'BHS',
  'DOM',
  'VCT',
  'ATG',
] as const;

export type ExplorerCountryId = (typeof EXPLORER_COUNTRY_IDS)[number];

export type MarketStatus = 'active' | 'coming_soon';

export type DatasetAvailability = 'available' | 'onboarding' | 'coming_soon';

export type DatasetCategoryId =
  'boundaries' | 'entertainment' | 'mobility' | 'environmental' | 'fixtures';

export interface CategoryDefinition {
  id: DatasetCategoryId;
  label: string;
  description: string;
}

export interface CountrySummary {
  id: ExplorerCountryId;
  iso: string;
  name: string;
  group: string;
  constitutionalStatus: string;
  marketStatus: MarketStatus;
  availableDatasetCount: number;
  lastUpdated: string | null;
}

export interface CountryCoverage {
  scope: string;
  boundarySource: string;
  boundaryLicense: string;
  boundaryDataKind: DataKind;
  crs: string;
  bbox: BBox;
  centroid: LonLat;
  areaKm2Approx: number;
  polygonsAt10m: number;
  notes: string;
}

export interface CountryDataset {
  id: string;
  title: string;
  category: DatasetCategoryId;
  availability: DatasetAvailability;
  dataKind: DataKind;
  geometry: string;
  format: string;
  coverage: string;
  source: string;
  license: string;
  crs: string;
  lastUpdated: string | null;
  summary: string;
}

export interface CountryMapLayer {
  id: string;
  title: string;
  mode: 'dot-matrix' | 'vector' | 'thematic';
  availability: 'available' | 'coming_soon';
  dataKind: DataKind | null;
  description: string;
}

export interface CountryCategoryStatus {
  id: DatasetCategoryId;
  label: string;
  availableCount: number;
  onboardingCount: number;
  statusLabel: string;
}

export interface CountryDashboardResponse {
  /** Explicitly identifies temporary mock payloads structured for API replacement. */
  apiSource: 'mock' | 'live';
  mockNotice: string | null;
  endpoint: string;
  country: CountrySummary;
  coverage: CountryCoverage;
  lastUpdated: string | null;
  datasets: CountryDataset[];
  maps: CountryMapLayer[];
  categories: CountryCategoryStatus[];
}

export interface CountryExplorerClient {
  readonly mode: 'mock' | 'live';
  listCountries(signal?: AbortSignal): Promise<CountrySummary[]>;
  getCountryDashboard(
    id: ExplorerCountryId,
    signal?: AbortSignal,
  ): Promise<CountryDashboardResponse>;
}
