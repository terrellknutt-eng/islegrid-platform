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

/** Deterministic PRNG (Mulberry32) so synthetic fixtures never drift. */
function mulberry32(seed: number) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface JamaicaHub {
  region: string;
  label: string;
  lng: number;
  lat: number;
  spreadLng: number;
  spreadLat: number;
}

const JAMAICA_HUBS: readonly JamaicaHub[] = [
  {
    region: 'Kingston & St. Andrew',
    label: 'Kingston Harbour Corridor',
    lng: -76.7936,
    lat: 17.997,
    spreadLng: 0.06,
    spreadLat: 0.04,
  },
  {
    region: 'St. James',
    label: 'Montego Bay Waterfront',
    lng: -77.9188,
    lat: 18.4762,
    spreadLng: 0.05,
    spreadLat: 0.04,
  },
  {
    region: 'St. Ann',
    label: 'Ocho Rios Bay',
    lng: -77.105,
    lat: 18.4074,
    spreadLng: 0.06,
    spreadLat: 0.04,
  },
  {
    region: 'Westmoreland',
    label: 'Negril Coastal Strip',
    lng: -78.3481,
    lat: 18.2683,
    spreadLng: 0.04,
    spreadLat: 0.04,
  },
  {
    region: 'St. Catherine',
    label: 'Spanish Town & Portmore',
    lng: -76.9574,
    lat: 17.9911,
    spreadLng: 0.06,
    spreadLat: 0.04,
  },
  {
    region: 'Portland',
    label: 'Port Antonio Basin',
    lng: -76.4509,
    lat: 18.1762,
    spreadLng: 0.05,
    spreadLat: 0.03,
  },
  {
    region: 'Manchester',
    label: 'Mandeville Plateau',
    lng: -77.5071,
    lat: 18.0417,
    spreadLng: 0.06,
    spreadLat: 0.04,
  },
  {
    region: 'Clarendon',
    label: 'May Pen & Vere Plains',
    lng: -77.2451,
    lat: 17.9645,
    spreadLng: 0.06,
    spreadLat: 0.04,
  },
  {
    region: 'Trelawny',
    label: 'Falmouth Port District',
    lng: -77.6559,
    lat: 18.4936,
    spreadLng: 0.05,
    spreadLat: 0.03,
  },
  {
    region: 'St. Thomas',
    label: 'Morant Bay Coast',
    lng: -76.4093,
    lat: 17.8815,
    spreadLng: 0.05,
    spreadLat: 0.03,
  },
];

const FIXTURE_CATEGORIES = [
  'Entertainment',
  'Mobility',
  'Environmental',
  'Civic',
] as const;

