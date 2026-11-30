// Pure spatial aggregation, clustering, filtering, and export utilities.
// Coordinates are always WGS84 (EPSG:4326) [longitude, latitude].

export type LngLat = readonly [number, number];
export type Bounds = readonly [number, number, number, number]; // [west, south, east, north]

export interface SpatialPointFeature {
  id: string;
  name: string;
  countryId: string;
  region: string;
  category: string;
  date: string; // YYYY-MM-DD
  value: number;
  unit: string;
  dataKind: 'observed' | 'estimated' | 'synthetic';
  coordinates: LngLat;
  notes?: string;
}

export interface PointCluster {
  id: string;
  coordinates: LngLat;
  count: number;
  meanValue: number;
  totalValue: number;
  isCluster: boolean;
  feature?: SpatialPointFeature;
  regions: string[];
}

export interface HexCellFeature {
  type: 'Feature';
  properties: {
    id: string;
    count: number;
    meanValue: number;
    totalValue: number;
    normalized: number;
    center: LngLat;
  };
  geometry: {
    type: 'Polygon';
    coordinates: [number, number][][];
  };
}

export function pointInBounds([lng, lat]: LngLat, bounds: Bounds): boolean {
  return (
    lng >= bounds[0] && lng <= bounds[2] && lat >= bounds[1] && lat <= bounds[3]
  );
}

export function filterPointsByBounds<T extends { coordinates: LngLat }>(
  points: readonly T[],
  bounds: Bounds | null,
): T[] {
  if (!bounds) return [...points];
  return points.filter((p) => pointInBounds(p.coordinates, bounds));
}

/**
 * Deterministic grid-based point clustering tuned to the current map zoom.
 * Returns individual points when zoomed in (zoom >= 11) or when a cell holds 1 point.
 */
export function buildPointClusters(
  points: readonly SpatialPointFeature[],
  zoom: number,
): PointCluster[] {
  if (points.length === 0) return [];
  if (zoom >= 11) {
    return points.map((feature) => ({
      id: feature.id,
      coordinates: feature.coordinates,
      count: 1,
      meanValue: feature.value,
      totalValue: feature.value,
      isCluster: false,
      feature,
      regions: [feature.region],
    }));
  }

  // Cell size in degrees shrinks exponentially with zoom.
  const cellDeg = Math.max(0.03, 18 / 2 ** zoom);
  const buckets = new Map<string, SpatialPointFeature[]>();

  for (const pt of points) {
    const gx = Math.floor(pt.coordinates[0] / cellDeg);
    const gy = Math.floor(pt.coordinates[1] / cellDeg);
    const key = `${gx}:${gy}`;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(pt);
    else buckets.set(key, [pt]);
  }

  const clusters: PointCluster[] = [];
  for (const [key, items] of buckets.entries()) {
    if (items.length === 1 && items[0]) {
      const feature = items[0];
      clusters.push({
        id: feature.id,
        coordinates: feature.coordinates,
        count: 1,
        meanValue: feature.value,
        totalValue: feature.value,
        isCluster: false,
        feature,
        regions: [feature.region],
      });
      continue;
    }
    let sumLng = 0;
    let sumLat = 0;
    let totalValue = 0;
    const regionSet = new Set<string>();
    for (const item of items) {
      sumLng += item.coordinates[0];
      sumLat += item.coordinates[1];
      totalValue += item.value;
      regionSet.add(item.region);
    }
    const count = items.length;
    clusters.push({
      id: `cluster-${key}`,
      coordinates: [sumLng / count, sumLat / count],
      count,
      meanValue: Number((totalValue / count).toFixed(2)),
      totalValue: Number(totalValue.toFixed(2)),
      isCluster: true,
      regions: [...regionSet],
    });
  }

  return clusters;
}

/**
 * Aggregates WGS84 points into pointy-top hexagonal density cells using a
 * local equirectangular approximation centered at the dataset's mean latitude.
 */
