import { GEO_PROVENANCE, getTerritory } from '../geo/caribbean';
import {
  EXPLORER_COUNTRY_IDS,
  type CategoryDefinition,
  type CountryDataset,
  type CountryMapLayer,
  type ExplorerCountryId,
  type MarketStatus,
} from './types';

export const DATASET_CATEGORIES: readonly CategoryDefinition[] = [
  {
    id: 'boundaries',
    label: 'Boundaries & Base',
    description:
      'Licensed administrative boundaries and coastal reference geometry.',
  },
  {
    id: 'entertainment',
    label: 'Entertainment',
    description:
      'Venues, festivals, cultural districts and seasonal event geography.',
  },
  {
    id: 'mobility',
    label: 'Mobility',
    description:
      'Road corridors, ports, airports and inter-island connectivity.',
  },
  {
    id: 'environmental',
    label: 'Environmental',
    description:
      'Elevation, coastal change, climate and hazard exposure layers.',
  },
  {
    id: 'fixtures',
    label: 'Developer Fixtures',
    description: 'Deterministic synthetic datasets for integration testing.',
  },
] as const;

export interface CountryMarketConfig {
  id: ExplorerCountryId;
  marketStatus: MarketStatus;
  coverageScope: string;
  coverageNotes: string;
  lastUpdated: string | null;
  datasets: CountryDataset[];
  maps: CountryMapLayer[];
}

const REFERENCE_BOUNDARY_SOURCE = GEO_PROVENANCE.source;
const REFERENCE_BOUNDARY_LICENSE = GEO_PROVENANCE.license;
const REFERENCE_BOUNDARY_DATE = GEO_PROVENANCE.retrieved;

function baseMaps(countryName: string, isActive: boolean): CountryMapLayer[] {
  return [
    {
      id: 'boundary-dot-matrix',
      title: 'Dot-Matrix Boundary',
      mode: 'dot-matrix',
      availability: 'available',
      dataKind: 'observed',
      description: `Interactive dot-matrix rasterisation of ${countryName} from Natural Earth 1:10m boundaries.`,
    },
    {
      id: 'boundary-vector',
      title: 'Vector Outline & Graticule',
      mode: 'vector',
      availability: 'available',
      dataKind: 'observed',
      description: `WGS 84 (EPSG:4326) coastal rings, bounding box and centroid crosshair for ${countryName}.`,
    },
    {
      id: 'thematic-overlays',
      title: 'Thematic Intelligence Layers',
      mode: 'thematic',
      availability: 'coming_soon',
      dataKind: null,
      description: isActive
        ? 'Entertainment, mobility and environmental map overlays are in active onboarding for Jamaica.'
        : 'Thematic overlays will be published once regional data onboarding reaches this market.',
    },
  ];
}

