import type { DataKind } from '@islegrid/sdk';
import type { Bounds, SpatialPointFeature } from '@islegrid/maps';
import { filterPointsByBounds } from '@islegrid/maps';
import {
  EXPLORER_COUNTRY_IDS,
  type ExplorerCountryId,
} from '../explorer/types';
import { GEO_PROVENANCE, TERRITORIES, getTerritory } from '../geo/caribbean';

export interface WorkbenchDataset {
  id: string;
  title: string;
  shortTitle: string;
  countryIds: readonly ExplorerCountryId[];
  dataKind: DataKind;
  isFixture: boolean;
  fixtureBanner: string | null;
  source: string;
  license: string;
  downloadPermitted: boolean;
  downloadRestrictionReason?: string;
  collectionDate: string;
  coverage: string;
  methodology: string;
  crs: string;
  unit: string;
  metricLabel: string;
  dateRange: readonly [string, string];
  defaultLayers: {
    clusters: boolean;
    heatmap: boolean;
    hex: boolean;
    choropleth: boolean;
    boundaries: boolean;
  };
  points: readonly SpatialPointFeature[];
}

export interface WorkbenchFilters {
  countryId: ExplorerCountryId | 'ALL';
  datasetId: string;
  search: string;
  category: string;
  region: string;
  dateFrom: string;
  dateTo: string;
  withinViewport: boolean;
  viewportBounds: Bounds | null;
}

function buildObservedBoundaryPoints(): SpatialPointFeature[] {
  return EXPLORER_COUNTRY_IDS.map((id) => {
    const t = getTerritory(id)!;
    return {
      id: `OBS-NE10M-${t.iso}`,
      name: t.name,
      countryId: id,
      region: t.group,
      category: 'Boundaries',
      date: GEO_PROVENANCE.retrieved,
      value: t.areaKm2,
      unit: 'km²',
      dataKind: 'observed',
      coordinates: t.centroid,
      notes: `${t.status}. Spherical area approximation from Natural Earth 1:10m geometry (${t.polygons} polygon${t.polygons === 1 ? '' : 's'}).`,
    };
  });
}

/**
 * Policy (docs/DATA_POLICY.md): only approved observed or real-derived datasets
 * may ship in the runtime workbench catalogue. Synthetic fixtures are excluded.
 */
export const WORKBENCH_DATASETS: readonly WorkbenchDataset[] = [
  {
    id: 'caribbean-observed-boundaries',
    title: 'Caribbean Admin-0 Reference Boundaries (9 Markets)',
    shortTitle: 'Reference Boundaries (1:10m)',
    countryIds: EXPLORER_COUNTRY_IDS,
    dataKind: 'observed',
    isFixture: false,
    fixtureBanner: null,
    source: GEO_PROVENANCE.source,
    license: GEO_PROVENANCE.license,
    downloadPermitted: true,
    collectionDate: GEO_PROVENANCE.retrieved,
    coverage: '9 Caribbean explorer countries (national island boundaries)',
    methodology:
      'Natural Earth 1:10m Admin 0 Map Units simplified with Douglas–Peucker (0.003°) in EPSG:4326. Areas are spherical approximations computed from unsimplified rings.',
    crs: GEO_PROVENANCE.crs,
    unit: 'km²',
    metricLabel: 'Land Area (approx. km²)',
    dateRange: [GEO_PROVENANCE.retrieved, GEO_PROVENANCE.retrieved],
    defaultLayers: {
      clusters: true,
      heatmap: false,
      hex: false,
      choropleth: true,
      boundaries: true,
    },
    points: buildObservedBoundaryPoints(),
  },
];

export function getWorkbenchDataset(id: string): WorkbenchDataset {
  return WORKBENCH_DATASETS.find((d) => d.id === id) ?? WORKBENCH_DATASETS[0]!;
}

/** Builds a GeoJSON FeatureCollection of all licensed Natural Earth 1:10m Caribbean boundaries. */
export function buildCaribbeanBoundariesGeoJson(): GeoJSON.FeatureCollection {
  return {
    type: 'FeatureCollection',
    features: TERRITORIES.map((t) => ({
      type: 'Feature',
      id: t.id,
      properties: {
        id: t.id,
        iso: t.iso,
        name: t.name,
        group: t.group,
        status: t.status,
        areaKm2: t.areaKm2,
        polygons: t.polygons,
        data_kind: GEO_PROVENANCE.data_kind,
      },
      geometry: {
        type: 'MultiPolygon',
        coordinates: t.rings.map((ring) => [
          ring.map(([lng, lat]) => [lng, lat]),
        ]),
      },
    })),
  };
}

