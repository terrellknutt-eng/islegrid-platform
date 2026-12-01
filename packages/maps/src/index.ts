import type { MapOptions } from 'maplibre-gl';

// Coordinates are always [longitude, latitude], in WGS84 unless documented otherwise.
export const CARIBBEAN_VIEW = {
  center: [-72, 18],
  zoom: 4,
} satisfies Pick<MapOptions, 'center' | 'zoom'>;

// Keep browser/WebGL modules out of server-side module evaluation.
export async function loadMapModules() {
  const [maplibre, deck, layers, overlay] = await Promise.all([
    import('maplibre-gl'),
    import('@deck.gl/core'),
    import('@deck.gl/layers'),
    import('@deck.gl/mapbox'),
  ]);
  return { maplibre, deck, layers, overlay };
}

export { createMonochromeStyle } from './basemap';
export {
  buildHexGrid,
  buildPointClusters,
  filterPointsByBounds,
  pointInBounds,
  pointsToCsv,
  pointsToGeoJson,
  type Bounds,
  type HexCellFeature,
  type LngLat,
  type PointCluster,
  type SpatialPointFeature,
} from './spatial';
export {
  detectWebGLSupport,
  FICTIONAL_DEMO_VENUE,
  getVenueThemePalette,
  loadThreeModules,
  localMetersToWgs84,
  wgs84ToLocalMeters,
  type LocalMeterPoint,
  type VenueThemePalette,
} from './venue-3d';