const JAMAICA_DATASETS: CountryDataset[] = [
  {
    id: 'jam-admin-boundaries-10m',
    title: 'Administrative Boundaries (1:10m Reference)',
    category: 'boundaries',
    availability: 'available',
    dataKind: 'observed',
    geometry: 'Polygon',
    format: 'GeoJSON',
    coverage: 'National island boundary',
    source: REFERENCE_BOUNDARY_SOURCE,
    license: REFERENCE_BOUNDARY_LICENSE,
    crs: GEO_PROVENANCE.crs,
    lastUpdated: REFERENCE_BOUNDARY_DATE,
    summary:
      'Observed national boundary polygon used for consistent regional mapping and spatial framing.',
  },
  {
    id: 'jam-synthetic-demo-points',
    title: 'Synthetic Spatial Pipeline Fixture',
    category: 'fixtures',
    availability: 'available',
    dataKind: 'synthetic',
    geometry: 'Point',
    format: 'GeoJSON',
    coverage: 'Deterministic test fixture (non-observed)',
    source: 'ISLE GRID offline spatial pipeline (islegrid-synthetic)',
    license: 'Internal test fixture',
    crs: GEO_PROVENANCE.crs,
    lastUpdated: REFERENCE_BOUNDARY_DATE,
    summary:
      'Fabricated deterministic points for pipeline and API schema validation. Never represents real venues, assets or people.',
  },
  {
    id: 'jam-entertainment-venues',
    title: 'Entertainment Venues & Event Geography',
    category: 'entertainment',
    availability: 'onboarding',
    dataKind: 'observed',
    geometry: 'Point · Polygon',
    format: 'GeoParquet',
    coverage: 'Kingston, Montego Bay & national corridors (onboarding)',
    source: 'Pending verified source registry',
    license: 'Pending review',
    crs: GEO_PROVENANCE.crs,
    lastUpdated: null,
    summary:
      'Structured registry of venues, cultural hubs and event footprints. Dataset not yet published.',
  },
  {
    id: 'jam-mobility-network',
    title: 'Road, Port & Air Mobility Network',
    category: 'mobility',
    availability: 'onboarding',
    dataKind: 'observed',
    geometry: 'Line · Point',
    format: 'GeoParquet',
    coverage: 'National transport network (onboarding)',
    source: 'Pending verified source registry',
    license: 'Pending review',
    crs: GEO_PROVENANCE.crs,
    lastUpdated: null,
    summary:
      'Connected surface, maritime and aviation infrastructure for accessibility modelling. Dataset not yet published.',
  },
  {
    id: 'jam-environmental-terrain',
    title: 'Elevation, Coastline & Hazard Exposure',
    category: 'environmental',
    availability: 'onboarding',
    dataKind: 'estimated',
    geometry: 'Raster',
    format: 'COG',
    coverage: 'National terrain & coastal zone (onboarding)',
    source: 'Pending verified source registry',
    license: 'Pending review',
    crs: GEO_PROVENANCE.crs,
    lastUpdated: null,
    summary:
      'Derived terrain, watershed and coastal exposure indicators with documented uncertainty. Dataset not yet published.',
  },
];

export const COUNTRY_MARKET_CONFIG: Record<
  ExplorerCountryId,
  CountryMarketConfig
> = Object.fromEntries(
  EXPLORER_COUNTRY_IDS.map((id) => {
    const territory = getTerritory(id);
    const name = territory?.name ?? id;
    const isJamaica = id === 'JAM';
    const config: CountryMarketConfig = isJamaica
      ? {
          id,
          marketStatus: 'active',
          coverageScope: 'Active pilot market — national 1:10m boundary loaded',
          coverageNotes:
            'Jamaica is the initial active market for ISLE GRID. Observed 1:10m boundary geometry and synthetic pipeline fixtures are available now; thematic datasets are in active onboarding.',
          lastUpdated: REFERENCE_BOUNDARY_DATE,
          datasets: JAMAICA_DATASETS,
          maps: baseMaps(name, true),
        }
      : {
          id,
          marketStatus: 'coming_soon',
          coverageScope: 'Coming soon — reference boundary only',
          coverageNotes: `${name} is included in the regional boundary index using Natural Earth 1:10m geometry. Market datasets are not yet available.`,
          lastUpdated: null,
          datasets: [],
          maps: baseMaps(name, false),
        };
    return [id, config];
  }),
) as Record<ExplorerCountryId, CountryMarketConfig>;

export function isExplorerCountryId(value: string): value is ExplorerCountryId {
  return (EXPLORER_COUNTRY_IDS as readonly string[]).includes(value);
}

/** Resolves either a 3-letter id (JAM) or 2-letter ISO code (JM). */
export function resolveExplorerCountryId(
  input: string | null | undefined,
): ExplorerCountryId | null {
  if (!input) return null;
  const upper = input.trim().toUpperCase();
  if (isExplorerCountryId(upper)) return upper;
  for (const id of EXPLORER_COUNTRY_IDS) {
    if (getTerritory(id)?.iso.toUpperCase() === upper) return id;
  }
  return null;
}