function buildJamaicaSyntheticActivityPoints(): SpatialPointFeature[] {
  const rand = mulberry32(20261130);
  const points: SpatialPointFeature[] = [];
  const total = 72;

  for (let i = 0; i < total; i++) {
    const hub = JAMAICA_HUBS[i % JAMAICA_HUBS.length]!;
    const category = FIXTURE_CATEGORIES[i % FIXTURE_CATEGORIES.length]!;
    const month = (i % 11) + 1; // 2026-01 through 2026-11
    const day = 3 + Math.floor(rand() * 24);
    const date = `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    const lng = Number(
      (hub.lng + (rand() - 0.5) * hub.spreadLng * 2).toFixed(4),
    );
    const lat = Number(
      (hub.lat + (rand() - 0.5) * hub.spreadLat * 2).toFixed(4),
    );
    const value = Number((15 + rand() * 85).toFixed(1));

    points.push({
      id: `SYN-JM-${String(i + 1).padStart(3, '0')}`,
      name: `${hub.label} — Sample ${String(i + 1).padStart(2, '0')}`,
      countryId: 'JAM',
      region: hub.region,
      category,
      date,
      value,
      unit: 'index',
      dataKind: 'synthetic',
      coordinates: [lng, lat],
      notes:
        'Deterministic synthetic fixture point generated for interface demonstration. Not measured data.',
    });
  }

  return points;
}

function buildJamaicaRestrictedPoints(): SpatialPointFeature[] {
  const rand = mulberry32(991042);
  const points: SpatialPointFeature[] = [];
  for (let i = 0; i < 24; i++) {
    const hub = JAMAICA_HUBS[i % 5]!;
    const month = (i % 6) + 6; // 2026-06 through 2026-11
    const day = 4 + Math.floor(rand() * 22);
    points.push({
      id: `RST-JM-${String(i + 1).padStart(3, '0')}`,
      name: `${hub.region} — Corridor Node ${i + 1}`,
      countryId: 'JAM',
      region: hub.region,
      category: 'Mobility',
      date: `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`,
      value: Number((30 + rand() * 65).toFixed(1)),
      unit: 'flow_idx',
      dataKind: 'synthetic',
      coordinates: [
        Number((hub.lng + (rand() - 0.5) * 0.08).toFixed(4)),
        Number((hub.lat + (rand() - 0.5) * 0.06).toFixed(4)),
      ],
      notes:
        'Synthetic preview fixture simulating a restricted-license dataset where bulk downloads are disabled.',
    });
  }
  return points;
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

export const WORKBENCH_DATASETS: readonly WorkbenchDataset[] = [
  {
    id: 'jam-synthetic-activity',
    title: 'Jamaica Spatial Activity (Synthetic Fixture)',
    shortTitle: 'Jamaica Activity Fixture',
    countryIds: ['JAM'],
    dataKind: 'synthetic',
    isFixture: true,
    fixtureBanner:
      'Synthetic fixture — deterministic seeded values generated for explorer demonstration. Not measured observations.',
    source: 'ISLE GRID deterministic generator (seed 20261130)',
    license: 'CC0 1.0 / Internal demonstration fixture (download permitted)',
    downloadPermitted: true,
    collectionDate: '2026-01-01 to 2026-11-30 (synthetic)',
    coverage: 'Jamaica — 10 parish hubs (72 synthetic sample points)',
    methodology:
      'Mulberry32 deterministic PRNG around public parish hub coordinates in EPSG:4326. Built to exercise clustering, heatmaps, hex density, time-series and export workflows prior to live ingestion.',
    crs: 'EPSG:4326',
    unit: 'index',
    metricLabel: 'Synthetic Index',
    dateRange: ['2026-01-01', '2026-11-30'],
    defaultLayers: {
      clusters: true,
      heatmap: false,
      hex: true,
      choropleth: false,
      boundaries: true,
    },
    points: buildJamaicaSyntheticActivityPoints(),
  },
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
  {
    id: 'jam-restricted-fixture',
    title: 'Jamaica Mobility Corridor Schema (Restricted Fixture)',
    shortTitle: 'Mobility Schema (Restricted)',
    countryIds: ['JAM'],
    dataKind: 'synthetic',
    isFixture: true,
    fixtureBanner:
      'Synthetic restricted-license fixture — demonstrates view-only access where CSV/GeoJSON downloads are disabled by license.',
    source: 'ISLE GRID deterministic generator (seed 991042)',
    license: 'Restricted preview — visual inspection only; exports disabled',
    downloadPermitted: false,
    downloadRestrictionReason:
      'Redistribution and bulk CSV/GeoJSON downloads are disabled under this dataset license. Visual inspection and aggregated analytics remain enabled.',
    collectionDate: '2026-06-01 to 2026-11-30 (synthetic)',
    coverage: 'Jamaica — 5 primary urban corridors (24 synthetic nodes)',
    methodology:
      'Deterministic synthetic corridor nodes demonstrating license-gated export enforcement in the Download mode.',
    crs: 'EPSG:4326',
    unit: 'flow_idx',
    metricLabel: 'Synthetic Flow Index',
    dateRange: ['2026-06-01', '2026-11-30'],
    defaultLayers: {
      clusters: true,
      heatmap: true,
      hex: false,
      choropleth: false,
      boundaries: true,
    },
    points: buildJamaicaRestrictedPoints(),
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
