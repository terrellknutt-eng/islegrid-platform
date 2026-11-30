import { describe, expect, it } from 'vitest';
import {
  FEATURED_IDS,
  GEO_PROVENANCE,
  LISTED_TERRITORIES,
  REGION_BBOX,
  TERRITORIES,
  getTerritory,
} from '../../apps/web/lib/geo/caribbean';
import {
  decodePolyline,
  easeInOutCubic,
  fitBBox,
  formatLonLat,
  gridSpacing,
  mapIndices,
  mercator,
  padBBox,
  project,
  unionBBox,
} from '../../apps/web/lib/geo/geometry';

describe('geospatial utilities', () => {
  it('decodes polylines and rejects truncated input', () => {
    const jam = getTerritory('JAM');
    expect(jam).toBeDefined();
    expect(jam?.rings.length).toBeGreaterThan(0);
    for (const [lon, lat] of jam?.rings[0] ?? []) {
      expect(lon).toBeGreaterThan(-79);
      expect(lon).toBeLessThan(-75);
      expect(lat).toBeGreaterThan(17);
      expect(lat).toBeLessThan(19);
    }
    expect(() => decodePolyline('~')).toThrow('Truncated polyline');
  });

  it('fits a bounding box inside the viewport while preserving aspect ratio', () => {
    const fit = fitBBox([-80, 10, -60, 25], 200, 100, 10);
    const [x0, y1] = project([-80, 10], fit);
    const [x1, y0] = project([-60, 25], fit);
    expect(x0).toBeGreaterThanOrEqual(9.9);
    expect(x1).toBeLessThanOrEqual(190.1);
    expect(y0).toBeGreaterThanOrEqual(9.9);
    expect(y1).toBeLessThanOrEqual(90.1);
    expect(x1).toBeGreaterThan(x0);
    expect(y1).toBeGreaterThan(y0);
  });

  it('clamps extreme latitudes in mercator projection', () => {
    const [, yNorth] = mercator([0, 90]);
    const [, yMax] = mercator([0, 85.05112878]);
    expect(yNorth).toBeCloseTo(yMax, 6);
  });

  it('pads and unions bounding boxes', () => {
    const padded = padBBox([-70, 18, -69.9, 18.1], 0.1, 0.5);
    expect(padded[2] - padded[0]).toBeCloseTo(0.5, 6);
    expect(padded[3] - padded[1]).toBeCloseTo(0.5, 6);
    expect(
      unionBBox([
        [-80, 10, -70, 20],
        [-75, 12, -60, 25],
      ]),
    ).toEqual([-80, 10, -60, 25]);
  });

  it('formats lon/lat coordinates and maps particle indices monotonically', () => {
    expect(formatLonLat([-77.2515, 18.1081])).toBe('18.11° N, 77.25° W');
    expect(formatLonLat([12.34, -5.67], 1)).toBe('5.7° S, 12.3° E');

    const map = mapIndices(10, 4);
    expect(Array.from(map)).toEqual([1, 3, 6, 8]);
    expect(Array.from(mapIndices(0, 3))).toEqual([-1, -1, -1]);

    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(0.5)).toBe(0.5);
    expect(easeInOutCubic(1)).toBe(1);
    expect(gridSpacing(1200, 600, false)).toBeGreaterThanOrEqual(4.5);
    expect(gridSpacing(390, 300, true)).toBeGreaterThanOrEqual(5);
  });
});

describe('Caribbean island boundary data', () => {
  it('carries required observed provenance metadata', () => {
    expect(GEO_PROVENANCE.data_kind).toBe('observed');
    expect(GEO_PROVENANCE.crs).toBe('EPSG:4326');
    expect(GEO_PROVENANCE.license).toMatch(/public domain/i);
    expect(GEO_PROVENANCE.source_sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it('includes 28 listed territories and valid featured ids within the Caribbean bbox', () => {
    expect(LISTED_TERRITORIES.length).toBe(28);
    expect(TERRITORIES.length).toBeGreaterThanOrEqual(
      LISTED_TERRITORIES.length,
    );
    for (const id of FEATURED_IDS) {
      const territory = getTerritory(id);
      expect(territory).toBeDefined();
      expect(territory?.context).toBe(false);
    }
    expect(REGION_BBOX[0]).toBeGreaterThan(-86);
    expect(REGION_BBOX[2]).toBeLessThan(-58);
    expect(REGION_BBOX[1]).toBeGreaterThan(9);
    expect(REGION_BBOX[3]).toBeLessThan(28);
  });
});