/** Builds a choropleth GeoJSON for the 9 explorer countries (normalized by area or filtered point count). */
export function buildChoroplethGeoJson(
  dataset: WorkbenchDataset,
  filteredPoints: readonly SpatialPointFeature[],
): GeoJSON.FeatureCollection {
  const countsByCountry = new Map<string, { count: number; total: number }>();
  for (const pt of filteredPoints) {
    const entry = countsByCountry.get(pt.countryId);
    if (entry) {
      entry.count += 1;
      entry.total += pt.value;
    } else {
      countsByCountry.set(pt.countryId, { count: 1, total: pt.value });
    }
  }

  const metricValues = EXPLORER_COUNTRY_IDS.map((id) => {
    const t = getTerritory(id);
    if (dataset.id === 'caribbean-observed-boundaries') {
      return countsByCountry.has(id) ? (t?.areaKm2 ?? 0) : 0;
    }
    return countsByCountry.get(id)?.count ?? 0;
  });
  const maxVal = Math.max(1, ...metricValues);

  return {
    type: 'FeatureCollection',
    features: EXPLORER_COUNTRY_IDS.map((id, idx) => {
      const t = getTerritory(id)!;
      const metric = metricValues[idx] ?? 0;
      const normalized = Number((metric / maxVal).toFixed(4));
      return {
        type: 'Feature',
        id: t.id,
        properties: {
          id: t.id,
          iso: t.iso,
          name: t.name,
          group: t.group,
          metric,
          unit:
            dataset.id === 'caribbean-observed-boundaries' ? 'km²' : 'records',
          normalized,
          dataKind: dataset.dataKind,
          centroidLng: t.centroid[0],
          centroidLat: t.centroid[1],
        },
        geometry: {
          type: 'MultiPolygon',
          coordinates: t.rings.map((ring) => [
            ring.map(([lng, lat]) => [lng, lat]),
          ]),
        },
      };
    }),
  };
}

export function filterDatasetPoints(
  dataset: WorkbenchDataset,
  filters: WorkbenchFilters,
): SpatialPointFeature[] {
  const q = filters.search.trim().toLowerCase();
  let items = dataset.points.filter((pt) => {
    if (filters.countryId !== 'ALL' && pt.countryId !== filters.countryId) {
      return false;
    }
    if (filters.category !== 'ALL' && pt.category !== filters.category) {
      return false;
    }
    if (filters.region !== 'ALL' && pt.region !== filters.region) {
      return false;
    }
    if (filters.dateFrom && pt.date < filters.dateFrom) {
      return false;
    }
    if (filters.dateTo && pt.date > filters.dateTo) {
      return false;
    }
    if (q) {
      const hay =
        `${pt.id} ${pt.name} ${pt.region} ${pt.category}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  if (filters.withinViewport && filters.viewportBounds) {
    items = filterPointsByBounds(items, filters.viewportBounds);
  }

  return items;
}

export interface TimeSeriesPoint {
  period: string; // YYYY-MM
  count: number;
  meanValue: number;
}

export function buildTimeSeries(
  points: readonly SpatialPointFeature[],
): TimeSeriesPoint[] {
  const buckets = new Map<string, { count: number; total: number }>();
  for (const pt of points) {
    const period = pt.date.slice(0, 7);
    const entry = buckets.get(period);
    if (entry) {
      entry.count += 1;
      entry.total += pt.value;
    } else {
      buckets.set(period, { count: 1, total: pt.value });
    }
  }
  return [...buckets.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([period, stats]) => ({
      period,
      count: stats.count,
      meanValue: Number((stats.total / stats.count).toFixed(1)),
    }));
}

export interface CategoryBreakdownPoint {
  label: string;
  count: number;
  meanValue: number;
}

export function buildCategoryBreakdown(
  points: readonly SpatialPointFeature[],
): CategoryBreakdownPoint[] {
  const buckets = new Map<string, { count: number; total: number }>();
  for (const pt of points) {
    const entry = buckets.get(pt.category);
    if (entry) {
      entry.count += 1;
      entry.total += pt.value;
    } else {
      buckets.set(pt.category, { count: 1, total: pt.value });
    }
  }
  return [...buckets.entries()]
    .sort((a, b) => b[1].count - a[1].count)
    .map(([label, stats]) => ({
      label,
      count: stats.count,
      meanValue: Number((stats.total / stats.count).toFixed(1)),
    }));
}