export function buildHexGrid(
  points: readonly SpatialPointFeature[],
  radiusKm = 12,
): { type: 'FeatureCollection'; features: HexCellFeature[] } {
  if (points.length === 0) {
    return { type: 'FeatureCollection', features: [] };
  }

  const meanLat =
    points.reduce((acc, p) => acc + p.coordinates[1], 0) / points.length;
  const kmPerDegLat = 110.574;
  const kmPerDegLng = Math.max(1, 111.32 * Math.cos((meanLat * Math.PI) / 180));

  const size = Math.max(1, radiusKm);
  const sqrt3 = Math.sqrt(3);

  interface Bucket {
    q: number;
    r: number;
    count: number;
    totalValue: number;
  }
  const buckets = new Map<string, Bucket>();

  for (const pt of points) {
    const x = pt.coordinates[0] * kmPerDegLng;
    const y = pt.coordinates[1] * kmPerDegLat;
    // Pointy-top axial coordinates
    const qf = ((sqrt3 / 3) * x - (1 / 3) * y) / size;
    const rf = ((2 / 3) * y) / size;
    const sf = -qf - rf;

    let q = Math.round(qf);
    let r = Math.round(rf);
    const s = Math.round(sf);
    const dq = Math.abs(q - qf);
    const dr = Math.abs(r - rf);
    const ds = Math.abs(s - sf);

    if (dq > dr && dq > ds) q = -r - s;
    else if (dr > ds) r = -q - s;

    const key = `${q}:${r}`;
    const existing = buckets.get(key);
    if (existing) {
      existing.count += 1;
      existing.totalValue += pt.value;
    } else {
      buckets.set(key, { q, r, count: 1, totalValue: pt.value });
    }
  }

  let maxCount = 1;
  for (const b of buckets.values()) {
    if (b.count > maxCount) maxCount = b.count;
  }

  const features: HexCellFeature[] = [];
  for (const [key, b] of buckets.entries()) {
    const cx = size * (sqrt3 * b.q + (sqrt3 / 2) * b.r);
    const cy = size * ((3 / 2) * b.r);
    const ring: [number, number][] = [];
    for (let i = 0; i < 6; i++) {
      const angle = ((60 * i - 30) * Math.PI) / 180;
      const vx = cx + size * Math.cos(angle);
      const vy = cy + size * Math.sin(angle);
      ring.push([
        Number((vx / kmPerDegLng).toFixed(5)),
        Number((vy / kmPerDegLat).toFixed(5)),
      ]);
    }
    if (ring[0]) ring.push([ring[0][0], ring[0][1]]);

    features.push({
      type: 'Feature',
      properties: {
        id: `hex-${key}`,
        count: b.count,
        meanValue: Number((b.totalValue / b.count).toFixed(2)),
        totalValue: Number(b.totalValue.toFixed(2)),
        normalized: Number((b.count / maxCount).toFixed(4)),
        center: [
          Number((cx / kmPerDegLng).toFixed(4)),
          Number((cy / kmPerDegLat).toFixed(4)),
        ],
      },
      geometry: {
        type: 'Polygon',
        coordinates: [ring],
      },
    });
  }

  return { type: 'FeatureCollection', features };
}

function escapeCsvCell(value: unknown): string {
  const str = value == null ? '' : String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function pointsToCsv(
  points: readonly SpatialPointFeature[],
  metadata: {
    datasetId: string;
    source: string;
    license: string;
    crs: string;
  },
): string {
  const header = [
    'id',
    'name',
    'country_id',
    'region',
    'category',
    'date',
    'value',
    'unit',
    'data_kind',
    'longitude',
    'latitude',
    'crs',
    'dataset_id',
    'source',
    'license',
  ];
  const rows = points.map((p) =>
    [
      p.id,
      p.name,
      p.countryId,
      p.region,
      p.category,
      p.date,
      p.value,
      p.unit,
      p.dataKind,
      p.coordinates[0],
      p.coordinates[1],
      metadata.crs,
      metadata.datasetId,
      metadata.source,
      metadata.license,
    ]
      .map(escapeCsvCell)
      .join(','),
  );
  return [header.join(','), ...rows].join('\n');
}

export function pointsToGeoJson(
  points: readonly SpatialPointFeature[],
  metadata: {
    datasetId: string;
    title: string;
    source: string;
    license: string;
    collectionDate: string;
    coverage: string;
    methodology: string;
    dataKind: 'observed' | 'estimated' | 'synthetic';
    crs: string;
  },
): string {
  return JSON.stringify(
    {
      type: 'FeatureCollection',
      metadata: {
        dataset_id: metadata.datasetId,
        title: metadata.title,
        data_kind: metadata.dataKind,
        source: metadata.source,
        license: metadata.license,
        collection_date: metadata.collectionDate,
        coverage: metadata.coverage,
        methodology: metadata.methodology,
        crs: metadata.crs,
      },
      features: points.map((p) => ({
        type: 'Feature',
        id: p.id,
        geometry: {
          type: 'Point',
          coordinates: [p.coordinates[0], p.coordinates[1]],
        },
        properties: {
          id: p.id,
          name: p.name,
          country_id: p.countryId,
          region: p.region,
          category: p.category,
          date: p.date,
          value: p.value,
          unit: p.unit,
          data_kind: p.dataKind,
          notes: p.notes ?? null,
        },
      })),
    },
    null,
    2,
  );
}
