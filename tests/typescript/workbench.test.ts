import { describe, expect, it } from 'vitest';
import { DATA_KINDS } from '@islegrid/sdk';
import {
  buildHexGrid,
  buildPointClusters,
  filterPointsByBounds,
  pointsToCsv,
  pointsToGeoJson,
} from '@islegrid/maps';
import {
  WORKBENCH_DATASETS,
  buildCategoryBreakdown,
  buildChoroplethGeoJson,
  buildTimeSeries,
  filterDatasetPoints,
  getWorkbenchDataset,
} from '../../apps/web/lib/workbench/datasets';

describe('geospatial workbench datasets, spatial helpers, and exports', () => {
  it('exposes only approved observed/estimated datasets with complete provenance and zero synthetic fixtures', () => {
    expect(WORKBENCH_DATASETS.length).toBeGreaterThanOrEqual(1);
    for (const dataset of WORKBENCH_DATASETS) {
      expect(DATA_KINDS).toContain(dataset.dataKind);
      expect(dataset.dataKind).not.toBe('synthetic');
      expect(dataset.isFixture).toBe(false);
      expect(dataset.source.length).toBeGreaterThan(0);
      expect(dataset.license.length).toBeGreaterThan(0);
      expect(dataset.collectionDate.length).toBeGreaterThan(0);
      expect(dataset.coverage.length).toBeGreaterThan(0);
      expect(dataset.methodology.length).toBeGreaterThan(0);
      expect(dataset.crs).toBe('EPSG:4326');
    }
    expect(WORKBENCH_DATASETS.some((d) => d.downloadPermitted)).toBe(true);
  });

  it('clusters observed reference points at low zoom and expands individual points at high zoom', () => {
    const dataset = getWorkbenchDataset('caribbean-observed-boundaries');
    const lowZoom = buildPointClusters(dataset.points, 3);
    const highZoom = buildPointClusters(dataset.points, 12);
    expect(lowZoom.length).toBeLessThanOrEqual(dataset.points.length);
    expect(highZoom).toHaveLength(dataset.points.length);
    expect(highZoom.every((c) => !c.isCluster)).toBe(true);
  });

  it('aggregates points into closed hexagonal density polygons', () => {
    const dataset = getWorkbenchDataset('caribbean-observed-boundaries');
    const hex = buildHexGrid(dataset.points, 40);
    expect(hex.features.length).toBeGreaterThan(0);
    const totalCount = hex.features.reduce(
      (sum, f) => sum + f.properties.count,
      0,
    );
    expect(totalCount).toBe(dataset.points.length);
    for (const cell of hex.features) {
      const ring = cell.geometry.coordinates[0] ?? [];
      expect(ring.length).toBe(7); // 6 vertices + closing vertex
      expect(ring[0]).toEqual(ring[6]);
    }
  });

  it('filters by country, search, date range, and viewport bounds and builds analytics', () => {
    const dataset = getWorkbenchDataset('caribbean-observed-boundaries');
    const filtered = filterDatasetPoints(dataset, {
      countryId: 'JAM',
      datasetId: dataset.id,
      search: 'Jamaica',
      category: 'ALL',
      region: 'ALL',
      dateFrom: '2026-01-01',
      dateTo: '2026-12-31',
      withinViewport: false,
      viewportBounds: null,
    });
    expect(filtered.length).toBe(1);
    expect(filtered[0]?.countryId).toBe('JAM');

    const ts = buildTimeSeries(dataset.points);
    expect(ts.length).toBeGreaterThan(0);
    const breakdown = buildCategoryBreakdown(dataset.points);
    expect(breakdown.length).toBeGreaterThan(0);

    const bboxFiltered = filterPointsByBounds(
      dataset.points,
      [-79.0, 17.5, -75.5, 19.0],
    );
    expect(bboxFiltered.length).toBeGreaterThan(0);
    expect(bboxFiltered.length).toBeLessThan(dataset.points.length);

    const choropleth = buildChoroplethGeoJson(dataset, dataset.points);
    expect(choropleth.features).toHaveLength(9);
  });

  it('serializes CSV and GeoJSON exports with observed provenance metadata', () => {
    const dataset = getWorkbenchDataset('caribbean-observed-boundaries');
    const sample = dataset.points.slice(0, 3);
    const csv = pointsToCsv(sample, {
      datasetId: dataset.id,
      source: dataset.source,
      license: dataset.license,
      crs: dataset.crs,
    });
    const lines = csv.split('\n');
    expect(lines).toHaveLength(4);
    expect(lines[0]).toContain('data_kind');
    expect(lines[1]).toContain('observed');

    const geojson = JSON.parse(
      pointsToGeoJson(sample, {
        datasetId: dataset.id,
        title: dataset.title,
        source: dataset.source,
        license: dataset.license,
        collectionDate: dataset.collectionDate,
        coverage: dataset.coverage,
        methodology: dataset.methodology,
        dataKind: dataset.dataKind,
        crs: dataset.crs,
      }),
    );
    expect(geojson.type).toBe('FeatureCollection');
    expect(geojson.metadata.data_kind).toBe('observed');
    expect(geojson.metadata.crs).toBe('EPSG:4326');
    expect(geojson.features).toHaveLength(3);
  });
});
